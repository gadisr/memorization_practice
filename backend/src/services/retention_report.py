"""Internal retention aggregates with mature denominators and source coverage."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from typing import Dict, Iterable, Optional, Set
from uuid import UUID

from sqlalchemy.orm import Session

from ..models.measurement_event import MeasurementEvent, MeasurementGuestBinding, MeasurementOptOut
from ..models.practice_activity import PracticeActivity
from ..models.session import NotationSession, Session as SessionModel
from ..models.user import User
from ..repositories.measurement_repository import account_learner_key
from .growth_report import build_growth_report

INSUFFICIENT = "insufficient data"
PRACTICE_OUTCOMES = {"graded", "saved", "discarded"}
FIRST_WEEK_DAYS = range(1, 7)
HABIT_DAYS = 4
RETAIN_DAYS = 400


@dataclass
class LearnerHistory:
    """Practice dates for one learner, with the labels the report needs."""

    key: str
    source: str
    dates: Set[date] = field(default_factory=set)
    first_observed: bool = False
    opted_out: bool = False


def _qualifying_activity(row: PracticeActivity) -> bool:
    if row.kind == "drill" and row.outcome in PRACTICE_OUTCOMES:
        return True
    return row.kind == "solve" and not bool(getattr(row, "withdrawn", False))


def _qualifying_event(row: MeasurementEvent) -> bool:
    if row.kind == "graded_practice" and (row.outcome in PRACTICE_OUTCOMES or row.outcome is None):
        return True
    return row.kind in {"solve", "journal", "first_attempt"}


def _window_mature(activation: date, as_of: date, days: int) -> bool:
    return as_of >= activation + timedelta(days=days)


def _share(numerator: int, denominator: int) -> Optional[float]:
    if denominator == 0:
        return None
    return round(numerator / denominator, 4)


def _metric(numerator: int, denominator: int) -> dict:
    return {"numerator": numerator, "denominator": denominator, "share": _share(numerator, denominator)}


def _session_dates(db: Session) -> Dict[UUID, date]:
    """Earliest stored session date per account, used only to label first-observed histories."""
    earliest: Dict[UUID, date] = {}
    for model in (SessionModel, NotationSession):
        for user_id, session_date in db.query(model.user_id, model.session_date):
            day = session_date.date() if isinstance(session_date, datetime) else session_date
            previous = earliest.get(user_id)
            if previous is None or day < previous:
                earliest[user_id] = day
    return earliest


def collect_learners(db: Session, *, as_of: date) -> List[LearnerHistory]:
    """Build one history per account and per unlinked guest."""
    accounts: Dict[UUID, LearnerHistory] = {}
    guests: Dict[str, LearnerHistory] = {}
    bound = {row.guest_key: row.user_id for row in db.query(MeasurementGuestBinding)}
    opted = {row.learner_key for row in db.query(MeasurementOptOut)}
    session_dates = _session_dates(db)

    for user in db.query(User):
        accounts[user.id] = LearnerHistory(key=account_learner_key(user.id), source="account")

    for row in db.query(PracticeActivity):
        if not _qualifying_activity(row) or row.local_date > as_of:
            continue
        history = accounts.setdefault(row.user_id, LearnerHistory(key=account_learner_key(row.user_id), source="account"))
        history.dates.add(row.local_date)

    for row in db.query(MeasurementEvent):
        if row.local_date > as_of or row.kind == "opt_out":
            continue
        owner = row.user_id or bound.get(row.learner_key)
        if owner is not None:
            history = accounts.setdefault(owner, LearnerHistory(key=account_learner_key(owner), source="account"))
        else:
            if row.learner_key in opted:
                continue
            history = guests.setdefault(row.learner_key, LearnerHistory(key=row.learner_key, source="guest"))
        if _qualifying_event(row):
            history.dates.add(row.local_date)
        if row.learner_key in opted:
            history.opted_out = True

    for user_id, history in accounts.items():
        if not history.dates:
            continue
        first_activity = min(history.dates)
        first_session = session_dates.get(user_id)
        if first_session is not None and first_session < first_activity:
            history.first_observed = True

    return [history for history in [*accounts.values(), *guests.values()] if history.dates]


def _activation(history: LearnerHistory) -> date:
    return min(history.dates)


def _practiced_on(history: LearnerHistory, day: date) -> bool:
    return day in history.dates


def _distinct_in_first_week(history: LearnerHistory) -> int:
    start = _activation(history)
    end = start + timedelta(days=6)
    return len([day for day in history.dates if start <= day <= end])


def build_retention_report(
    db: Session,
    *,
    as_of: date,
    cohort_from: date,
    cohort_to: date,
) -> dict:
    """Return numerator, denominator and coverage for the requested activation cohort."""
    learners = collect_learners(db, as_of=as_of)
    accounts = [row for row in learners if row.source == "account"]
    guests = [row for row in learners if row.source == "guest"]

    in_cohort = [
        row for row in accounts
        if cohort_from <= _activation(row) <= cohort_to
    ]
    first_observed = [row for row in in_cohort if row.first_observed]
    baseline = [row for row in in_cohort if not row.first_observed]

    def mature(rows: Iterable[LearnerHistory], days: int) -> List[LearnerHistory]:
        return [row for row in rows if _window_mature(_activation(row), as_of, days)]

    first_week = mature(baseline, 6)
    d1_rows = mature(baseline, 1)
    d7_rows = mature(baseline, 7)
    habit_rows = first_week

    metrics = {
        "first_week_return": _metric(
            sum(1 for row in first_week if any(_practiced_on(row, _activation(row) + timedelta(days=day)) for day in FIRST_WEEK_DAYS)),
            len(first_week),
        ),
        "d1": _metric(
            sum(1 for row in d1_rows if _practiced_on(row, _activation(row) + timedelta(days=1))),
            len(d1_rows),
        ),
        "d7": _metric(
            sum(1 for row in d7_rows if _practiced_on(row, _activation(row) + timedelta(days=7))),
            len(d7_rows),
        ),
        "habit": _metric(
            sum(1 for row in habit_rows if _distinct_in_first_week(row) >= HABIT_DAYS),
            len(habit_rows),
        ),
    }
    eligible = {name: values["denominator"] for name, values in metrics.items()}
    status = "ok" if eligible["first_week_return"] else INSUFFICIENT

    account_ids_with_events = {
        row.user_id for row in db.query(MeasurementEvent) if row.user_id is not None
    }
    accounts_with_practice = {row.key for row in accounts}
    return {
        "status": status,
        "as_of": as_of.isoformat(),
        "cohort_from": cohort_from.isoformat(),
        "cohort_to": cohort_to.isoformat(),
        "metrics": metrics,
        "eligible": eligible,
        "exclusions": {
            "immature_first_week": len([row for row in baseline if not _window_mature(_activation(row), as_of, 6)]),
            "first_observed": len(first_observed),
            "outside_cohort": len([
                row for row in accounts
                if row.dates and not (cohort_from <= _activation(row) <= cohort_to)
            ]),
            "opted_out": db.query(MeasurementOptOut).count(),
        },
        "coverage": {
            "accounts": len(accounts_with_practice),
            "unlinked_guests": len(guests),
            "account_practice_without_events": len([
                row for row in db.query(User)
                if row.id not in account_ids_with_events
                and db.query(PracticeActivity).filter(PracticeActivity.user_id == row.id).first()
            ]),
            "guest_events": db.query(MeasurementEvent).filter(MeasurementEvent.user_id.is_(None)).count(),
        },
        "growth": build_growth_report(db, as_of=as_of, cohort_from=cohort_from, cohort_to=cohort_to),
    }


def cleanup_measurement_events(
    db: Session,
    *,
    as_of: date,
    retain_days: int = RETAIN_DAYS,
    learner_key: Optional[str] = None,
) -> int:
    """Delete newly stored events past the retention window, or all events for one key."""
    query = db.query(MeasurementEvent)
    if learner_key:
        query = query.filter(MeasurementEvent.learner_key == learner_key)
    else:
        cutoff = datetime.combine(as_of - timedelta(days=retain_days), datetime.min.time(), tzinfo=timezone.utc)
        query = query.filter(MeasurementEvent.occurred_at < cutoff)
    removed = query.delete(synchronize_session=False)
    db.commit()
    return removed
