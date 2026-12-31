"""Deterministic sticker-review schedule. Mirrors src/services/review-reducer.ts."""

from datetime import date, datetime, timedelta
from typing import Iterable, List, Optional

COMFORTABLE_SECONDS = 3
REVIEW_INTERVALS = (1, 3, 7, 14, 30)


def sticker_key(event: dict) -> str:
    return f"{event['scheme']}:{event['kind']}:{event['piece_id']}:{event['asked_side']}"


def _occurred_at(event: dict) -> datetime:
    value = event["occurred_at"]
    return value if isinstance(value, datetime) else datetime.fromisoformat(str(value).replace("Z", "+00:00"))


def _local_date(event: dict) -> date:
    value = event.get("local_date")
    if value is None:
        return _occurred_at(event).date()
    if isinstance(value, datetime):
        return value.date()
    return value if isinstance(value, date) else date.fromisoformat(str(value))


def _add_days(local_date: date, days: int) -> str:
    return (local_date + timedelta(days=days)).isoformat()


def _has_reliable_timing(event: dict) -> bool:
    seconds = event.get("time_seconds")
    return bool(event.get("is_timed")) and seconds is not None


def _is_comfortable(event: dict) -> bool:
    return (
        event["is_correct"]
        and not event["is_correction"]
        and _has_reliable_timing(event)
        and event["time_seconds"] <= COMFORTABLE_SECONDS
    )


def _is_slow(event: dict) -> bool:
    return event["is_correct"] and _has_reliable_timing(event) and event["time_seconds"] > COMFORTABLE_SECONDS


def _interval_for(streak: int) -> int:
    return REVIEW_INTERVALS[min(max(streak, 1), len(REVIEW_INTERVALS)) - 1]


def _empty_record(event: dict) -> dict:
    return {
        "key": sticker_key(event),
        "scheme": event["scheme"],
        "kind": event["kind"],
        "piece_id": event["piece_id"],
        "asked_side": event["asked_side"],
        "letter": event["letter"],
        "next_due_date": None,
        "last_reviewed_at": None,
        "comfortable_streak": 0,
        "last_miss_at": None,
        "last_processed_attempt_id": None,
        "last_comfortable_date": None,
    }


def apply_review_event(record: dict, event: dict) -> dict:
    """Apply one event to a sticker record."""
    local_date = _local_date(event)
    next_record = {
        **record,
        "letter": event["letter"],
        "last_reviewed_at": event["occurred_at"],
        "last_processed_attempt_id": event["id"],
    }
    if not event["is_correct"]:
        return {
            **next_record,
            "comfortable_streak": 0,
            "last_miss_at": next_record["last_reviewed_at"],
            "last_comfortable_date": None,
            "next_due_date": _add_days(local_date, 1),
        }
    if _is_slow(event):
        return {
            **next_record,
            "comfortable_streak": 0,
            "last_comfortable_date": None,
            "next_due_date": _add_days(local_date, 1),
        }
    if not _is_comfortable(event):
        return {**next_record, "next_due_date": _add_days(local_date, 1)}
    if record.get("last_comfortable_date") == local_date.isoformat():
        return {**next_record, "next_due_date": record.get("next_due_date") or _add_days(local_date, 1)}
    streak = record["comfortable_streak"] + 1
    return {
        **next_record,
        "comfortable_streak": streak,
        "last_comfortable_date": local_date.isoformat(),
        "next_due_date": _add_days(local_date, _interval_for(streak)),
    }


def reduce_review_events(events: Iterable[dict]) -> List[dict]:
    """Replay unique events by occurrence time then ID."""
    unique = {}
    for event in events:
        unique.setdefault(event["id"], event)
    records = {}
    ordered = sorted(unique.values(), key=lambda event: (_occurred_at(event), event["id"]))
    for event in ordered:
        key = sticker_key(event)
        records[key] = apply_review_event(records.get(key) or _empty_record(event), event)
    return [records[key] for key in sorted(records)]
