"""Persistence for owner-scoped solve attempts, including versioned edits and tombstones."""

from typing import Dict, List, Optional, Sequence
from uuid import UUID

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..models.solve_attempt import SolveAttempt
from ..schemas.solve_attempt import SolveAttemptCreate
from ..services.attempt_recovery import recovery_for
from ..services.local_dates import as_utc, is_known_time_zone, resolve_time_zone, to_local_date

FIXED_FIELDS = ("occurred_at", "time_zone")
OPTIONAL_META = ("memo_seconds", "execution_seconds", "comment")


def _to_values(attempt: SolveAttemptCreate) -> dict:
    """Column values for a submitted attempt. The date comes from its own zone."""
    zone = resolve_time_zone(attempt.time_zone)
    return {
        "attempt_id": attempt.id,
        "version": attempt.version,
        "mode": attempt.mode,
        "outcome": attempt.outcome,
        "symptom": attempt.symptom,
        "recovery_status": attempt.recovery_status or ("open" if attempt.outcome != "solved" else None),
        "deleted": attempt.deleted,
        "occurred_at": as_utc(attempt.occurred_at),
        "time_zone": zone.key,
        "is_time_zone_fallback": attempt.is_time_zone_fallback or not is_known_time_zone(attempt.time_zone),
        "local_date": to_local_date(attempt.occurred_at, zone),
        "guest_key": attempt.guest_key,
        "memo_seconds": attempt.memo_seconds,
        "execution_seconds": attempt.execution_seconds,
        "comment": attempt.comment,
    }


def _to_dict(row: SolveAttempt) -> dict:
    recovery = None if row.deleted else recovery_for(row.mode, row.outcome, row.symptom)
    return {
        "id": row.attempt_id,
        "version": row.version,
        "mode": row.mode,
        "outcome": row.outcome,
        "symptom": row.symptom,
        "recovery_status": row.recovery_status,
        "deleted": row.deleted,
        "occurred_at": as_utc(row.occurred_at),
        "time_zone": row.time_zone,
        "is_time_zone_fallback": row.is_time_zone_fallback,
        "local_date": row.local_date,
        "memo_seconds": row.memo_seconds,
        "execution_seconds": row.execution_seconds,
        "comment": row.comment,
        "recovery": recovery,
    }


def _find(db: Session, user_id: UUID, attempt_ids: Sequence[str]) -> Dict[str, SolveAttempt]:
    rows = (
        db.query(SolveAttempt)
        .filter(SolveAttempt.user_id == user_id, SolveAttempt.attempt_id.in_(attempt_ids))
        .order_by(SolveAttempt.attempt_id)
        .with_for_update()
    )
    return {row.attempt_id: row for row in rows}


def _guest_taken(db: Session, user_id: UUID, guest_key: Optional[str], attempt_id: str) -> bool:
    if not guest_key:
        return False
    row = (
        db.query(SolveAttempt)
        .filter(SolveAttempt.guest_key == guest_key, SolveAttempt.attempt_id == attempt_id)
        .first()
    )
    return row is not None and row.user_id != user_id


def _insert(db: Session, user_id: UUID, values: dict) -> Optional[SolveAttempt]:
    row = SolveAttempt(user_id=user_id, **values)
    try:
        with db.begin_nested():
            db.add(row)
            db.flush()
        return row
    except IntegrityError:
        return None


def _same_create(row: SolveAttempt, values: dict, attempt: SolveAttemptCreate) -> bool:
    same = (
        row.mode == values["mode"]
        and row.outcome == values["outcome"]
        and row.symptom == values["symptom"]
        and bool(row.deleted) == bool(values["deleted"])
        and as_utc(row.occurred_at) == values["occurred_at"]
        and row.time_zone == values["time_zone"]
    )
    if not same:
        return False
    given = attempt.model_fields_set
    return all(
        field not in given or getattr(row, field) == values[field]
        for field in OPTIONAL_META
    )


def _apply_update(row: SolveAttempt, values: dict, attempt: SolveAttemptCreate) -> None:
    row.version = values["version"]
    row.mode = values["mode"]
    row.outcome = values["outcome"]
    row.symptom = values["symptom"]
    row.recovery_status = values["recovery_status"]
    row.deleted = values["deleted"]
    given = attempt.model_fields_set
    for field in OPTIONAL_META:
        if field in given:
            setattr(row, field, values[field])


def record_attempts(db: Session, user_id: UUID, attempts: Sequence[SolveAttemptCreate]) -> List[dict]:
    """Store, edit or tombstone each attempt for this learner."""
    known = _find(db, user_id, [attempt.id for attempt in attempts])
    results = []
    for attempt in attempts:
        values = _to_values(attempt)
        row = known.get(attempt.id)
        status = "stored"
        if row is None:
            if _guest_taken(db, user_id, attempt.guest_key, attempt.id):
                results.append({"id": attempt.id, "status": "rejected", "attempt": None})
                continue
            row = _insert(db, user_id, values)
            if row is None:
                row = _find(db, user_id, [attempt.id]).get(attempt.id)
                status = "duplicate" if row and _same_create(row, values, attempt) else ("conflict" if row else "rejected")
        elif row.deleted and not attempt.deleted:
            status = "duplicate" if row.deleted else "conflict"
        elif attempt.base_version is None and attempt.version == 1:
            status = "duplicate" if _same_create(row, values, attempt) else "conflict"
        elif attempt.deleted and row.deleted and attempt.version == row.version:
            status = "duplicate"
        elif attempt.base_version != row.version:
            status = "conflict"
        elif attempt.version <= row.version:
            status = "duplicate" if _same_create(row, values, attempt) and bool(row.deleted) == attempt.deleted else "conflict"
        else:
            _apply_update(row, values, attempt)
            status = "stored"
        if row is not None:
            known[attempt.id] = row
        results.append({"id": attempt.id, "status": status, "attempt": _to_dict(row) if row else None})
    db.commit()
    return results


def list_attempts(db: Session, user_id: UUID, *, skip: int = 0, limit: int = 100) -> dict:
    """Return live attempts newest first, plus deletion markers for replay."""
    live = (
        db.query(SolveAttempt)
        .filter(SolveAttempt.user_id == user_id, SolveAttempt.deleted.is_(False))
        .order_by(SolveAttempt.occurred_at.desc(), SolveAttempt.attempt_id.desc())
        .offset(skip)
        .limit(limit)
    )
    tombstones = (
        db.query(SolveAttempt)
        .filter(SolveAttempt.user_id == user_id, SolveAttempt.deleted.is_(True))
        .order_by(SolveAttempt.occurred_at.desc(), SolveAttempt.attempt_id.desc())
    )
    return {
        "attempts": [_to_dict(row) for row in live],
        "tombstones": [_to_dict(row) for row in tombstones],
    }
