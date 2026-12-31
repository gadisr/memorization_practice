"""Owner-scoped ordinary-cube attempt journal. Optional comment and durations stay private."""

import uuid

from sqlalchemy import Boolean, Column, Date, DateTime, Float, ForeignKey, Index, Integer, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func

from ..core.database import Base


class SolveAttempt(Base):
    """One logged attempt. Mutable fields use a version; deletion keeps a tombstone."""

    __tablename__ = "solve_attempts"
    __table_args__ = (
        Index("uq_solve_attempts_owner", "user_id", "attempt_id", unique=True),
        Index("uq_solve_attempts_guest", "guest_key", "attempt_id", unique=True),
        Index("ix_solve_attempts_user_time", "user_id", "occurred_at"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    attempt_id = Column(String(128), nullable=False)
    version = Column(Integer, nullable=False)
    mode = Column(String(20), nullable=False)
    outcome = Column(String(32), nullable=False)
    symptom = Column(String(32), nullable=True)
    recovery_status = Column(String(32), nullable=True)
    deleted = Column(Boolean, nullable=False, default=False)
    occurred_at = Column(DateTime(timezone=True), nullable=False)
    time_zone = Column(String(64), nullable=False)
    is_time_zone_fallback = Column(Boolean, nullable=False)
    local_date = Column(Date, nullable=False)
    memo_seconds = Column(Float, nullable=True)
    execution_seconds = Column(Float, nullable=True)
    comment = Column(Text, nullable=True)
    guest_key = Column(String(64), nullable=True)
    received_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
