"""Merge rules for course progress."""

from datetime import datetime, timezone

from src.services.course_progress import merge_course_progress


def test_merge_keeps_completed_lessons_from_both_devices():
    stored = {
        "started": True,
        "completed_lessons": [1, 2],
        "last_visited_lesson": 2,
        "last_visited_at": datetime(2026, 12, 1, tzinfo=timezone.utc),
    }
    incoming = {
        "started": True,
        "completed_lessons": [2, 3],
        "last_visited_lesson": 3,
        "last_visited_at": datetime(2026, 12, 2, tzinfo=timezone.utc),
    }

    merged = merge_course_progress(stored, incoming)

    assert merged["completed_lessons"] == [1, 2, 3]
    assert merged["last_visited_lesson"] == 3
    assert merged["started"] is True


def test_merge_keeps_the_later_visit_and_does_not_complete_a_visit():
    stored = {
        "started": True,
        "completed_lessons": [1],
        "last_visited_lesson": 4,
        "last_visited_at": datetime(2026, 12, 3, tzinfo=timezone.utc),
    }
    incoming = {
        "started": True,
        "completed_lessons": [],
        "last_visited_lesson": 2,
        "last_visited_at": datetime(2026, 12, 2, tzinfo=timezone.utc),
    }

    merged = merge_course_progress(stored, incoming)

    assert merged["last_visited_lesson"] == 4
    assert merged["completed_lessons"] == [1]
    assert 2 not in merged["completed_lessons"]


def test_merge_drops_invalid_lesson_numbers():
    merged = merge_course_progress(None, {
        "started": False,
        "completed_lessons": [0, 2, 11, 2],
        "last_visited_lesson": 99,
        "last_visited_at": None,
    })

    assert merged["completed_lessons"] == [2]
    assert merged["last_visited_lesson"] is None
    assert merged["started"] is True
