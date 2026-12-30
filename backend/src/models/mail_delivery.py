"""Claim and delivery log for one sequence message."""

import uuid

from sqlalchemy import Column, DateTime, ForeignKey, Index, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func

from ..core.database import Base


class MailDelivery(Base):
    """One claim per subscription, message and eligibility window."""

    __tablename__ = "mail_deliveries"
    __table_args__ = (
        Index("uq_mail_deliveries_claim", "subscription_id", "message_kind", "eligibility_window", unique=True),
        Index("ix_mail_deliveries_email_time", "email", "claimed_at"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    subscription_id = Column(UUID(as_uuid=True), ForeignKey("mail_subscriptions.id", ondelete="CASCADE"), nullable=False)
    email = Column(String(255), nullable=False)
    message_kind = Column(String(16), nullable=False)
    eligibility_window = Column(String(64), nullable=False)
    status = Column(String(16), nullable=False)
    idempotency_key = Column(String(128), nullable=False, unique=True)
    provider_id = Column(String(128), nullable=True)
    subject = Column(String(200), nullable=True)
    html = Column(Text, nullable=True)
    claimed_at = Column(DateTime(timezone=True), nullable=False)
    finished_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
