"""Persistence for measurement events, guest bindings and opt-outs."""

from typing import List, Optional, Sequence
from uuid import UUID

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..models.measurement_event import MeasurementEvent, MeasurementGuestBinding, MeasurementOptOut
from ..schemas.measurement import MeasurementEventCreate
from ..services.local_dates import as_utc, is_known_time_zone, resolve_time_zone, to_local_date

EVENT_VERSION = 1
FIXED_FIELDS = (
    "kind",
    "occurred_at",
    "time_zone",
    "source_category",
    "activity_id",
    "drill_type",
    "lesson",
    "plan_id",
    "entry_source",
    "attempt_id",
    "variant",
)


def account_learner_key(user_id: UUID) -> str:
    """Stable pseudonym for an account. Never uses email or a Firebase ID."""
    return f"acct_{user_id.hex[:24]}"


def is_opted_out(db: Session, learner_key: str) -> bool:
    return db.query(MeasurementOptOut).filter(MeasurementOptOut.learner_key == learner_key).first() is not None


def record_opt_out(db: Session, learner_key: str) -> None:
    if not is_opted_out(db, learner_key):
        db.add(MeasurementOptOut(learner_key=learner_key))
        db.commit()


def _to_values(event: MeasurementEventCreate, *, learner_key: str, user_id: Optional[UUID], source: str) -> dict:
    zone = resolve_time_zone(event.time_zone)
    return {
        "event_id": event.event_id,
        "version": EVENT_VERSION,
        "kind": event.kind,
        "learner_key": learner_key,
        "user_id": user_id,
        "occurred_at": as_utc(event.occurred_at),
        "time_zone": zone.key,
        "is_time_zone_fallback": event.is_time_zone_fallback or not is_known_time_zone(event.time_zone),
        "local_date": to_local_date(event.occurred_at, zone),
        "source_category": source,
        "activity_id": event.activity_id,
        "drill_type": event.drill_type,
        "lesson": event.lesson,
        "plan_id": event.plan_id,
        "outcome": event.outcome,
        "entry_source": event.entry_source,
        "attempt_id": event.attempt_id,
        "variant": event.variant,
    }


def _find(db: Session, learner_key: str, event_id: str, user_id: Optional[UUID]) -> Optional[MeasurementEvent]:
    query = db.query(MeasurementEvent).filter(MeasurementEvent.event_id == event_id)
    if user_id is not None:
        row = query.filter(
            (MeasurementEvent.user_id == user_id) | (MeasurementEvent.learner_key == learner_key)
        ).first()
        if row:
            return row
    return query.filter(MeasurementEvent.learner_key == learner_key).first()


def _replay(row: MeasurementEvent, values: dict) -> str:
    existing = {name: getattr(row, name) for name in FIXED_FIELDS}
    existing["occurred_at"] = as_utc(row.occurred_at)
    if any(existing[name] != values[name] for name in FIXED_FIELDS):
        return "conflict"
    if row.outcome == "graded" and values["outcome"] in {"saved", "discarded"}:
        row.outcome = values["outcome"]
    return "duplicate"


def record_events(
    db: Session,
    events: Sequence[MeasurementEventCreate],
    *,
    user_id: Optional[UUID] = None,
) -> List[dict]:
    """Store each event at most once. A conflicting replay leaves the original."""
    results = []
    for event in events:
        if user_id is not None:
            learner_key = account_learner_key(user_id)
            source = "account"
        else:
            learner_key = event.learner_key
            source = "guest"
        if is_opted_out(db, learner_key) or is_opted_out(db, event.learner_key):
            results.append({"event_id": event.event_id, "status": "rejected"})
            continue
        values = _to_values(event, learner_key=learner_key, user_id=user_id, source=source)
        row = _find(db, learner_key, event.event_id, user_id)
        status = "stored"
        if row is None:
            row = MeasurementEvent(**values)
            try:
                with db.begin_nested():
                    db.add(row)
                    db.flush()
            except IntegrityError:
                row = _find(db, learner_key, event.event_id, user_id)
                status = _replay(row, values) if row else "rejected"
        else:
            status = _replay(row, values)
        results.append({"event_id": event.event_id, "status": status})
    db.commit()
    return results


def bind_guest(db: Session, user_id: UUID, guest_key: str) -> str:
    """Attach a guest key to this account. Another account cannot take it."""
    existing = db.query(MeasurementGuestBinding).filter(MeasurementGuestBinding.guest_key == guest_key).first()
    if existing and existing.user_id != user_id:
        return "conflict"
    if existing is None:
        db.add(MeasurementGuestBinding(guest_key=guest_key, user_id=user_id))
    learner_key = account_learner_key(user_id)
    for row in db.query(MeasurementEvent).filter(MeasurementEvent.learner_key == guest_key):
        row.user_id = user_id
        row.source_category = "account"
        row.learner_key = learner_key
    db.commit()
    return "bound"
