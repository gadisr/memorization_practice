"""A private optional challenge deadline."""

import uuid

from sqlalchemy import Column, Date, DateTime, ForeignKey, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func

from ..core.database import Base


class PersonalChallenge(Base):
    """One private challenge per learner. A URL cannot create this row as enrolled."""

    __tablename__ = "personal_challenges"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, unique=True)
    status = Column(String(16), nullable=False, default="none")
    start_date = Column(Date, nullable=True)
    end_date = Column(Date, nullable=True)
    paused_on = Column(Date, nullable=True)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
