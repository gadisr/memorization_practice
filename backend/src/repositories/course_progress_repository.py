"""Persistence for per-user course progress."""

from uuid import UUID

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from ..models.course_progress import CourseProgress
from ..services.course_progress import empty_course_progress, merge_course_progress


def _row_to_dict(row: CourseProgress) -> dict:
    return {
        "course_version": row.course_version,
        "started": row.started,
        "completed_lessons": list(row.completed_lessons or []),
        "last_visited_lesson": row.last_visited_lesson,
        "last_visited_at": row.last_visited_at,
    }


def get_course_progress(db: Session, user_id: UUID) -> dict:
    row = db.query(CourseProgress).filter(CourseProgress.user_id == user_id).first()
    if not row:
        return empty_course_progress()
    return _row_to_dict(row)


def merge_and_save_course_progress(db: Session, user_id: UUID, incoming: dict) -> dict:
    """Lock the learner's row, merge the device copy, and save the result."""
    db.execute(
        insert(CourseProgress)
        .values(user_id=user_id, course_version=3, started=False, completed_lessons=[])
        .on_conflict_do_nothing(index_elements=["user_id"])
    )
    row = (
        db.query(CourseProgress)
        .filter(CourseProgress.user_id == user_id)
        .with_for_update()
        .one()
    )
    merged = merge_course_progress(_row_to_dict(row), incoming)
    row.course_version = merged["course_version"]
    row.started = merged["started"]
    row.completed_lessons = merged["completed_lessons"]
    row.last_visited_lesson = merged["last_visited_lesson"]
    row.last_visited_at = merged["last_visited_at"]
    db.commit()
    db.refresh(row)
    return _row_to_dict(row)
