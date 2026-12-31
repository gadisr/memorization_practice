"""One subscription and suppression record per normalized email address."""

import uuid

from sqlalchemy import Boolean, Column, DateTime, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func

from ..core.database import Base


class MailSubscription(Base):
    """Permission lives on the address. A Firebase account alone grants nothing."""

    __tablename__ = "mail_subscriptions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email = Column(String(255), unique=True, nullable=False, index=True)
    unsubscribe_token = Column(String(64), unique=True, nullable=False, index=True)
    scope_welcome = Column(Boolean, nullable=False, default=False)
    scope_reminder = Column(Boolean, nullable=False, default=False)
    scope_recap = Column(Boolean, nullable=False, default=False)
    consent_version = Column(String(32), nullable=True)
    consent_at = Column(DateTime(timezone=True), nullable=True)
    consent_source = Column(String(32), nullable=True)
    time_zone = Column(String(64), nullable=True)
    unsubscribed_at = Column(DateTime(timezone=True), nullable=True)
    welcome_sent_at = Column(DateTime(timezone=True), nullable=True)
    ambiguous = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())
