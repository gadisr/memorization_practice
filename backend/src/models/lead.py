"""Lead (email capture) model."""

from sqlalchemy import Column, String, DateTime
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
import uuid

from ..core.database import Base


class Lead(Base):
    """Newsletter / 7-day-plan lead. Email is unique and stored lowercased."""

    __tablename__ = "leads"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email = Column(String(255), unique=True, nullable=False, index=True)
    experience_level = Column(String(50), nullable=True)
    consent_at = Column(DateTime(timezone=True), nullable=False)
    consent_version = Column(String(32), nullable=False)
    source_page = Column(String(255), nullable=True)
    first_utm_source = Column(String(100), nullable=True)
    first_utm_medium = Column(String(100), nullable=True)
    first_utm_campaign = Column(String(100), nullable=True)
    first_landing_path = Column(String(255), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    unsubscribed_at = Column(DateTime(timezone=True), nullable=True)
    unsubscribe_token = Column(String(64), unique=True, nullable=False, index=True)
