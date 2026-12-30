"""Owner-scoped weekly targets and private challenge state."""

from datetime import date, timedelta
from typing import Optional
from uuid import UUID

from sqlalchemy.orm import Session

from ..models.personal_challenge import PersonalChallenge
from ..models.weekly_practice import WeeklyPractice
from ..services.weekly_practice import DEFAULT_WEEKLY_TARGET, monday_of


def _monday(today: date) -> date:
    return monday_of(today)


def _row(db: Session, user_id: UUID) -> WeeklyPractice:
    row = db.query(WeeklyPractice).filter(WeeklyPractice.user_id == user_id).first()
    if row:
        return row
    row = WeeklyPractice(
        user_id=user_id,
        current_target=DEFAULT_WEEKLY_TARGET,
        snapshots={},
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def _challenge_row(db: Session, user_id: UUID) -> PersonalChallenge:
    row = db.query(PersonalChallenge).filter(PersonalChallenge.user_id == user_id).first()
    if row:
        return row
    row = PersonalChallenge(user_id=user_id, status="none")
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def _apply_pending(row: WeeklyPractice, today: date) -> None:
    week = _monday(today)
    snapshots = dict(row.snapshots or {})
    if row.pending_target and row.pending_from_week and week >= row.pending_from_week:
        row.current_target = row.pending_target
        row.pending_target = None
        row.pending_from_week = None
    key = week.isoformat()
    if key not in snapshots:
        snapshots[key] = row.current_target or DEFAULT_WEEKLY_TARGET
    row.current_target = snapshots[key]
    row.snapshots = snapshots


def _weekly_dict(row: WeeklyPractice) -> dict:
    snapshots = {str(key): int(value) for key, value in dict(row.snapshots or {}).items()}
    return {
        "current_target": row.current_target,
        "pending_target": row.pending_target,
        "pending_from_week": row.pending_from_week.isoformat() if row.pending_from_week else None,
        "snapshots": snapshots,
    }


def get_weekly(db: Session, user_id: UUID, today: date) -> dict:
    row = _row(db, user_id)
    _apply_pending(row, today)
    db.add(row)
    db.commit()
    db.refresh(row)
    return _weekly_dict(row)


def save_target(db: Session, user_id: UUID, today: date, target: int) -> dict:
    row = _row(db, user_id)
    _apply_pending(row, today)
    week = _monday(today)
    snapshots = dict(row.snapshots or {})
    snapshots.setdefault(week.isoformat(), row.current_target or DEFAULT_WEEKLY_TARGET)
    row.snapshots = snapshots
    row.current_target = snapshots[week.isoformat()]
    if target == row.current_target:
        row.pending_target = None
        row.pending_from_week = None
    else:
        row.pending_target = target
        row.pending_from_week = week + timedelta(days=7)
    db.add(row)
    db.commit()
    db.refresh(row)
    return _weekly_dict(row)


def _challenge_dict(row: PersonalChallenge, preselect_offer: bool = False) -> dict:
    return {
        "status": row.status,
        "start_date": row.start_date.isoformat() if row.start_date else None,
        "end_date": row.end_date.isoformat() if row.end_date else None,
        "paused_on": row.paused_on.isoformat() if row.paused_on else None,
        "preselect_offer": preselect_offer,
    }


def get_challenge(db: Session, user_id: UUID, today: date, offer: bool = False) -> dict:
    row = _challenge_row(db, user_id)
    if row.status in {"active", "paused"} and row.end_date and today > row.end_date:
        row.status = "lapsed"
        db.add(row)
        db.commit()
        db.refresh(row)
    preselect = offer and row.status not in {"active", "paused"}
    return _challenge_dict(row, preselect_offer=preselect)


def save_challenge(db: Session, user_id: UUID, action: str, today: date, end_date: Optional[date] = None) -> dict:
    row = _challenge_row(db, user_id)
    if action == "accept":
        row.status = "active"
        row.start_date = today
        row.end_date = end_date or (today + timedelta(days=29))
        row.paused_on = None
    elif action == "edit" and end_date:
        row.end_date = end_date
        if row.status == "lapsed":
            row.status = "active"
    elif action == "pause":
        row.status = "paused"
        row.paused_on = today
    elif action == "resume":
        row.status = "active"
        row.paused_on = None
    elif action == "cancel":
        row.status = "cancelled"
        row.paused_on = None
    db.add(row)
    db.commit()
    db.refresh(row)
    return _challenge_dict(row)
