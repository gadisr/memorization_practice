"""Persistence for owner-scoped tracing results."""

from typing import List, Sequence
from uuid import UUID

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..models.tracing_result import TracingResult
from ..schemas.tracing_result import TracingResultCreate
from ..services.local_dates import as_utc, is_known_time_zone, resolve_time_zone, to_local_date
from ..services.result_discard import mark_activity_discarded, tombstone_feedback, utc_now


def _to_values(item: TracingResultCreate) -> dict:
    zone = resolve_time_zone(item.time_zone)
    return {
        "result_id": item.id,
        "drill_type": item.drill_type,
        "scramble": item.scramble,
        "is_correct": item.is_correct,
        "is_correction": item.is_correction,
        "occurred_at": as_utc(item.occurred_at),
        "time_zone": zone.key,
        "is_time_zone_fallback": item.is_time_zone_fallback or not is_known_time_zone(item.time_zone),
        "local_date": to_local_date(item.occurred_at, zone),
        "guest_key": item.guest_key,
    }


def _to_dict(row: TracingResult) -> dict:
    return {
        "id": row.result_id,
        "drill_type": row.drill_type,
        "scramble": row.scramble,
        "is_correct": row.is_correct,
        "is_correction": row.is_correction,
        "occurred_at": as_utc(row.occurred_at),
        "time_zone": row.time_zone,
        "is_time_zone_fallback": row.is_time_zone_fallback,
        "local_date": row.local_date,
    }


def record_results(db: Session, user_id: UUID, items: Sequence[TracingResultCreate]) -> List[dict]:
    """Store tracing results. A replay of the same ID leaves the original intact."""
    results = []
    for item in items:
        values = _to_values(item)
        row = (
            db.query(TracingResult)
            .filter(TracingResult.user_id == user_id, TracingResult.result_id == item.id)
            .first()
        )
        status = "stored"
        if row is not None and row.discarded_at is not None:
            results.append({"id": item.id, "status": "rejected", "result": None})
            continue
        if row is None:
            row = TracingResult(user_id=user_id, **values)
            try:
                with db.begin_nested():
                    db.add(row)
                    db.flush()
            except IntegrityError:
                row = (
                    db.query(TracingResult)
                    .filter(TracingResult.user_id == user_id, TracingResult.result_id == item.id)
                    .first()
                )
                status = "duplicate" if row else "rejected"
        else:
            status = "duplicate"
        results.append({"id": item.id, "status": status, "result": _to_dict(row) if row else None})
    db.commit()
    return results


def discard_result(db: Session, user_id: UUID, result_id: str) -> str:
    """Soft-delete one owned tracing result. Repeating it is safe."""
    row = (
        db.query(TracingResult)
        .filter(TracingResult.user_id == user_id, TracingResult.result_id == result_id)
        .first()
    )
    if row is None:
        other = db.query(TracingResult).filter(TracingResult.result_id == result_id).first()
        return "forbidden" if other and other.user_id != user_id else "missing"
    if row.discarded_at is None:
        row.discarded_at = utc_now()
        mark_activity_discarded(db, user_id, result_id)
        tombstone_feedback(db, user_id, "tracing", result_id)
        db.commit()
    return "discarded"


def list_results(db: Session, user_id: UUID, skip: int = 0, limit: int = 100) -> List[dict]:
    rows = (
        db.query(TracingResult)
        .filter(TracingResult.user_id == user_id, TracingResult.discarded_at.is_(None))
        .order_by(TracingResult.occurred_at.desc(), TracingResult.result_id.desc())
        .offset(skip)
        .limit(limit)
    )
    return [_to_dict(row) for row in rows]
