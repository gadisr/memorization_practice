"""Persistence for owner-scoped sticker review events."""

from typing import Dict, List, Optional, Sequence
from uuid import UUID

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..models.sticker_review import StickerReviewEvent
from ..schemas.sticker_review import StickerReviewEventCreate
from ..services.local_dates import as_utc, is_known_time_zone, resolve_time_zone, to_local_date
from ..services.result_discard import notation_session_discarded
from ..services.review_reducer import reduce_review_events

FIXED_FIELDS = (
    "scheme",
    "kind",
    "piece_id",
    "asked_side",
    "letter",
    "user_answer",
    "is_correct",
    "is_correction",
    "is_timed",
    "time_seconds",
    "occurred_at",
    "time_zone",
    "session_id",
)


def _to_values(event: StickerReviewEventCreate) -> dict:
    """Column values for a submitted event. The date comes from its own zone."""
    zone = resolve_time_zone(event.time_zone)
    return {
        "event_id": event.id,
        "scheme": event.scheme,
        "kind": event.kind,
        "piece_id": event.piece_id,
        "asked_side": event.asked_side,
        "letter": event.letter,
        "user_answer": event.user_answer,
        "is_correct": event.is_correct,
        "is_correction": event.is_correction,
        "is_timed": event.is_timed,
        "time_seconds": event.time_seconds,
        "occurred_at": as_utc(event.occurred_at),
        "time_zone": zone.key,
        "is_time_zone_fallback": event.is_time_zone_fallback or not is_known_time_zone(event.time_zone),
        "local_date": to_local_date(event.occurred_at, zone),
        "session_id": event.session_id,
        "guest_key": event.guest_key,
    }


def _to_dict(row: StickerReviewEvent) -> dict:
    return {
        "id": row.event_id,
        "scheme": row.scheme,
        "kind": row.kind,
        "piece_id": row.piece_id,
        "asked_side": row.asked_side,
        "letter": row.letter,
        "user_answer": row.user_answer,
        "is_correct": row.is_correct,
        "is_correction": row.is_correction,
        "is_timed": row.is_timed,
        "time_seconds": row.time_seconds,
        "occurred_at": as_utc(row.occurred_at),
        "time_zone": row.time_zone,
        "is_time_zone_fallback": row.is_time_zone_fallback,
        "local_date": row.local_date,
        "session_id": row.session_id,
    }


def _find(db: Session, user_id: UUID, event_ids: Sequence[str]) -> Dict[str, StickerReviewEvent]:
    rows = (
        db.query(StickerReviewEvent)
        .filter(StickerReviewEvent.user_id == user_id, StickerReviewEvent.event_id.in_(event_ids))
        .order_by(StickerReviewEvent.event_id)
        .with_for_update()
    )
    return {row.event_id: row for row in rows}


def _insert(db: Session, user_id: UUID, values: dict) -> Optional[StickerReviewEvent]:
    row = StickerReviewEvent(user_id=user_id, **values)
    try:
        with db.begin_nested():
            db.add(row)
            db.flush()
        return row
    except IntegrityError:
        return None


def _same_payload(row: StickerReviewEvent, values: dict) -> bool:
    existing = {**{name: getattr(row, name) for name in FIXED_FIELDS}, "occurred_at": as_utc(row.occurred_at)}
    return all(existing[name] == values[name] for name in FIXED_FIELDS)


def record_events(db: Session, user_id: UUID, events: Sequence[StickerReviewEventCreate]) -> List[dict]:
    """Store each event at most once for this learner and report what happened to it."""
    known = _find(db, user_id, [event.id for event in events])
    results = []
    for event in events:
        values = _to_values(event)
        row = known.get(event.id)
        status = "stored"
        if notation_session_discarded(db, user_id, event.session_id):
            results.append({"id": event.id, "status": "rejected", "event": None})
            continue
        if row is None:
            row = _insert(db, user_id, values)
            if row is None:
                row = _find(db, user_id, [event.id]).get(event.id)
                status = "duplicate" if row and _same_payload(row, values) else ("conflict" if row else "rejected")
        elif _same_payload(row, values):
            status = "duplicate"
        else:
            status = "conflict"
        if row is not None:
            known[event.id] = row
        results.append({"id": event.id, "status": status, "event": _to_dict(row) if row else None})
    db.commit()
    return results


def get_events(db: Session, user_id: UUID, *, skip: int = 0, limit: int = 100) -> List[dict]:
    rows = (
        db.query(StickerReviewEvent)
        .filter(StickerReviewEvent.user_id == user_id)
        .order_by(StickerReviewEvent.occurred_at.desc(), StickerReviewEvent.event_id.desc())
        .offset(skip)
        .limit(limit)
    )
    return [_to_dict(row) for row in rows]


def get_all_events(db: Session, user_id: UUID) -> List[dict]:
    rows = (
        db.query(StickerReviewEvent)
        .filter(StickerReviewEvent.user_id == user_id)
        .order_by(StickerReviewEvent.occurred_at.asc(), StickerReviewEvent.event_id.asc())
    )
    return [_to_dict(row) for row in rows]


def get_records(db: Session, user_id: UUID) -> List[dict]:
    """Rebuild the schedule from every stored event for this owner."""
    records = []
    for record in reduce_review_events(get_all_events(db, user_id)):
        records.append({
            **record,
            "next_due_date": record["next_due_date"],
            "last_comfortable_date": record["last_comfortable_date"],
        })
    return records
