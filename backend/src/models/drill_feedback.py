"""Owner-scoped optional drill feedback. Holds private tags and a note."""

import uuid

from sqlalchemy import Boolean, Column, Date, DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func

from ..core.database import Base


class DrillFeedback(Base):
    """One optional reflection tied to a genuine graded result."""

    __tablename__ = "drill_feedback"
    __table_args__ = (
        Index("uq_drill_feedback_owner", "user_id", "source_kind", "source_id", unique=True),
        Index("uq_drill_feedback_guest", "guest_key", "source_kind", "source_id", unique=True),
        Index("ix_drill_feedback_user_time", "user_id", "occurred_at"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    source_kind = Column(String(16), nullable=False)
    source_id = Column(String(128), nullable=False)
    drill_type = Column(String(50), nullable=False)
    tags = Column(Text, nullable=False, default="[]")
    note = Column(Text, nullable=False, default="")
    version = Column(Integer, nullable=False)
    deleted = Column(Boolean, nullable=False, default=False)
    occurred_at = Column(DateTime(timezone=True), nullable=False)
    time_zone = Column(String(64), nullable=False)
    is_time_zone_fallback = Column(Boolean, nullable=False)
    local_date = Column(Date, nullable=False)
    guest_key = Column(String(64), nullable=True)
    received_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
