"""Private feedback on a versioned lesson."""
import uuid
from sqlalchemy import CheckConstraint, Column, DateTime, ForeignKey, Index, Integer, String, Text, JSON, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
from ..core.database import Base


class LessonFeedback(Base):
    __tablename__ = "lesson_feedback"
    __table_args__ = (
        CheckConstraint("(user_id IS NULL) <> (guest_digest IS NULL)", name="ck_lesson_feedback_owner"),
        CheckConstraint("rating BETWEEN 1 AND 5", name="ck_lesson_feedback_rating"),
        CheckConstraint("rating IS NOT NULL OR (comment IS NOT NULL AND length(trim(comment)) > 0)", name="ck_lesson_feedback_content"),
        CheckConstraint("comment IS NULL OR length(comment) BETWEEN 1 AND 300", name="ck_lesson_feedback_length"),
        CheckConstraint("lesson_version > 0 AND revision > 0", name="ck_lesson_feedback_versions"),
        Index("uq_lesson_feedback_account", "lesson_id", "lesson_version", "user_id", unique=True,
              postgresql_where=text("user_id IS NOT NULL"), sqlite_where=text("user_id IS NOT NULL")),
        Index("uq_lesson_feedback_guest", "lesson_id", "lesson_version", "guest_digest", unique=True,
              postgresql_where=text("guest_digest IS NOT NULL"), sqlite_where=text("guest_digest IS NOT NULL")),
        Index("ix_lesson_feedback_recent", "updated_at", "id"),
        Index("ix_lesson_feedback_lesson", "lesson_id", "lesson_version"),
    )
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    lesson_id = Column(String(64), nullable=False)
    lesson_version = Column(Integer, nullable=False)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"))
    guest_digest = Column(String(64))
    rating = Column(Integer)
    comment = Column(Text)
    reasons = Column(JSON, nullable=False, default=list)
    revision = Column(Integer, nullable=False, default=1)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
