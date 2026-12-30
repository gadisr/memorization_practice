"""Chronological funnel linkage and valid 24-hour timing."""

import json
import os
import subprocess
import sys
from datetime import date, datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlalchemy import create_engine
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from src.core.database import Base
from src.models.measurement_event import MeasurementEvent, MeasurementGuestBinding, MeasurementOptOut
from src.models.practice_activity import PracticeActivity
from src.models.session import NotationSession, Session as SessionModel
from src.models.user import User
from src.services.growth_report import _Owner, _build_funnel, _timing
from src.services.local_dates import resolve_time_zone, to_local_date
from src.services.retention_report import build_retention_report

AS_OF = date(2026, 12, 28)
COHORT_FROM = date(2026, 12, 21)
COHORT_TO = date(2026, 12, 28)
BACKEND = Path(__file__).resolve().parents[1]


@compiles(JSONB, "sqlite")
def _jsonb_as_json(_type, _compiler, **_kwargs):
    return "JSON"


@pytest.fixture
def db():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    models = (
        User, SessionModel, NotationSession, PracticeActivity,
        MeasurementEvent, MeasurementGuestBinding, MeasurementOptOut,
    )
    Base.metadata.create_all(engine, tables=[model.__table__ for model in models])
    session = sessionmaker(bind=engine)()
    yield session
    session.close()
    engine.dispose()


def add_event(db, learner_key, event, *, user_id=None, source="guest"):
    occurred = datetime.fromisoformat(event["occurred_at"].replace("Z", "+00:00"))
    zone = resolve_time_zone(event.get("time_zone", "UTC"))
    row = MeasurementEvent(
        event_id=event["event_id"],
        version=1,
        kind=event["kind"],
        learner_key=learner_key,
        user_id=user_id,
        occurred_at=occurred,
        time_zone=zone.key,
        is_time_zone_fallback=bool(event.get("is_time_zone_fallback", False)),
        local_date=to_local_date(occurred, zone),
        source_category=source,
        activity_id=event.get("activity_id"),
        drill_type=event.get("drill_type"),
        outcome=event.get("outcome"),
        entry_source=event.get("entry_source"),
        attempt_id=event.get("attempt_id"),
        variant=event.get("variant"),
    )
    db.add(row)
    db.commit()
    return row


def add_practice(db, user, activity_id, local_date, **overrides):
    values = {
        "user_id": user.id,
        "activity_id": activity_id,
        "version": 1,
        "kind": "drill",
        "outcome": "graded",
        "occurred_at": datetime.fromisoformat(f"{local_date}T15:00:00+00:00"),
        "time_zone": "UTC",
        "is_time_zone_fallback": False,
        "local_date": date.fromisoformat(local_date),
        "drill_type": "FLASH_PAIRS",
        **overrides,
    }
    db.add(PracticeActivity(**values))
    db.commit()


def growth(db, **overrides):
    payload = build_retention_report(
        db,
        as_of=overrides.get("as_of", AS_OF),
        cohort_from=overrides.get("cohort_from", COHORT_FROM),
        cohort_to=overrides.get("cohort_to", COHORT_TO),
    )
    return payload["growth"]


def seed(db, learner_key, events, *, reverse=False, source="guest", user_id=None):
    rows = list(reversed(events)) if reverse else list(events)
    for event in rows:
        add_event(db, learner_key, event, user_id=user_id, source=source)


def visit(prefix, occurred="2026-12-21T12:00:00Z", **overrides):
    return {
        "event_id": f"{prefix}_visit",
        "kind": "visit",
        "occurred_at": occurred,
        "time_zone": "UTC",
        "entry_source": "home",
        **overrides,
    }


def attempt_flow(prefix, attempt_id, start, answer, grade, **overrides):
    zone = overrides.get("time_zone", "UTC")
    drill = overrides.get("drill_type", "EDGE_NOTATION_DRILL")
    outcome = overrides.get("outcome", "graded")
    return [
        {
            "event_id": f"{prefix}_start",
            "kind": "drill_start",
            "occurred_at": start,
            "time_zone": zone,
            "drill_type": drill,
            "attempt_id": attempt_id,
            "entry_source": overrides.get("entry_source", "home"),
        },
        {
            "event_id": f"{prefix}_answer",
            "kind": "first_answer",
            "occurred_at": answer,
            "time_zone": zone,
            "drill_type": drill,
            "attempt_id": attempt_id,
        },
        {
            "event_id": f"{prefix}_grade",
            "kind": "graded_practice",
            "occurred_at": grade,
            "time_zone": zone,
            "drill_type": drill,
            "outcome": outcome,
            "activity_id": f"{prefix}_act",
            "attempt_id": attempt_id,
        },
    ]


def helper_owner(hours):
    person = _Owner("guest")
    for kind, hour in zip(
        ("visit", "home_exposure", "drill_start", "first_answer", "graded_practice"),
        hours,
    ):
        ts = datetime(2026, 12, 20, hour, tzinfo=timezone.utc)
        person.events.append(
            SimpleNamespace(
                kind=kind,
                occurred_at=ts,
                local_date=ts.date(),
                entry_source="home",
                variant="control" if kind == "home_exposure" else None,
                attempt_id=None if kind in ("visit", "home_exposure") else "attempt",
                drill_type="EDGE_NOTATION_DRILL",
                outcome="graded" if kind == "graded_practice" else None,
            )
        )
    return person


def test_helper_order_ignores_arrival_and_reversed_timestamps():
    ordered = helper_owner([1, 2, 3, 4, 5])
    ordered.events.reverse()
    funnel = _build_funnel([ordered], [ordered])
    assert funnel["steps"]["completion"]["learners"] == 1
    timing = _timing([ordered], as_of=date(2026, 12, 25))
    assert timing["time_to_first_answer_seconds"]["median"] >= 0
    assert timing["completion_within_24h"]["numerator"] == 1

    for hours in ([4, 4, 3, 2, 1], [1, 2, 4, 3, 5], [1, 2, 3, 5, 4]):
        person = helper_owner(hours)
        person.events.reverse()
        funnel = _build_funnel([person], [person])
        assert funnel["steps"]["completion"]["learners"] == 0, hours
        timing = _timing([person], as_of=date(2026, 12, 25))
        median = timing["time_to_first_answer_seconds"]["median"]
        assert median is None or median >= 0
        if hours[0] > hours[-1]:
            assert timing["completion_within_24h"]["numerator"] == 0


def test_shuffled_ingestion_still_counts_ordered_completion(db):
    seed(
        db,
        "shuffle001",
        [visit("shuffle001"), *attempt_flow("shuffle001", "att_shuf01", "2026-12-21T12:05:00Z", "2026-12-21T12:08:00Z", "2026-12-21T12:10:00Z")],
        reverse=True,
    )
    report = growth(db)
    assert report["funnel"]["steps"]["visit"]["learners"] == 1
    assert report["funnel"]["steps"]["start"]["learners"] == 1
    assert report["funnel"]["steps"]["first_answer"]["learners"] == 1
    assert report["funnel"]["steps"]["completion"]["learners"] == 1
    assert report["timing"]["time_to_first_answer_seconds"]["median"] == 480
    assert report["timing"]["completion_within_24h"]["numerator"] == 1


def test_reversed_and_out_of_order_steps_do_not_complete(db):
    seed(
        db,
        "reverse001",
        [
            visit("reverse001", "2026-12-21T16:00:00Z"),
            *attempt_flow("reverse001", "att_rev001", "2026-12-21T15:00:00Z", "2026-12-21T14:00:00Z", "2026-12-21T13:00:00Z"),
        ],
        reverse=True,
    )
    seed(
        db,
        "answerfirst",
        [
            visit("answerfirst"),
            *attempt_flow("answerfirst", "att_ans001", "2026-12-21T12:08:00Z", "2026-12-21T12:05:00Z", "2026-12-21T12:10:00Z"),
        ],
    )
    seed(
        db,
        "gradeearly1",
        [
            visit("gradeearly1"),
            *attempt_flow("gradeearly1", "att_grd001", "2026-12-21T12:05:00Z", "2026-12-21T12:10:00Z", "2026-12-21T12:08:00Z"),
        ],
    )
    report = growth(db)
    assert report["funnel"]["steps"]["visit"]["learners"] == 3
    assert report["funnel"]["steps"]["completion"]["learners"] == 0
    assert report["timing"]["time_to_first_answer_seconds"]["median"] is None or report["timing"]["time_to_first_answer_seconds"]["median"] >= 0
    assert report["timing"]["completion_within_24h"]["numerator"] == 0


def test_equal_timestamps_follow_causal_step_order(db):
    instant = "2026-12-21T12:00:00Z"
    seed(
        db,
        "equaltime1",
        [visit("equaltime1", instant), *attempt_flow("equaltime1", "att_eq0001", instant, instant, instant)],
        reverse=True,
    )
    report = growth(db)
    assert report["funnel"]["steps"]["completion"]["learners"] == 1
    assert report["timing"]["time_to_first_answer_seconds"]["median"] == 0
    assert report["timing"]["completion_within_24h"]["numerator"] == 1


def test_duplicates_and_earlier_invalid_events_keep_the_earliest_valid_sequence(db):
    seed(
        db,
        "dupvalid01",
        [
            visit("dupvalid01"),
            {
                "event_id": "dupvalid01_early_answer",
                "kind": "first_answer",
                "occurred_at": "2026-12-21T11:00:00Z",
                "time_zone": "UTC",
                "drill_type": "EDGE_NOTATION_DRILL",
                "attempt_id": "att_dup001",
            },
            {
                "event_id": "dupvalid01_start_late",
                "kind": "drill_start",
                "occurred_at": "2026-12-21T12:20:00Z",
                "time_zone": "UTC",
                "drill_type": "EDGE_NOTATION_DRILL",
                "attempt_id": "att_dup001",
            },
            {
                "event_id": "dupvalid01_start",
                "kind": "drill_start",
                "occurred_at": "2026-12-21T12:05:00Z",
                "time_zone": "UTC",
                "drill_type": "EDGE_NOTATION_DRILL",
                "attempt_id": "att_dup001",
            },
            {
                "event_id": "dupvalid01_answer",
                "kind": "first_answer",
                "occurred_at": "2026-12-21T12:08:00Z",
                "time_zone": "UTC",
                "drill_type": "EDGE_NOTATION_DRILL",
                "attempt_id": "att_dup001",
            },
            {
                "event_id": "dupvalid01_answer_dup",
                "kind": "first_answer",
                "occurred_at": "2026-12-21T12:09:00Z",
                "time_zone": "UTC",
                "drill_type": "EDGE_NOTATION_DRILL",
                "attempt_id": "att_dup001",
            },
            {
                "event_id": "dupvalid01_grade",
                "kind": "graded_practice",
                "occurred_at": "2026-12-21T12:10:00Z",
                "time_zone": "UTC",
                "drill_type": "EDGE_NOTATION_DRILL",
                "outcome": "graded",
                "activity_id": "dupvalid01_act",
                "attempt_id": "att_dup001",
            },
        ],
        reverse=True,
    )
    report = growth(db)
    assert report["funnel"]["steps"]["completion"]["learners"] == 1
    assert report["funnel"]["attempts"] == 1
    assert report["timing"]["time_to_first_answer_seconds"]["median"] == 480


def test_cancellation_and_retry_do_not_link_across_boundaries(db):
    seed(
        db,
        "cancelbnd1",
        [
            visit("cancelbnd1"),
            {
                "event_id": "cancelbnd1_start",
                "kind": "drill_start",
                "occurred_at": "2026-12-21T12:05:00Z",
                "time_zone": "UTC",
                "drill_type": "FLASH_PAIRS",
                "attempt_id": "att_can001",
            },
            {
                "event_id": "cancelbnd1_answer",
                "kind": "first_answer",
                "occurred_at": "2026-12-21T12:06:00Z",
                "time_zone": "UTC",
                "drill_type": "FLASH_PAIRS",
                "attempt_id": "att_can001",
            },
            {
                "event_id": "cancelbnd1_cancel",
                "kind": "drill_cancel",
                "occurred_at": "2026-12-21T12:07:00Z",
                "time_zone": "UTC",
                "drill_type": "FLASH_PAIRS",
                "attempt_id": "att_can001",
            },
            {
                "event_id": "cancelbnd1_grade",
                "kind": "graded_practice",
                "occurred_at": "2026-12-21T12:08:00Z",
                "time_zone": "UTC",
                "drill_type": "FLASH_PAIRS",
                "outcome": "graded",
                "activity_id": "cancelbnd1_act",
                "attempt_id": "att_can001",
            },
        ],
    )
    seed(
        db,
        "retryok001",
        [
            visit("retryok001"),
            {
                "event_id": "retryok001_start1",
                "kind": "drill_start",
                "occurred_at": "2026-12-21T12:05:00Z",
                "time_zone": "UTC",
                "drill_type": "FLASH_PAIRS",
                "attempt_id": "att_ret001",
            },
            {
                "event_id": "retryok001_cancel",
                "kind": "drill_cancel",
                "occurred_at": "2026-12-21T12:06:00Z",
                "time_zone": "UTC",
                "drill_type": "FLASH_PAIRS",
                "attempt_id": "att_ret001",
            },
            {
                "event_id": "retryok001_retry",
                "kind": "drill_retry",
                "occurred_at": "2026-12-21T12:07:00Z",
                "time_zone": "UTC",
                "drill_type": "FLASH_PAIRS",
                "attempt_id": "att_ret001",
            },
            *attempt_flow("retryok001b", "att_ret002", "2026-12-21T12:08:00Z", "2026-12-21T12:09:00Z", "2026-12-21T12:10:00Z"),
        ],
    )
    report = growth(db)
    assert report["funnel"]["steps"]["completion"]["learners"] == 1
    assert report["funnel"]["cancellations"] == 2
    assert report["funnel"]["unmatched"]["completions"] == 0


def test_different_attempt_ids_and_missing_visit_stay_unlinked(db):
    seed(
        db,
        "diffids001",
        [
            visit("diffids001"),
            {
                "event_id": "diffids001_start",
                "kind": "drill_start",
                "occurred_at": "2026-12-21T12:05:00Z",
                "time_zone": "UTC",
                "drill_type": "EDGE_NOTATION_DRILL",
                "attempt_id": "att_aaa001",
            },
            {
                "event_id": "diffids001_answer",
                "kind": "first_answer",
                "occurred_at": "2026-12-21T12:08:00Z",
                "time_zone": "UTC",
                "drill_type": "EDGE_NOTATION_DRILL",
                "attempt_id": "att_bbb001",
            },
            {
                "event_id": "diffids001_grade",
                "kind": "graded_practice",
                "occurred_at": "2026-12-21T12:10:00Z",
                "time_zone": "UTC",
                "drill_type": "EDGE_NOTATION_DRILL",
                "outcome": "graded",
                "activity_id": "diffids001_act",
                "attempt_id": "att_bbb001",
            },
        ],
    )
    seed(
        db,
        "novisit001",
        attempt_flow("novisit001", "att_nov001", "2026-12-21T12:05:00Z", "2026-12-21T12:08:00Z", "2026-12-21T12:10:00Z"),
    )
    report = growth(db)
    assert report["funnel"]["steps"]["visit"]["learners"] == 1
    assert report["funnel"]["steps"]["start"]["learners"] == 1
    assert report["funnel"]["steps"]["first_answer"]["learners"] == 0
    assert report["funnel"]["steps"]["completion"]["learners"] == 0
    assert report["funnel"]["unmatched"]["answers"] >= 1
    assert report["funnel"]["unmatched"]["completions"] >= 1


def test_identity_switch_does_not_join_unbound_owners(db):
    seed(
        db,
        "guestowner1",
        [
            visit("guestowner1"),
            {
                "event_id": "guestowner1_start",
                "kind": "drill_start",
                "occurred_at": "2026-12-21T12:05:00Z",
                "time_zone": "UTC",
                "drill_type": "EDGE_NOTATION_DRILL",
                "attempt_id": "att_shared1",
            },
            {
                "event_id": "guestowner1_answer",
                "kind": "first_answer",
                "occurred_at": "2026-12-21T12:08:00Z",
                "time_zone": "UTC",
                "drill_type": "EDGE_NOTATION_DRILL",
                "attempt_id": "att_shared1",
            },
        ],
    )
    user = User(id=uuid4(), firebase_uid=uuid4().hex, email=f"{uuid4().hex}@example.com")
    db.add(user)
    db.commit()
    add_event(
        db,
        f"acct_{user.id.hex[:24]}",
        {
            "event_id": "acctowner1_grade",
            "kind": "graded_practice",
            "occurred_at": "2026-12-21T12:10:00Z",
            "time_zone": "UTC",
            "drill_type": "EDGE_NOTATION_DRILL",
            "outcome": "graded",
            "activity_id": "acctowner1_act",
            "attempt_id": "att_shared1",
        },
        user_id=user.id,
        source="account",
    )
    report = growth(db)
    assert report["funnel"]["steps"]["completion"]["learners"] == 0
    assert report["funnel"]["unmatched"]["completions"] >= 1


def test_setup_is_not_selection_and_direct_start_requires_no_prior_select(db):
    seed(
        db,
        "directsel1",
        [
            visit("directsel1", entry_source="lesson"),
            {
                "event_id": "directsel1_setup",
                "kind": "drill_setup",
                "occurred_at": "2026-12-21T12:04:00Z",
                "time_zone": "UTC",
                "drill_type": "EDGE_NOTATION_DRILL",
                "entry_source": "lesson",
            },
            *attempt_flow("directsel1", "att_dir001", "2026-12-21T12:05:00Z", "2026-12-21T12:08:00Z", "2026-12-21T12:10:00Z", entry_source="lesson"),
        ],
    )
    seed(
        db,
        "explicit01",
        [
            visit("explicit01", entry_source="catalog"),
            {
                "event_id": "explicit01_select",
                "kind": "drill_select",
                "occurred_at": "2026-12-21T12:04:00Z",
                "time_zone": "UTC",
                "drill_type": "FLASH_PAIRS",
                "entry_source": "catalog",
            },
            *attempt_flow("explicit01", "att_exp001", "2026-12-21T12:05:00Z", "2026-12-21T12:08:00Z", "2026-12-21T12:10:00Z", drill_type="FLASH_PAIRS", entry_source="catalog"),
        ],
    )
    report = growth(db)
    assert report["funnel"]["steps"]["selection"]["learners"] == 1
    assert report["funnel"]["steps"]["selection"]["optional"] is True
    assert report["funnel"]["direct_start"]["learners"] == 1
    assert report["funnel"]["steps"]["completion"]["learners"] == 2


def test_first_answer_time_uses_the_first_valid_linked_answer_after_visit(db):
    seed(
        db,
        "previsit01",
        [
            {
                "event_id": "previsit01_early_answer",
                "kind": "first_answer",
                "occurred_at": "2026-12-21T11:00:00Z",
                "time_zone": "UTC",
                "drill_type": "EDGE_NOTATION_DRILL",
                "attempt_id": "att_pre001",
            },
            visit("previsit01"),
            *attempt_flow("previsit01", "att_pre001", "2026-12-21T12:05:00Z", "2026-12-21T12:10:00Z", "2026-12-21T12:12:00Z"),
        ],
        reverse=True,
    )
    report = growth(db)
    assert report["funnel"]["steps"]["first_answer"]["learners"] == 1
    assert report["timing"]["time_to_first_answer_seconds"]["median"] == 600
    assert report["timing"]["time_to_first_answer_seconds"]["count"] == 1


def test_completion_within_24h_includes_exactly_24h_and_excludes_one_second_later(db):
    seed(
        db,
        "exact24h01",
        [
            visit("exact24h01", "2026-12-21T12:00:00Z"),
            *attempt_flow(
                "exact24h01",
                "att_24h001",
                "2026-12-22T11:50:00Z",
                "2026-12-22T11:55:00Z",
                "2026-12-22T12:00:00Z",
            ),
        ],
    )
    seed(
        db,
        "late24h001",
        [
            visit("late24h001", "2026-12-21T12:00:00Z"),
            *attempt_flow(
                "late24h001",
                "att_24h002",
                "2026-12-22T11:50:00Z",
                "2026-12-22T11:55:00Z",
                "2026-12-22T12:00:01Z",
            ),
        ],
    )
    report = growth(db)
    within = report["timing"]["completion_within_24h"]
    assert within["numerator"] == 1
    assert within["denominator"] == 2
    assert within["pending"] == 0
    assert report["funnel"]["steps"]["completion"]["learners"] == 2


def test_midnight_visit_and_grade_use_elapsed_utc_not_calendar_day(db):
    seed(
        db,
        "midnight01",
        [
            visit("midnight01", "2026-12-21T23:30:00Z"),
            *attempt_flow(
                "midnight01",
                "att_mid001",
                "2026-12-22T00:10:00Z",
                "2026-12-22T00:20:00Z",
                "2026-12-22T00:30:00Z",
            ),
        ],
    )
    report = growth(db)
    assert report["funnel"]["steps"]["completion"]["learners"] == 1
    assert report["timing"]["completion_within_24h"]["numerator"] == 1
    assert report["timing"]["time_to_first_answer_seconds"]["median"] == 50 * 60


def test_pending_window_uses_as_of_local_end_of_day_including_dst(db):
    seed(
        db,
        "pending001",
        [
            visit("pending001", "2026-12-28T12:00:00Z"),
            *attempt_flow("pending001", "att_pen001", "2026-12-28T12:05:00Z", "2026-12-28T12:08:00Z", "2026-12-28T12:10:00Z"),
        ],
    )
    pending = growth(db, as_of=date(2026, 12, 28), cohort_to=date(2026, 12, 28))
    assert pending["timing"]["completion_within_24h"]["pending"] == 1
    assert pending["timing"]["completion_within_24h"]["denominator"] == 0
    mature = growth(db, as_of=date(2026, 12, 29), cohort_to=date(2026, 12, 28))
    assert mature["timing"]["completion_within_24h"]["pending"] == 0
    assert mature["timing"]["completion_within_24h"]["numerator"] == 1

    seed(
        db,
        "dstvisit01",
        [
            visit("dstvisit01", "2026-03-08T06:30:00Z", time_zone="America/New_York"),
            {
                "event_id": "dstvisit01_start",
                "kind": "drill_start",
                "occurred_at": "2026-03-08T07:00:00Z",
                "time_zone": "America/New_York",
                "drill_type": "EDGE_NOTATION_DRILL",
                "attempt_id": "att_dst001",
            },
            {
                "event_id": "dstvisit01_answer",
                "kind": "first_answer",
                "occurred_at": "2026-03-08T07:10:00Z",
                "time_zone": "America/New_York",
                "drill_type": "EDGE_NOTATION_DRILL",
                "attempt_id": "att_dst001",
            },
            {
                "event_id": "dstvisit01_grade",
                "kind": "graded_practice",
                "occurred_at": "2026-03-08T07:20:00Z",
                "time_zone": "America/New_York",
                "drill_type": "EDGE_NOTATION_DRILL",
                "outcome": "graded",
                "activity_id": "dstvisit01_act",
                "attempt_id": "att_dst001",
            },
        ],
    )
    dst_pending = growth(db, as_of=date(2026, 3, 8), cohort_from=date(2026, 3, 8), cohort_to=date(2026, 3, 8))
    assert dst_pending["funnel"]["steps"]["visit"]["learners"] == 1
    assert dst_pending["timing"]["completion_within_24h"]["pending"] == 1
    dst_mature = growth(db, as_of=date(2026, 3, 9), cohort_from=date(2026, 3, 8), cohort_to=date(2026, 3, 8))
    assert dst_mature["timing"]["completion_within_24h"]["pending"] == 0
    assert dst_mature["timing"]["completion_within_24h"]["numerator"] == 1


def test_unknown_precision_and_date_only_activity_stay_out_of_precise_24h(db):
    user = User(id=uuid4(), firebase_uid=uuid4().hex, email=f"{uuid4().hex}@example.com")
    db.add(user)
    db.commit()
    key = f"acct_{user.id.hex[:24]}"
    add_event(db, key, visit("dateonly01"), user_id=user.id, source="account")
    add_practice(db, user, "dateonly01_act", "2026-12-21")
    add_event(
        db,
        "fallback01",
        visit("fallback01", is_time_zone_fallback=True),
    )
    add_event(
        db,
        "fallback01",
        {
            "event_id": "fallback01_grade",
            "kind": "graded_practice",
            "occurred_at": "2026-12-21T12:10:00Z",
            "time_zone": "UTC",
            "is_time_zone_fallback": True,
            "drill_type": "FLASH_PAIRS",
            "outcome": "graded",
            "activity_id": "fallback01_act",
        },
    )
    report = growth(db)
    assert report["funnel"]["steps"]["visit"]["learners"] == 2
    assert report["timing"]["completion_within_24h"]["numerator"] == 0
    assert report["timing"]["completion_within_24h"]["denominator"] == 2
    assert report["drill_return"]["d1"]["denominator"] >= 1


def test_pre_visit_grade_is_excluded_from_24h_and_discard_keeps_completion(db):
    seed(
        db,
        "pregrade01",
        [
            *attempt_flow("pregrade01", "att_pg0001", "2026-12-21T10:00:00Z", "2026-12-21T10:05:00Z", "2026-12-21T10:10:00Z"),
            visit("pregrade01", "2026-12-21T12:00:00Z"),
        ],
    )
    seed(
        db,
        "discard001",
        [
            visit("discard001"),
            *attempt_flow(
                "discard001",
                "att_dis001",
                "2026-12-21T12:05:00Z",
                "2026-12-21T12:08:00Z",
                "2026-12-21T12:10:00Z",
                outcome="discarded",
            ),
        ],
    )
    report = growth(db)
    assert report["funnel"]["steps"]["completion"]["learners"] == 1
    assert report["timing"]["completion_within_24h"]["numerator"] == 1
    assert report["weekly"]["weekly_completers"] >= 1


def test_unmatched_diagnostics_survive_ordered_linkage(db):
    add_event(db, "unmatched01", {
        "event_id": "answer-only",
        "kind": "first_answer",
        "occurred_at": "2026-12-21T12:03:00Z",
        "time_zone": "UTC",
        "drill_type": "FLASH_PAIRS",
        "attempt_id": "att_orphan01",
    })
    add_event(db, "unmatched02", {
        "event_id": "start-no-id",
        "kind": "drill_start",
        "occurred_at": "2026-12-21T12:04:00Z",
        "time_zone": "UTC",
        "drill_type": "FLASH_PAIRS",
    })
    seed(
        db,
        "matched001",
        [visit("matched001"), *attempt_flow("matched001", "att_mat001", "2026-12-21T12:05:00Z", "2026-12-21T12:08:00Z", "2026-12-21T12:10:00Z")],
    )
    report = growth(db)
    assert report["funnel"]["unmatched"]["answers"] >= 1
    assert report["funnel"]["unmatched"]["starts"] >= 1
    assert report["funnel"]["steps"]["completion"]["learners"] == 1


def test_cli_prints_ordered_funnel_for_shuffled_local_fixture(tmp_path):
    url = f"sqlite:///{tmp_path / 'order.db'}"
    engine = create_engine(url)
    models = (
        User, SessionModel, NotationSession, PracticeActivity,
        MeasurementEvent, MeasurementGuestBinding, MeasurementOptOut,
    )
    Base.metadata.create_all(engine, tables=[model.__table__ for model in models])
    db = sessionmaker(bind=engine)()
    seed(
        db,
        "cliorder01",
        [visit("cliorder01"), *attempt_flow("cliorder01", "att_cli001", "2026-12-21T12:05:00Z", "2026-12-21T12:08:00Z", "2026-12-21T12:10:00Z")],
        reverse=True,
    )
    seed(
        db,
        "clibad0001",
        [
            visit("clibad0001"),
            *attempt_flow("clibad0001", "att_cli002", "2026-12-21T12:10:00Z", "2026-12-21T12:05:00Z", "2026-12-21T12:12:00Z"),
        ],
        reverse=True,
    )
    db.close()
    result = subprocess.run(
        [
            sys.executable, "-m", "scripts.retention_report",
            "--as-of", "2026-12-28",
            "--cohort-from", "2026-12-21",
            "--cohort-to", "2026-12-28",
        ],
        cwd=BACKEND,
        capture_output=True,
        text=True,
        check=False,
        env={**os.environ, "DATABASE_URL": url, "FIREBASE_PROJECT_ID": "test"},
    )
    assert result.returncode == 0, result.stderr
    payload = json.loads(result.stdout)
    funnel = payload["growth"]["funnel"]
    assert funnel["steps"]["visit"]["learners"] == 2
    assert funnel["steps"]["completion"]["learners"] == 1
    assert payload["growth"]["timing"]["time_to_first_answer_seconds"]["median"] == 480
    assert payload["growth"]["timing"]["completion_within_24h"]["numerator"] == 1
    dumped = json.dumps(payload)
    assert "@example.com" not in dumped
    engine.dispose()
