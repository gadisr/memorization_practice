"""Persistence for owner-scoped daily plan snapshots."""

from datetime import date
from typing import Optional
from uuid import UUID

from sqlalchemy.orm import Session

from ..models.daily_plan import DailyPlan
from ..schemas.daily_plan import DailyPlanPayload
from ..services.daily_plan import snapshot_plan


def _to_dict(row: DailyPlan) -> dict:
    payload = dict(row.payload or {})
    payload.update(
        {
            "plan_id": row.plan_id,
            "local_date": row.local_date.isoformat(),
            "time_zone": row.time_zone,
            "version": row.version,
            "budget": row.budget,
            "minutes": row.minutes,
            "reason": row.reason,
        }
    )
    return payload


def get_plan(db: Session, user_id: UUID, local_date: date, budget: str = "standard") -> Optional[dict]:
    row = (
        db.query(DailyPlan)
        .filter(DailyPlan.user_id == user_id, DailyPlan.local_date == local_date, DailyPlan.budget == budget)
        .first()
    )
    return _to_dict(row) if row else None


def save_plan(db: Session, user_id: UUID, plan: DailyPlanPayload) -> dict:
    incoming = plan.model_dump(mode="json")
    row = (
        db.query(DailyPlan)
        .filter(
            DailyPlan.user_id == user_id,
            DailyPlan.local_date == plan.local_date,
            DailyPlan.budget == plan.budget,
        )
        .first()
    )
    stored = snapshot_plan(incoming, _to_dict(row) if row else None)
    if row is None:
        row = DailyPlan(
            user_id=user_id,
            plan_id=plan.plan_id,
            local_date=plan.local_date,
            time_zone=plan.time_zone,
            version=plan.version,
            budget=plan.budget,
            minutes=plan.minutes,
            reason=plan.reason,
            payload=stored,
        )
        db.add(row)
    else:
        row.payload = stored
    db.commit()
    db.refresh(row)
    return _to_dict(row)
