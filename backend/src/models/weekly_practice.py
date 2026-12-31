"""Weekly target snapshots for one learner."""

import uuid

from sqlalchemy import Column, Date, DateTime, ForeignKey, Integer
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.sql import func

from ..core.database import Base


class WeeklyPractice(Base):
    """One weekly-goal record per learner. Snapshots keep each week's target."""

    __tablename__ = "weekly_practice"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, unique=True)
    current_target = Column(Integer, nullable=False, default=4)
    pending_target = Column(Integer, nullable=True)
    pending_from_week = Column(Date, nullable=True)
    snapshots = Column(JSONB, nullable=False, default=dict)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
