"""Persistence for owner-scoped drill feedback, including versioned edits and tombstones."""

import json
from typing import Dict, List, Optional, Sequence
from uuid import UUID

from sqlalchemy import or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..models.drill_feedback import DrillFeedback
from ..models.session import NotationSession, Session as SessionModel
from ..models.tracing_result import TracingResult
from ..schemas.drill_feedback import DrillFeedbackCreate
from ..services.local_dates import as_utc, is_known_time_zone, resolve_time_zone, to_local_date


def _encode_tags(tags: Sequence[str]) -> str:
    return json.dumps(list(tags))


def _decode_tags(raw: str) -> List[str]:
    try:
        parsed = json.loads(raw or "[]")
    except json.JSONDecodeError:
        return []
    return [str(tag) for tag in parsed] if isinstance(parsed, list) else []


def _to_values(item: DrillFeedbackCreate) -> dict:
    zone = resolve_time_zone(item.time_zone)
    return {
        "source_kind": item.source_kind,
        "source_id": item.source_id,
        "drill_type": item.drill_type,
        "tags": _encode_tags(item.tags),
        "note": item.note,
        "version": item.version,
        "deleted": item.deleted,
        "occurred_at": as_utc(item.occurred_at),
        "time_zone": zone.key,
        "is_time_zone_fallback": item.is_time_zone_fallback or not is_known_time_zone(item.time_zone),
        "local_date": to_local_date(item.occurred_at, zone),
        "guest_key": item.guest_key,
    }


def _to_dict(row: DrillFeedback) -> dict:
    return {
        "source_kind": row.source_kind,
        "source_id": row.source_id,
        "drill_type": row.drill_type,
        "tags": _decode_tags(row.tags),
        "note": "" if row.deleted else row.note,
        "deleted": bool(row.deleted),
        "version": row.version,
        "occurred_at": as_utc(row.occurred_at),
        "time_zone": row.time_zone,
        "is_time_zone_fallback": row.is_time_zone_fallback,
        "local_date": row.local_date,
    }


def _key(kind: str, source_id: str) -> str:
    return f"{kind}:{source_id}"


def _as_uuid(value: str) -> Optional[UUID]:
    try:
        return UUID(value)
    except ValueError:
        return None


def source_belongs_to_owner(db: Session, user_id: UUID, item: DrillFeedbackCreate) -> bool:
    """A reflection may attach only to a genuine graded result owned by this learner."""
    source_uuid = _as_uuid(item.source_id)
    if item.source_kind == "session":
        filters = [SessionModel.client_session_id == item.source_id]
        if source_uuid:
            filters.append(SessionModel.id == source_uuid)
        row = db.query(SessionModel).filter(SessionModel.user_id == user_id, or_(*filters)).first()
        return bool(row and row.drill_type == item.drill_type and row.discarded_at is None)
    if item.source_kind == "notation":
        filters = [NotationSession.client_session_id == item.source_id]
        if source_uuid:
            filters.append(NotationSession.id == source_uuid)
        row = db.query(NotationSession).filter(NotationSession.user_id == user_id, or_(*filters)).first()
        return bool(row and row.drill_type == item.drill_type and row.discarded_at is None)
    row = (
        db.query(TracingResult)
        .filter(TracingResult.user_id == user_id, TracingResult.result_id == item.source_id)
        .first()
    )
    return bool(row and row.drill_type == item.drill_type and not row.is_correction and row.discarded_at is None)


def _find(db: Session, user_id: UUID, items: Sequence[DrillFeedbackCreate]) -> Dict[str, DrillFeedback]:
    if not items:
        return {}
    rows = (
        db.query(DrillFeedback)
        .filter(DrillFeedback.user_id == user_id)
        .order_by(DrillFeedback.source_id)
        .with_for_update()
    )
    wanted = {_key(item.source_kind, item.source_id) for item in items}
    return {
        _key(row.source_kind, row.source_id): row
        for row in rows
        if _key(row.source_kind, row.source_id) in wanted
    }


def _guest_taken(db: Session, user_id: UUID, guest_key: Optional[str], item: DrillFeedbackCreate) -> bool:
    if not guest_key:
        return False
    row = (
        db.query(DrillFeedback)
        .filter(
            DrillFeedback.guest_key == guest_key,
            DrillFeedback.source_kind == item.source_kind,
            DrillFeedback.source_id == item.source_id,
        )
        .first()
    )
    return row is not None and row.user_id != user_id


def _insert(db: Session, user_id: UUID, values: dict) -> Optional[DrillFeedback]:
    row = DrillFeedback(user_id=user_id, **values)
    try:
        with db.begin_nested():
            db.add(row)
            db.flush()
        return row
    except IntegrityError:
        return None


def _same_create(row: DrillFeedback, values: dict) -> bool:
    return (
        row.drill_type == values["drill_type"]
        and row.tags == values["tags"]
        and row.note == values["note"]
        and bool(row.deleted) == bool(values["deleted"])
    )


def _apply_update(row: DrillFeedback, values: dict) -> None:
    row.version = values["version"]
    row.tags = values["tags"]
    row.note = values["note"]
    row.deleted = values["deleted"]
    row.drill_type = values["drill_type"]


def record_feedback(db: Session, user_id: UUID, items: Sequence[DrillFeedbackCreate]) -> List[dict]:
    """Store, edit or tombstone each reflection for this learner."""
    known = _find(db, user_id, items)
    results = []
    for item in items:
        values = _to_values(item)
        key = _key(item.source_kind, item.source_id)
        row = known.get(key)
        status = "stored"
        if not source_belongs_to_owner(db, user_id, item):
            results.append({
                "source_kind": item.source_kind,
                "source_id": item.source_id,
                "status": "pending",
                "item": None,
            })
            continue
        if row is None:
            if _guest_taken(db, user_id, item.guest_key, item):
                results.append({
                    "source_kind": item.source_kind,
                    "source_id": item.source_id,
                    "status": "rejected",
                    "item": None,
                })
                continue
            row = _insert(db, user_id, values)
            if row is None:
                row = _find(db, user_id, [item]).get(key)
                status = "duplicate" if row and _same_create(row, values) else ("conflict" if row else "rejected")
        elif row.deleted and not item.deleted:
            status = "duplicate"
        elif item.base_version is None and item.version == 1:
            status = "duplicate" if _same_create(row, values) else "conflict"
        elif item.deleted and row.deleted and item.version == row.version:
            status = "duplicate"
        elif item.base_version != row.version:
            status = "conflict"
        elif item.version <= row.version:
            status = "duplicate" if _same_create(row, values) and bool(row.deleted) == item.deleted else "conflict"
        else:
            _apply_update(row, values)
            status = "stored"
        if row is not None:
            known[key] = row
        results.append({
            "source_kind": item.source_kind,
            "source_id": item.source_id,
            "status": status,
            "item": _to_dict(row) if row else None,
        })
    db.commit()
    return results


def list_feedback(db: Session, user_id: UUID, *, skip: int = 0, limit: int = 100) -> dict:
    live = (
        db.query(DrillFeedback)
        .filter(DrillFeedback.user_id == user_id, DrillFeedback.deleted.is_(False))
        .order_by(DrillFeedback.occurred_at.desc(), DrillFeedback.source_id.desc())
        .offset(skip)
        .limit(limit)
    )
    tombstones = (
        db.query(DrillFeedback)
        .filter(DrillFeedback.user_id == user_id, DrillFeedback.deleted.is_(True))
        .order_by(DrillFeedback.occurred_at.desc(), DrillFeedback.source_id.desc())
    )
    return {
        "items": [_to_dict(row) for row in live],
        "tombstones": [_to_dict(row) for row in tombstones],
    }
