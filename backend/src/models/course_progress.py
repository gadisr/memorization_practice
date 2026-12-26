"""Course progress stored per signed-in learner."""

from sqlalchemy import Column, Integer, Boolean, DateTime, ForeignKey
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.sql import func

from ..core.database import Base


class CourseProgress(Base):
    """One course-progress row per user."""

    __tablename__ = "course_progress"

    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    course_version = Column(Integer, nullable=False, default=3)
    started = Column(Boolean, nullable=False, default=False)
    completed_lessons = Column(JSONB, nullable=False, default=list)
    last_visited_lesson = Column(Integer, nullable=True)
    last_visited_at = Column(DateTime(timezone=True), nullable=True)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
