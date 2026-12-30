"""Owner-scoped graded tracing results. Holds a scramble identifier, not free text."""

import uuid

from sqlalchemy import Boolean, Column, Date, DateTime, ForeignKey, Index, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func

from ..core.database import Base


class TracingResult(Base):
    """One graded independent trace or a marked correction."""

    __tablename__ = "tracing_results"
    __table_args__ = (
        Index("uq_tracing_results_owner", "user_id", "result_id", unique=True),
        Index("ix_tracing_results_user_time", "user_id", "occurred_at"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    result_id = Column(String(128), nullable=False)
    drill_type = Column(String(50), nullable=False)
    scramble = Column(String(80), nullable=False)
    is_correct = Column(Boolean, nullable=False)
    is_correction = Column(Boolean, nullable=False)
    occurred_at = Column(DateTime(timezone=True), nullable=False)
    time_zone = Column(String(64), nullable=False)
    is_time_zone_fallback = Column(Boolean, nullable=False)
    local_date = Column(Date, nullable=False)
    guest_key = Column(String(64), nullable=True)
    received_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    discarded_at = Column(DateTime(timezone=True), nullable=True)
