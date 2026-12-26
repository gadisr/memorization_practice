"""Merge rules for course progress shared by two devices."""

from datetime import datetime
from typing import Iterable, Optional, Sequence

COURSE_VERSION = 3
MIN_LESSON = 1
MAX_LESSON = 10


def normalize_lessons(lessons: Optional[Iterable[int]]) -> list[int]:
    """Keep unique lesson numbers in course order."""
    if not lessons:
        return []
    valid = {
        lesson for lesson in lessons
        if isinstance(lesson, int) and MIN_LESSON <= lesson <= MAX_LESSON
    }
    return sorted(valid)


def normalize_lesson(lesson: Optional[int]) -> Optional[int]:
    if isinstance(lesson, int) and MIN_LESSON <= lesson <= MAX_LESSON:
        return lesson
    return None


def _visit_time(value: Optional[datetime]) -> Optional[datetime]:
    if value is None:
        return None
    if value.tzinfo is None:
        return value
    return value


def merge_course_progress(
    stored: Optional[dict],
    incoming: dict,
) -> dict:
    """Keep every completed lesson and the most recent intentional visit.

    Visiting a lesson does not mark it complete. Completion is the union of both
    copies. The later last_visited_at wins the lesson position.
    """
    stored = stored or {}
    completed = normalize_lessons(
        list(stored.get("completed_lessons") or []) + list(incoming.get("completed_lessons") or [])
    )

    stored_at = _visit_time(stored.get("last_visited_at"))
    incoming_at = _visit_time(incoming.get("last_visited_at"))
    stored_lesson = normalize_lesson(stored.get("last_visited_lesson"))
    incoming_lesson = normalize_lesson(incoming.get("last_visited_lesson"))

    if incoming_at and (stored_at is None or incoming_at >= stored_at):
        last_lesson = incoming_lesson
        last_at = incoming_at
    elif stored_at:
        last_lesson = stored_lesson
        last_at = stored_at
    else:
        last_lesson = incoming_lesson or stored_lesson
        last_at = incoming_at or stored_at

    started = bool(
        stored.get("started")
        or incoming.get("started")
        or completed
        or last_lesson is not None
    )

    return {
        "course_version": COURSE_VERSION,
        "started": started,
        "completed_lessons": completed,
        "last_visited_lesson": last_lesson,
        "last_visited_at": last_at,
    }


def empty_course_progress() -> dict:
    return {
        "course_version": COURSE_VERSION,
        "started": False,
        "completed_lessons": [],
        "last_visited_lesson": None,
        "last_visited_at": None,
    }
