"""Pseudonymous measurement events and confirmed guest bindings."""

import uuid

from sqlalchemy import Boolean, Column, Date, DateTime, ForeignKey, Index, Integer, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func

from ..core.database import Base


class MeasurementEvent(Base):
    """One first-party measurement fact. Holds no answers, emails or Firebase IDs."""

    __tablename__ = "measurement_events"
    __table_args__ = (
        Index("uq_measurement_events_learner", "learner_key", "event_id", unique=True),
        Index("uq_measurement_events_account", "user_id", "event_id", unique=True),
        Index("ix_measurement_events_local_date", "local_date"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    event_id = Column(String(128), nullable=False)
    version = Column(Integer, nullable=False)
    kind = Column(String(32), nullable=False)
    learner_key = Column(String(64), nullable=False)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    occurred_at = Column(DateTime(timezone=True), nullable=False)
    time_zone = Column(String(64), nullable=False)
    is_time_zone_fallback = Column(Boolean, nullable=False)
    local_date = Column(Date, nullable=False)
    source_category = Column(String(16), nullable=False)
    activity_id = Column(String(128), nullable=True)
    drill_type = Column(String(50), nullable=True)
    lesson = Column(Integer, nullable=True)
    plan_id = Column(String(64), nullable=True)
    outcome = Column(String(20), nullable=True)
    entry_source = Column(String(16), nullable=True)
    attempt_id = Column(String(128), nullable=True)
    variant = Column(String(32), nullable=True)
    received_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class MeasurementGuestBinding(Base):
    """A confirmed import that joins one guest key to one account."""

    __tablename__ = "measurement_guest_bindings"

    guest_key = Column(String(64), primary_key=True)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    bound_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class MeasurementOptOut(Base):
    """A learner key that asked not to be measured."""

    __tablename__ = "measurement_opt_outs"

    learner_key = Column(String(64), primary_key=True)
    opted_out_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
