"""One snapshotted daily plan per learner and local date."""

import uuid

from sqlalchemy import Boolean, Column, Date, DateTime, ForeignKey, Index, Integer, String
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.sql import func

from ..core.database import Base


class DailyPlan(Base):
    """A dated plan snapshot. Step completion may advance; the original steps stay."""

    __tablename__ = "daily_plans"
    __table_args__ = (
        Index("uq_daily_plans_owner_date", "user_id", "local_date", "budget", unique=True),
        Index("ix_daily_plans_user_date", "user_id", "local_date"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    plan_id = Column(String(64), nullable=False)
    local_date = Column(Date, nullable=False)
    time_zone = Column(String(64), nullable=False)
    version = Column(Integer, nullable=False)
    budget = Column(String(16), nullable=False)
    minutes = Column(Integer, nullable=False)
    reason = Column(String(240), nullable=False)
    payload = Column(JSONB, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())
