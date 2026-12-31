"""Monday–Sunday learning days and consecutive weekly goals. Mirrors src/services/weekly-practice.ts."""

from datetime import date, timedelta
from typing import Dict, Iterable, List, Optional

DEFAULT_WEEKLY_TARGET = 4
PHYSICAL_KINDS = {"execution-edges", "execution-corners", "parity-practice"}


def monday_of(local_date: date) -> date:
    return local_date - timedelta(days=local_date.weekday())


def week_dates(monday: date) -> List[date]:
    return [monday + timedelta(days=offset) for offset in range(7)]


def learning_dates(activities: Iterable[dict], attempts: Iterable[dict], skill_evidence: Iterable[dict]) -> List[date]:
    dates = set()
    lessons = {}
    physical = {}
    for activity in activities:
        kind = activity.get("kind")
        local = activity.get("local_date")
        if kind == "drill" and activity.get("outcome") != "discarded":
            dates.add(local)
        if kind == "lesson":
            lesson = activity.get("lesson")
            previous = lessons.get(lesson)
            if previous is None or local < previous:
                lessons[lesson] = local
    dates.update(lessons.values())
    for attempt in attempts:
        if not attempt.get("deleted") and attempt.get("mode") == "independent":
            dates.add(attempt.get("local_date"))
    for row in skill_evidence:
        if row.get("confirmed") and row.get("kind") in PHYSICAL_KINDS:
            previous = physical.get(row["kind"])
            if previous is None or row["local_date"] < previous:
                physical[row["kind"]] = row["local_date"]
    dates.update(physical.values())
    return sorted(dates)


def _target_for(week_start: date, fallback: int, snapshots: Dict[date, int], pending_target: Optional[int], pending_from: Optional[date]) -> int:
    if week_start in snapshots:
        return snapshots[week_start]
    if pending_target and pending_from and week_start >= pending_from:
        return pending_target
    return fallback


def summarize_week(today: date, learning_dates: List[date], target: int, first_learning_date: Optional[date]) -> dict:
    week_start = monday_of(today)
    dates = week_dates(week_start)
    learned = set(learning_dates)
    days_this_week = sum(1 for day in dates if day in learned)
    first_week_partial = bool(first_learning_date and monday_of(first_learning_date) == week_start and first_learning_date != week_start)
    return {
        "week_start": week_start,
        "days_this_week": days_this_week,
        "first_week_partial": first_week_partial,
        "first_week_failed": False,
        "target": target,
        "met_target": days_this_week >= target,
    }


def consecutive_weeks(
    today: date,
    learning_dates: List[date],
    snapshots: Dict[date, int],
    default_target: int,
    first_learning_date: Optional[date],
) -> int:
    if not first_learning_date:
        return 0
    learned = set(learning_dates)
    today_monday = monday_of(today)
    first_monday = monday_of(first_learning_date)

    def days_in(monday: date) -> int:
        return sum(1 for day in week_dates(monday) if day in learned)

    count = 0
    if days_in(today_monday) >= _target_for(today_monday, default_target, snapshots, None, None):
        count += 1
    cursor = today_monday - timedelta(days=7)
    while cursor >= first_monday:
        if days_in(cursor) >= _target_for(cursor, default_target, snapshots, None, None):
            count += 1
        else:
            break
        cursor -= timedelta(days=7)
    return count
