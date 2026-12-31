"""Dated practice, lesson and first-solve facts owned by one learner."""

import uuid

from sqlalchemy import Boolean, Column, Date, DateTime, ForeignKey, Index, Integer, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func

from ..core.database import Base


class PracticeActivity(Base):
    """One logical completion. Only outcome may change after the first write. Holds no answers."""

    __tablename__ = "practice_activities"
    # NULL guest keys never collide, so the guest index only binds imported guest practice
    __table_args__ = (
        Index("uq_practice_activities_owner", "user_id", "activity_id", unique=True),
        Index("uq_practice_activities_guest", "guest_key", "activity_id", unique=True),
        Index("ix_practice_activities_user_time", "user_id", "occurred_at"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    activity_id = Column(String(128), nullable=False)
    version = Column(Integer, nullable=False)
    kind = Column(String(20), nullable=False)
    outcome = Column(String(20), nullable=True)
    occurred_at = Column(DateTime(timezone=True), nullable=False)
    time_zone = Column(String(64), nullable=False)
    is_time_zone_fallback = Column(Boolean, nullable=False)
    local_date = Column(Date, nullable=False)
    drill_type = Column(String(50), nullable=True)
    lesson = Column(Integer, nullable=True)
    source = Column(String(32), nullable=True)
    withdrawn = Column(Boolean, nullable=False, default=False)
    guest_key = Column(String(64), nullable=True)
    received_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
