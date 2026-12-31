"""Calendar dates and practice streaks in a learner's IANA zone.

Mirrors src/utils/local-date.ts and calculateStreak in src/services/stats-calculator.ts.
Both are tested against src/tests/fixtures/local-date-streaks.json.
"""

from dataclasses import dataclass
from datetime import date, datetime, timezone
from typing import Iterable, List, Optional
from zoneinfo import ZoneInfo


@dataclass(frozen=True)
class Streak:
    """Current and best runs of consecutive practice dates."""

    current_streak: int = 0
    best_streak: int = 0
    days_since_last_session: int = 0
    last_session_date: Optional[datetime] = None


@dataclass(frozen=True)
class RecordedPractice:
    """Practice whose calendar date was fixed when it happened."""

    local_date: date
    occurred_at: datetime


def is_known_time_zone(name: Optional[str]) -> bool:
    """Whether the name is an IANA zone this server can use."""
    return bool(name) and resolve_time_zone(name).key == name


def resolve_time_zone(name: Optional[str]) -> ZoneInfo:
    """Return the named IANA zone, or UTC when the name is missing or unusable."""
    try:
        return ZoneInfo(name or "UTC")
    except (KeyError, ValueError, OSError):
        return ZoneInfo("UTC")


def as_utc(instant: datetime) -> datetime:
    """Return the instant in UTC. Naive values are UTC."""
    return (instant if instant.tzinfo else instant.replace(tzinfo=timezone.utc)).astimezone(timezone.utc)


def to_local_date(instant: datetime, zone: ZoneInfo) -> date:
    """Return the calendar date of an instant. Naive values are UTC."""
    return as_utc(instant).astimezone(zone).date()


def calculate_streak(
    instants: Iterable[datetime],
    *,
    now: datetime,
    zone: ZoneInfo,
    recorded: Iterable[RecordedPractice] = (),
) -> Streak:
    """Count consecutive practice dates. A streak ends once a full date passes without practice.

    Recorded practice keeps its own date after travel. Bare instants use their date in zone.
    """
    today = to_local_date(now, zone)
    dated = [
        *((to_local_date(instant, zone), as_utc(instant)) for instant in instants),
        *((entry.local_date, as_utc(entry.occurred_at)) for entry in recorded),
    ]
    observed = [(day, instant) for day, instant in dated if to_local_date(instant, zone) <= today]
    if not observed:
        return Streak()

    runs: List[int] = []
    previous: Optional[date] = None
    for day in sorted({day for day, _ in observed}):
        is_consecutive = previous is not None and (day - previous).days == 1
        runs = [*runs[:-1], runs[-1] + 1] if is_consecutive else [*runs, 1]
        previous = day

    last_instant = max(instant for _, instant in observed)
    # After travelling west, the last recorded date can be ahead of today's
    days_since = max(0, (today - max(day for day, _ in observed)).days)
    return Streak(
        current_streak=runs[-1] if days_since <= 1 else 0,
        best_streak=max(runs),
        days_since_last_session=days_since,
        last_session_date=last_instant,
    )
