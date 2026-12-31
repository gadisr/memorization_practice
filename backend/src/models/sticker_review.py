"""Owner-scoped sticker review events. Records are rebuilt from these facts."""

import uuid

from sqlalchemy import Boolean, Column, Date, DateTime, Float, ForeignKey, Index, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func

from ..core.database import Base


class StickerReviewEvent(Base):
    """One answered oriented sticker. Duplicate IDs keep the first payload."""

    __tablename__ = "sticker_review_events"
    __table_args__ = (
        Index("uq_sticker_review_events_owner", "user_id", "event_id", unique=True),
        Index("uq_sticker_review_events_guest", "guest_key", "event_id", unique=True),
        Index("ix_sticker_review_events_user_time", "user_id", "occurred_at"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    event_id = Column(String(128), nullable=False)
    scheme = Column(String(32), nullable=False)
    kind = Column(String(16), nullable=False)
    piece_id = Column(String(64), nullable=False)
    asked_side = Column(String(16), nullable=False)
    letter = Column(String(4), nullable=False)
    user_answer = Column(String(4), nullable=False)
    is_correct = Column(Boolean, nullable=False)
    is_correction = Column(Boolean, nullable=False)
    is_timed = Column(Boolean, nullable=False)
    time_seconds = Column(Float, nullable=True)
    occurred_at = Column(DateTime(timezone=True), nullable=False)
    time_zone = Column(String(64), nullable=False)
    is_time_zone_fallback = Column(Boolean, nullable=False)
    local_date = Column(Date, nullable=False)
    session_id = Column(String(128), nullable=False)
    guest_key = Column(String(64), nullable=True)
    received_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
