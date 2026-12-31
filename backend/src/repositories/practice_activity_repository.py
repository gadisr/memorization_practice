"""Persistence for owner-scoped practice activities."""

from typing import Dict, List, Optional, Sequence
from uuid import UUID

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..models.practice_activity import PracticeActivity
from ..schemas.practice_activity import PracticeActivityCreate
from ..services.local_dates import as_utc, is_known_time_zone, resolve_time_zone, to_local_date

ACTIVITY_VERSION = 1
# Everything except outcome is fixed by the first write
FIXED_FIELDS = ("kind", "occurred_at", "time_zone", "drill_type", "lesson", "source")


def _to_values(activity: PracticeActivityCreate) -> dict:
    """Column values for a submitted activity. The date comes from its own zone, not the request's."""
    zone = resolve_time_zone(activity.time_zone)
    return {
        "activity_id": activity.id,
        "version": ACTIVITY_VERSION,
        "kind": activity.kind,
        "outcome": activity.outcome,
        "occurred_at": as_utc(activity.occurred_at),
        "time_zone": zone.key,
        "is_time_zone_fallback": activity.is_time_zone_fallback or not is_known_time_zone(activity.time_zone),
        "local_date": to_local_date(activity.occurred_at, zone),
        "drill_type": activity.drill_type,
        "lesson": activity.lesson,
        "source": activity.source,
        "withdrawn": bool(activity.withdrawn) if activity.kind == "solve" else False,
        "guest_key": activity.guest_key,
    }


def _to_dict(row: PracticeActivity) -> dict:
    return {
        "id": row.activity_id,
        "version": row.version,
        "kind": row.kind,
        "occurred_at": as_utc(row.occurred_at),
        "time_zone": row.time_zone,
        "is_time_zone_fallback": row.is_time_zone_fallback,
        "local_date": row.local_date,
        "drill_type": row.drill_type,
        "outcome": row.outcome,
        "lesson": row.lesson,
        "source": row.source,
        "withdrawn": bool(getattr(row, "withdrawn", False)),
    }


def _find(db: Session, user_id: UUID, activity_ids: Sequence[str]) -> Dict[str, PracticeActivity]:
    """Lock and return this learner's rows by activity ID."""
    rows = (
        db.query(PracticeActivity)
        .filter(PracticeActivity.user_id == user_id, PracticeActivity.activity_id.in_(activity_ids))
        .order_by(PracticeActivity.activity_id)
        .with_for_update()
    )
    return {row.activity_id: row for row in rows}


def _insert(db: Session, user_id: UUID, values: dict) -> Optional[PracticeActivity]:
    """Insert a row, or return None when either unique index already holds it."""
    row = PracticeActivity(user_id=user_id, **values)
    try:
        with db.begin_nested():
            db.add(row)
            db.flush()
        return row
    except IntegrityError:
        return None


def _replay(row: PracticeActivity, values: dict) -> str:
    """Apply a repeated submission. A graded drill can become saved or discarded; a saved drill can still be discarded."""
    existing = {**{name: getattr(row, name) for name in FIXED_FIELDS}, "occurred_at": as_utc(row.occurred_at)}
    if any(existing[name] != values[name] for name in FIXED_FIELDS):
        return "conflict"
    if row.outcome == "graded" and values["outcome"] in {"saved", "discarded"}:
        row.outcome = values["outcome"]
    elif row.outcome == "saved" and values["outcome"] == "discarded":
        row.outcome = "discarded"
    if row.kind == "solve" and bool(getattr(row, "withdrawn", False)) != bool(values.get("withdrawn")):
        row.withdrawn = bool(values.get("withdrawn"))
        return "stored"
    return "duplicate"


def record_activities(db: Session, user_id: UUID, activities: Sequence[PracticeActivityCreate]) -> List[dict]:
    """Store each activity at most once for this learner and report what happened to it."""
    known = _find(db, user_id, [activity.id for activity in activities])
    results = []
    for activity in activities:
        values = _to_values(activity)
        row = known.get(activity.id)
        status = "stored"
        if row is None:
            row = _insert(db, user_id, values)
            if row is None:
                # Either this learner's other device just stored it, or another account owns the guest activity
                row = _find(db, user_id, [activity.id]).get(activity.id)
                status = _replay(row, values) if row else "rejected"
        else:
            status = _replay(row, values)
        if row is not None:
            known[activity.id] = row
        results.append({"id": activity.id, "status": status, "activity": _to_dict(row) if row else None})
    db.commit()
    return results


def get_activities(
    db: Session, user_id: UUID, *, skip: int = 0, limit: int = 100, kind: Optional[str] = None
) -> List[dict]:
    """Return one page of this learner's activities, newest first."""
    query = db.query(PracticeActivity).filter(PracticeActivity.user_id == user_id)
    if kind:
        query = query.filter(PracticeActivity.kind == kind)
    rows = query.order_by(PracticeActivity.occurred_at.desc(), PracticeActivity.id.desc()).offset(skip).limit(limit)
    return [_to_dict(row) for row in rows]
