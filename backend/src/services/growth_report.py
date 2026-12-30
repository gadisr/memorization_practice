"""Additive ordered-funnel and repeat-day aggregates for the internal report."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any, Dict, Iterable, List, Optional, Set, Tuple
from uuid import UUID

from sqlalchemy.orm import Session

from ..models.measurement_event import MeasurementEvent, MeasurementGuestBinding, MeasurementOptOut
from ..models.practice_activity import PracticeActivity
from ..models.user import User
from ..repositories.measurement_repository import account_learner_key
from .local_dates import as_utc

GROWTH_VERSION = 1
PRACTICE_OUTCOMES = {"graded", "saved", "discarded"}
DRILL_FAMILIES = {
    "EDGE_NOTATION_DRILL": "notation",
    "CORNER_NOTATION_DRILL": "notation",
    "EDGE_TRACING_DRILL": "tracing",
    "CORNER_TRACING_DRILL": "tracing",
    "FLASH_PAIRS": "memorization",
    "EDGE_MEMORIZATION": "memorization",
    "CORNER_MEMORIZATION": "memorization",
    "ALGORITHM_DRILL": "smart_cube",
    "LETTER_EXECUTION": "smart_cube",
    "BLIND_SEQUENCE": "smart_cube",
}
SAFE_TOKEN = set("abcdefghijklmnopqrstuvwxyz0123456789_-")
STEP_RANK = {
    "visit": 0,
    "home_exposure": 1,
    "drill_setup": 2,
    "drill_select": 3,
    "drill_start": 4,
    "first_action": 5,
    "first_answer": 6,
    "graded_practice": 7,
    "drill_cancel": 8,
    "drill_retry": 9,
}


def _share(numerator: int, denominator: int) -> Optional[float]:
    if denominator == 0:
        return None
    return round(numerator / denominator, 4)


def _metric(numerator: int, denominator: int, pending: int = 0) -> dict:
    return {
        "numerator": numerator,
        "denominator": denominator,
        "share": _share(numerator, denominator),
        "pending": pending,
    }


def _median(values: List[float]) -> Optional[float]:
    if not values:
        return None
    ordered = sorted(values)
    mid = len(ordered) // 2
    if len(ordered) % 2:
        return ordered[mid]
    return (ordered[mid - 1] + ordered[mid]) / 2


def _family(drill_type: Optional[str]) -> str:
    if not drill_type:
        return "unknown"
    return DRILL_FAMILIES.get(drill_type, "unknown")


def _acquisition_bucket(value: Optional[str]) -> str:
    if not value:
        return "unknown"
    token = value.strip().lower()
    if token and len(token) <= 40 and set(token) <= SAFE_TOKEN:
        return token
    return "other"


def _last_completed_week(as_of: date) -> Tuple[date, date]:
    sunday = as_of if as_of.weekday() == 6 else as_of - timedelta(days=as_of.weekday() + 1)
    return sunday - timedelta(days=6), sunday


def _in_window(day: date, start: date, end: date, as_of: date) -> bool:
    return start <= day <= end and day <= as_of


class _Owner:
    def __init__(self, source: str, acquisition: str = "unknown"):
        self.source = source
        self.acquisition = acquisition
        self.events: List[MeasurementEvent] = []
        self.drill_dates: Set[date] = set()
        self.learning_dates: Set[date] = set()
        self.visit_dates: Set[date] = set()
        self.drill_types: Dict[date, str] = {}
        self.activity_ids: Set[str] = set()


def _owner_maps(db: Session) -> Tuple[Dict[str, _Owner], Dict[UUID, str], Set[str], Dict[str, UUID]]:
    bound = {row.guest_key: row.user_id for row in db.query(MeasurementGuestBinding)}
    opted = {row.learner_key for row in db.query(MeasurementOptOut)}
    owners: Dict[str, _Owner] = {}
    account_ids: Dict[UUID, str] = {}
    for user in db.query(User):
        key = account_learner_key(user.id)
        account_ids[user.id] = key
        owners[key] = _Owner("account", _acquisition_bucket(user.first_utm_source))
    return owners, account_ids, opted, bound


def _ensure_guest(owners: Dict[str, _Owner], learner_key: str) -> _Owner:
    if learner_key not in owners:
        owners[learner_key] = _Owner("guest")
    return owners[learner_key]


def _collect(db: Session, *, as_of: date) -> Tuple[Dict[str, _Owner], dict]:
    owners, account_ids, opted, bound = _owner_maps(db)
    missing_source = 0
    completions_without_attempt = 0
    completions_without_events = 0

    for row in db.query(PracticeActivity):
        if row.local_date > as_of:
            continue
        key = account_ids.get(row.user_id)
        if key is None:
            continue
        owner = owners[key]
        if row.kind == "drill" and row.outcome in PRACTICE_OUTCOMES:
            if row.activity_id in owner.activity_ids:
                continue
            owner.activity_ids.add(row.activity_id)
            owner.drill_dates.add(row.local_date)
            owner.learning_dates.add(row.local_date)
            owner.drill_types.setdefault(row.local_date, row.drill_type or "")
        elif row.kind == "lesson":
            owner.learning_dates.add(row.local_date)
        elif row.kind == "solve" and not bool(getattr(row, "withdrawn", False)):
            owner.learning_dates.add(row.local_date)

    for row in db.query(MeasurementEvent):
        if row.local_date > as_of or row.kind == "opt_out":
            continue
        account_id = row.user_id or bound.get(row.learner_key)
        if account_id is not None:
            key = account_ids.get(account_id)
            if key is None:
                continue
            owner = owners[key]
        else:
            if row.learner_key in opted:
                continue
            owner = _ensure_guest(owners, row.learner_key)
        owner.events.append(row)
        if row.kind == "visit":
            owner.visit_dates.add(row.local_date)
            if not row.entry_source:
                missing_source += 1
        if row.kind == "lesson":
            owner.learning_dates.add(row.local_date)
        if row.kind in {"solve", "journal", "first_attempt"}:
            owner.learning_dates.add(row.local_date)
        if row.kind == "graded_practice" and (row.outcome in PRACTICE_OUTCOMES or row.outcome is None):
            activity_id = row.activity_id or row.event_id
            if activity_id not in owner.activity_ids:
                owner.activity_ids.add(activity_id)
                owner.drill_dates.add(row.local_date)
                owner.learning_dates.add(row.local_date)
                owner.drill_types.setdefault(row.local_date, row.drill_type or "")
            if not row.attempt_id:
                completions_without_attempt += 1

    for owner in owners.values():
        if owner.source == "account" and owner.drill_dates and not any(event.kind == "graded_practice" for event in owner.events):
            completions_without_events += 1

    coverage = {
        "missing_source": missing_source,
        "opted_out": len(opted),
        "excluded_internal": {
            "observed": False,
            "limitation": "Internal and non-production traffic is denied before ingest, so those visits are absent from this report.",
        },
        "missing_instrumentation": {
            "completions_without_attempt": completions_without_attempt,
            "account_completions_without_events": completions_without_events,
        },
        "opt_out_limitation": "Opted-out guests stay out of funnel counts. Signed-in practice can still appear from dated activities.",
    }
    return owners, coverage


def _attempt_id(event: Any) -> Optional[str]:
    value = getattr(event, "attempt_id", None)
    if value is None:
        return None
    token = str(value).strip()
    return token or None


def _event_key(event: Any) -> Tuple:
    return (
        as_utc(event.occurred_at),
        STEP_RANK.get(event.kind, 50),
        getattr(event, "event_id", "") or "",
        event.kind,
    )


def _ordered_events(owner: _Owner) -> List[Any]:
    return sorted(owner.events, key=_event_key)


def _at_or_after(event: Any, visit: Any) -> bool:
    return _event_key(event) >= _event_key(visit)


def _first_event(owner: _Owner, kind: str) -> Optional[Any]:
    rows = [event for event in owner.events if event.kind == kind]
    if not rows:
        return None
    return min(rows, key=_event_key)


def _eligible_visit(owner: _Owner) -> Optional[Any]:
    return _first_event(owner, "visit")


def _eligible_events(owner: _Owner) -> List[Any]:
    visit = _eligible_visit(owner)
    rows = _ordered_events(owner)
    if visit is None:
        return rows
    return [event for event in rows if _at_or_after(event, visit)]


def _grade_counts(event: Any) -> bool:
    outcome = getattr(event, "outcome", None)
    return outcome in PRACTICE_OUTCOMES or outcome is None


def _empty_attempt() -> dict:
    return {
        "start": None,
        "answer": None,
        "completion": None,
        "cancel": None,
        "raw_answer": None,
        "raw_completion": None,
    }


def _attempts(owner: _Owner) -> Dict[str, dict]:
    grouped: Dict[str, dict] = {}
    unmatched_starts = 0
    visit = _eligible_visit(owner)
    for event in _ordered_events(owner):
        attempt_id = _attempt_id(event)
        eligible = visit is None or _at_or_after(event, visit)
        if event.kind == "drill_start" and not attempt_id:
            unmatched_starts += 1
            continue
        if not attempt_id:
            continue
        bucket = grouped.setdefault(attempt_id, _empty_attempt())
        if event.kind == "first_answer" and bucket["raw_answer"] is None:
            bucket["raw_answer"] = event
        if event.kind == "graded_practice" and _grade_counts(event) and bucket["raw_completion"] is None:
            bucket["raw_completion"] = event
        if not eligible:
            continue
        if event.kind == "drill_start" and bucket["start"] is None:
            bucket["start"] = event
            continue
        if bucket["start"] is None:
            continue
        if event.kind == "drill_cancel" and bucket["cancel"] is None:
            bucket["cancel"] = event
            continue
        if bucket["cancel"] is not None:
            continue
        if event.kind == "first_answer" and bucket["answer"] is None:
            bucket["answer"] = event
            continue
        if (
            event.kind == "graded_practice"
            and _grade_counts(event)
            and bucket["answer"] is not None
            and bucket["completion"] is None
        ):
            bucket["completion"] = event
    for bucket in grouped.values():
        if bucket["start"] is None:
            bucket["answer"] = bucket["raw_answer"]
            bucket["completion"] = bucket["raw_completion"]
        bucket.pop("raw_answer", None)
        bucket.pop("raw_completion", None)
    grouped["_unmatched_starts"] = {"count": unmatched_starts}
    return grouped


def _linked_completion(bucket: dict) -> bool:
    return bucket["start"] is not None and bucket["answer"] is not None and bucket["completion"] is not None


def _linked_answer(bucket: dict) -> bool:
    return bucket["start"] is not None and bucket["answer"] is not None


def _first_linked_answer(owner: _Owner) -> Optional[Any]:
    grouped = _attempts(owner)
    grouped.pop("_unmatched_starts", None)
    answers = [bucket["answer"] for bucket in grouped.values() if _linked_answer(bucket)]
    if not answers:
        return None
    return min(answers, key=_event_key)


def _first_linked_completion(owner: _Owner) -> Optional[Any]:
    grouped = _attempts(owner)
    grouped.pop("_unmatched_starts", None)
    grades = [bucket["completion"] for bucket in grouped.values() if _linked_completion(bucket)]
    if not grades:
        return None
    return min(grades, key=_event_key)


def _funnel_owners(owners: Dict[str, _Owner], *, cohort_from: date, cohort_to: date, as_of: date) -> List[_Owner]:
    selected = []
    for owner in owners.values():
        visit = _first_event(owner, "visit")
        if visit is None:
            continue
        if _in_window(visit.local_date, cohort_from, cohort_to, as_of):
            selected.append(owner)
    return selected


def _unmatched_counts(owners: Iterable[_Owner]) -> dict:
    unmatched_answers = unmatched_completions = unmatched_starts = 0
    for owner in owners:
        grouped = _attempts(owner)
        unmatched_starts += grouped.pop("_unmatched_starts")["count"]
        for bucket in grouped.values():
            if bucket["answer"] is not None and bucket["start"] is None:
                unmatched_answers += 1
            if bucket["completion"] is not None and bucket["start"] is None:
                unmatched_completions += 1
        for event in owner.events:
            if event.kind == "first_answer" and not _attempt_id(event):
                unmatched_answers += 1
            if event.kind == "graded_practice" and not _attempt_id(event) and _grade_counts(event):
                unmatched_completions += 1
    return {"starts": unmatched_starts, "answers": unmatched_answers, "completions": unmatched_completions}


def _build_funnel(owners: Iterable[_Owner], unmatched_owners: Iterable[_Owner]) -> dict:
    visit = selection = start = answer = completion = direct = 0
    attempts = cancellations = incomplete = 0
    visit_without_start = start_without_answer = answer_without_completion = 0

    for owner in owners:
        visit += 1
        eligible = _eligible_events(owner)
        has_select = any(event.kind == "drill_select" for event in eligible)
        starts = [event for event in eligible if event.kind == "drill_start"]
        has_start = bool(starts)
        first_start = min(starts, key=_event_key) if starts else None
        grouped = _attempts(owner)
        grouped.pop("_unmatched_starts", None)
        linked_answers = 0
        linked_completions = 0
        for bucket in grouped.values():
            if bucket["start"] is not None:
                attempts += 1
                if bucket["completion"] is None:
                    incomplete += 1
            if bucket["cancel"] is not None:
                cancellations += 1
            if _linked_answer(bucket):
                linked_answers += 1
            if _linked_completion(bucket):
                linked_completions += 1
        if has_select:
            selection += 1
        if has_start:
            start += 1
            prior_select = any(
                event.kind == "drill_select" and _event_key(event) <= _event_key(first_start)
                for event in eligible
            )
            if not prior_select:
                direct += 1
        else:
            visit_without_start += 1
        if linked_answers:
            answer += 1
        elif has_start:
            start_without_answer += 1
        if linked_completions:
            completion += 1
        elif linked_answers:
            answer_without_completion += 1

    return {
        "steps": {
            "visit": {"learners": visit},
            "selection": {"learners": selection, "optional": True},
            "start": {"learners": start},
            "first_answer": {"learners": answer},
            "completion": {"learners": completion},
        },
        "direct_start": {"learners": direct},
        "losses": {
            "visit_without_start": visit_without_start,
            "start_without_answer": start_without_answer,
            "answer_without_completion": answer_without_completion,
        },
        "attempts": attempts,
        "cancellations": cancellations,
        "incomplete_attempts": incomplete,
        "unmatched": _unmatched_counts(unmatched_owners),
    }


def _elapsed_seconds(later: Any, earlier: Any) -> float:
    return (as_utc(later.occurred_at) - as_utc(earlier.occurred_at)).total_seconds()


def _within_24h(later: Any, earlier: Any) -> bool:
    elapsed = _elapsed_seconds(later, earlier)
    return 0 <= elapsed <= 24 * 60 * 60


def _timing(owners: Iterable[_Owner], *, as_of: date) -> dict:
    seconds: List[float] = []
    mature = 0
    pending = 0
    completed = 0
    for owner in owners:
        visit = _eligible_visit(owner)
        if visit is None:
            continue
        answer = _first_linked_answer(owner)
        if answer is not None:
            elapsed = _elapsed_seconds(answer, visit)
            if elapsed >= 0:
                seconds.append(elapsed)
        if as_of < visit.local_date + timedelta(days=1):
            pending += 1
            continue
        mature += 1
        grade = _first_linked_completion(owner)
        if grade is not None and _within_24h(grade, visit):
            completed += 1
    median = _median(seconds)
    return {
        "time_to_first_answer_seconds": {
            "median": None if median is None else (int(median) if float(median).is_integer() else median),
            "count": len(seconds),
        },
        "completion_within_24h": {
            **_metric(completed, mature, pending),
        },
    }


def _return_metric(dates_by_owner: List[Set[date]], first_days: List[date], as_of: date, offset: Optional[int]) -> dict:
    mature_num = 0
    mature_den = 0
    pending = 0
    for dates, first in zip(dates_by_owner, first_days):
        if offset is None:
            if as_of <= first:
                pending += 1
                continue
            mature_den += 1
            if any(day > first and day <= as_of for day in dates):
                mature_num += 1
            continue
        if as_of < first + timedelta(days=offset):
            pending += 1
            continue
        mature_den += 1
        if first + timedelta(days=offset) in dates:
            mature_num += 1
    return _metric(mature_num, mature_den, pending)


def _cohort_first_dates(owners: Iterable[_Owner], attr: str, cohort_from: date, cohort_to: date, as_of: date) -> List[Tuple[_Owner, date]]:
    rows = []
    for owner in owners:
        dates = getattr(owner, attr)
        if not dates:
            continue
        first = min(dates)
        if _in_window(first, cohort_from, cohort_to, as_of):
            rows.append((owner, first))
    return rows


def _weekly(owners: Iterable[_Owner], as_of: date) -> dict:
    monday, sunday = _last_completed_week(as_of)
    completers = 0
    two_day = 0
    if as_of < sunday:
        return {
            "week_start": monday.isoformat(),
            "week_end": sunday.isoformat(),
            "two_day_learners": 0,
            "weekly_completers": 0,
            "share": None,
            "pending": True,
        }
    for owner in owners:
        days = {day for day in owner.drill_dates if monday <= day <= sunday}
        if not days:
            continue
        completers += 1
        if len(days) >= 2:
            two_day += 1
    return {
        "week_start": monday.isoformat(),
        "week_end": sunday.isoformat(),
        "two_day_learners": two_day,
        "weekly_completers": completers,
        "share": _share(two_day, completers),
        "pending": False,
    }


VALID_HOME_VARIANTS = {"control", "treatment"}


def _split_bucket() -> dict:
    return {"visit": 0, "start": 0, "completion": 0, "exposure": 0}


def _variant_bucket() -> dict:
    return {
        "visit": 0,
        "start": 0,
        "first_answer": 0,
        "completion": 0,
        "exposure": 0,
        "mature": 0,
        "converted": 0,
        "pending": 0,
    }


def _eligible_exposure(owner: _Owner) -> Optional[Any]:
    """Return the first visible home exposure at or after the eligible visit."""
    visit = _eligible_visit(owner)
    if visit is None:
        return None
    for event in _ordered_events(owner):
        if event.kind != "home_exposure":
            continue
        if getattr(event, "variant", None) not in VALID_HOME_VARIANTS:
            continue
        if not _at_or_after(event, visit):
            continue
        return event
    return None


def _post_exposure_outcomes(owner: _Owner, exposure: Any) -> Tuple[bool, bool, Optional[Any]]:
    """Collect start, first answer and first completion from attempts begun after exposure."""
    grouped = _attempts(owner)
    grouped.pop("_unmatched_starts", None)
    started = False
    answered = False
    completions: List[Any] = []
    for bucket in grouped.values():
        start = bucket["start"]
        if start is None or _event_key(start) < _event_key(exposure):
            continue
        started = True
        if _linked_answer(bucket):
            answered = True
        if _linked_completion(bucket):
            completions.append(bucket["completion"])
    first_completion = min(completions, key=_event_key) if completions else None
    return started, answered, first_completion


def _splits(
    funnel_owners: List[_Owner],
    all_owners: Iterable[_Owner],
    as_of: Optional[date] = None,
) -> dict:
    """Split funnel owners, attributing each learner to the first eligible home exposure."""
    source: Dict[str, dict] = {}
    entry: Dict[str, dict] = {}
    acquisition: Dict[str, dict] = {}
    variant: Dict[str, dict] = {}
    family: Dict[str, dict] = {}
    owners_for_as_of = list(all_owners)

    def bump(store: Dict[str, dict], key: str, field: str) -> None:
        store.setdefault(key, _split_bucket())
        store[key][field] += 1

    if as_of is None:
        dated = [
            event.local_date
            for owner in [*funnel_owners, *owners_for_as_of]
            for event in owner.events
            if getattr(event, "local_date", None) is not None
        ]
        as_of = max(dated) + timedelta(days=1) if dated else date.max

    for owner in funnel_owners:
        visit = _eligible_visit(owner)
        source_key = owner.source
        entry_key = visit.entry_source if visit and visit.entry_source else "unknown"
        acquisition_key = owner.acquisition if owner.source == "account" else "unknown"
        bump(source, source_key, "visit")
        bump(entry, entry_key, "visit")
        bump(acquisition, acquisition_key, "visit")
        if any(event.kind == "drill_start" for event in _eligible_events(owner)):
            bump(source, source_key, "start")
            bump(entry, entry_key, "start")
            bump(acquisition, acquisition_key, "start")
        grouped = _attempts(owner)
        grouped.pop("_unmatched_starts", None)
        if any(_linked_completion(bucket) for bucket in grouped.values()):
            bump(source, source_key, "completion")
            bump(entry, entry_key, "completion")
            bump(acquisition, acquisition_key, "completion")
        exposure = _eligible_exposure(owner)
        if exposure is None:
            continue
        name = exposure.variant
        bucket = variant.setdefault(name, _variant_bucket())
        bucket["exposure"] += 1
        bucket["visit"] += 1
        started, answered, completion = _post_exposure_outcomes(owner, exposure)
        if started:
            bucket["start"] += 1
        if answered:
            bucket["first_answer"] += 1
        if completion is not None:
            bucket["completion"] += 1
        if as_of < exposure.local_date + timedelta(days=1):
            bucket["pending"] += 1
            continue
        bucket["mature"] += 1
        if completion is not None and _within_24h(completion, exposure):
            bucket["converted"] += 1

    for owner in owners_for_as_of:
        if not owner.drill_dates:
            continue
        first = min(owner.drill_dates)
        bump(family, _family(owner.drill_types.get(first)), "completion")

    published = {}
    for name, bucket in variant.items():
        published[name] = {
            "visit": bucket["visit"],
            "start": bucket["start"],
            "first_answer": bucket["first_answer"],
            "completion": bucket["completion"],
            "exposure": bucket["exposure"],
            "completion_within_24h": _metric(bucket["converted"], bucket["mature"], bucket["pending"]),
        }

    return {
        "source": source,
        "entry": entry,
        "acquisition": acquisition,
        "home_variant": published,
        "drill_family": family,
    }


def build_growth_report(
    db: Session,
    *,
    as_of: date,
    cohort_from: date,
    cohort_to: date,
) -> dict:
    """Return the versioned funnel, timing, weekly and drill-return section."""
    owners, coverage = _collect(db, as_of=as_of)
    funnel_owners = _funnel_owners(owners, cohort_from=cohort_from, cohort_to=cohort_to, as_of=as_of)
    drill_rows = _cohort_first_dates(owners.values(), "drill_dates", cohort_from, cohort_to, as_of)
    visit_rows = []
    for owner in owners.values():
        if not owner.visit_dates:
            continue
        first = min(owner.visit_dates)
        if _in_window(first, cohort_from, cohort_to, as_of):
            visit_rows.append((owner, first))
    learning_rows = _cohort_first_dates(owners.values(), "learning_dates", cohort_from, cohort_to, as_of)

    return {
        "version": GROWTH_VERSION,
        "funnel": _build_funnel(funnel_owners, owners.values()),
        "timing": _timing(funnel_owners, as_of=as_of),
        "weekly": _weekly(owners.values(), as_of),
        "drill_return": {
            "repeat_later_day": _return_metric(
                [owner.drill_dates for owner, _ in drill_rows],
                [first for _, first in drill_rows],
                as_of,
                None,
            ),
            "d1": _return_metric(
                [owner.drill_dates for owner, _ in drill_rows],
                [first for _, first in drill_rows],
                as_of,
                1,
            ),
            "d7": _return_metric(
                [owner.drill_dates for owner, _ in drill_rows],
                [first for _, first in drill_rows],
                as_of,
                7,
            ),
        },
        "site_return": {
            "d1": _return_metric(
                [owner.visit_dates for owner, _ in visit_rows],
                [first for _, first in visit_rows],
                as_of,
                1,
            ),
            "later_day": _return_metric(
                [owner.visit_dates for owner, _ in visit_rows],
                [first for _, first in visit_rows],
                as_of,
                None,
            ),
        },
        "learning_days": {
            "d1": _return_metric(
                [owner.learning_dates for owner, _ in learning_rows],
                [first for _, first in learning_rows],
                as_of,
                1,
            ),
        },
        "splits": _splits(funnel_owners, owners.values(), as_of),
        "coverage": coverage,
    }
