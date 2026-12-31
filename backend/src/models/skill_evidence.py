"""Self-confirmed physical practice for execution and parity."""

import uuid

from sqlalchemy import Boolean, Column, Date, DateTime, ForeignKey, Index, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func

from ..core.database import Base


class SkillEvidence(Base):
    """One confirmation per owner and skill. Holds no answers."""

    __tablename__ = "skill_evidence"
    __table_args__ = (
        Index("uq_skill_evidence_owner", "user_id", "kind", unique=True),
        Index("ix_skill_evidence_user_time", "user_id", "occurred_at"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    evidence_id = Column(String(128), nullable=False)
    kind = Column(String(32), nullable=False)
    confirmed = Column(Boolean, nullable=False)
    scramble = Column(String(80), nullable=True)
    occurred_at = Column(DateTime(timezone=True), nullable=False)
    time_zone = Column(String(64), nullable=False)
    is_time_zone_fallback = Column(Boolean, nullable=False)
    local_date = Column(Date, nullable=False)
    guest_key = Column(String(64), nullable=True)
    received_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
