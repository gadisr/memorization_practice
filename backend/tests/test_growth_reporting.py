"""Ordered funnel, weekly two-day completers and drill-return reporting."""

import asyncio
import json
import os
import subprocess
import sys
from datetime import date, datetime, timezone
from pathlib import Path
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import create_engine
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from src.api.routes import measurement
from src.core.database import Base
from src.models.measurement_event import MeasurementEvent, MeasurementGuestBinding, MeasurementOptOut
from src.models.practice_activity import PracticeActivity
from src.models.session import NotationSession, Session as SessionModel
from src.models.user import User
from src.services.local_dates import resolve_time_zone, to_local_date
from src.services.retention_report import INSUFFICIENT, build_retention_report

FIXTURE = Path(__file__).resolve().parents[2] / "src/tests/fixtures/growth-reporting.json"
THREE = Path(__file__).resolve().parents[2] / "src/tests/fixtures/three-learner-cohort.json"
GROWTH = json.loads(FIXTURE.read_text())
COHORT = json.loads(THREE.read_text())
AS_OF = date.fromisoformat(GROWTH["asOf"])
COHORT_FROM = date.fromisoformat(GROWTH["cohortFrom"])
COHORT_TO = date.fromisoformat(GROWTH["cohortTo"])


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


def add_user(db, **overrides):
    user = User(id=uuid4(), firebase_uid=uuid4().hex, email=f"{uuid4().hex}@example.com", **overrides)
    db.add(user)
    db.commit()
    return user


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
        is_time_zone_fallback=False,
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


def seed_growth(db, fixture=GROWTH):
    users = {}
    for learner in fixture["learners"]:
        user = None
        key = learner["key"]
        source = learner["source"]
        if source == "account":
            user = add_user(db, first_utm_source=learner.get("acquisition"))
            users[key] = user
            key = f"acct_{user.id.hex[:24]}"
        for event in learner["events"]:
            add_event(db, key, event, user_id=user.id if user else None, source=source)
            if source == "account" and event["kind"] == "graded_practice":
                add_practice(
                    db, user, event["activity_id"],
                    to_local_date(
                        datetime.fromisoformat(event["occurred_at"].replace("Z", "+00:00")),
                        resolve_time_zone(event.get("time_zone", "UTC")),
                    ).isoformat(),
                    drill_type=event["drill_type"],
                    outcome=event.get("outcome", "graded"),
                    occurred_at=datetime.fromisoformat(event["occurred_at"].replace("Z", "+00:00")),
                    time_zone=event.get("time_zone", "UTC"),
                )
    return users


def seed_three(db, learners=COHORT["learners"]):
    users_by_key = {}
    for learner in learners:
        user = add_user(db)
        users_by_key[learner["key"]] = user
        for index, day in enumerate(learner["dates"]):
            add_practice(db, user, f"{learner['key']}-{index}", day)
    return users_by_key


def report(db, **overrides):
    return build_retention_report(
        db,
        as_of=overrides.get("as_of", AS_OF),
        cohort_from=overrides.get("cohort_from", COHORT_FROM),
        cohort_to=overrides.get("cohort_to", COHORT_TO),
    )


def growth_of(payload):
    assert "growth" in payload
    assert payload["growth"]["version"] == 1
    return payload["growth"]


def test_existing_three_learner_metrics_stay_intact(db):
    seed_three(db)
    three = report(
        db,
        as_of=date.fromisoformat(COHORT["asOf"]),
        cohort_from=date.fromisoformat(COHORT["cohortFrom"]),
        cohort_to=date(2026, 12, 21),
    )
    assert three["metrics"]["first_week_return"]["numerator"] == COHORT["expected"]["firstWeekReturn"]["numerator"]
    assert three["metrics"]["first_week_return"]["denominator"] == COHORT["expected"]["firstWeekReturn"]["denominator"]
    assert three["metrics"]["d1"]["numerator"] == COHORT["expected"]["d1"]["numerator"]
    assert three["metrics"]["habit"]["numerator"] == COHORT["expected"]["habit"]["numerator"]
    assert three["metrics"]["d7"]["numerator"] == COHORT["expected"]["d7"]["numerator"]
    growth = growth_of(three)
    assert growth["drill_return"]["d1"]["numerator"] == 1
    assert growth["drill_return"]["d1"]["denominator"] == 3
    dumped = json.dumps(three)
    assert "@example.com" not in dumped
    assert "firebase" not in dumped


def test_growth_fixture_matches_hand_calculated_funnel_and_return(db):
    seed_growth(db)
    payload = report(db)
    growth = growth_of(payload)
    expected = GROWTH["expected"]
    funnel = growth["funnel"]
    assert funnel["steps"]["visit"]["learners"] == expected["funnel"]["visit"]
    assert funnel["steps"]["selection"]["learners"] == expected["funnel"]["selection"]
    assert funnel["steps"]["selection"]["optional"] is True
    assert funnel["steps"]["start"]["learners"] == expected["funnel"]["start"]
    assert funnel["steps"]["first_answer"]["learners"] == expected["funnel"]["firstAnswer"]
    assert funnel["steps"]["completion"]["learners"] == expected["funnel"]["completion"]
    assert funnel["direct_start"]["learners"] == expected["funnel"]["directStart"]
    assert funnel["losses"]["visit_without_start"] == expected["funnel"]["visitWithoutStart"]
    assert funnel["losses"]["start_without_answer"] == expected["funnel"]["startWithoutAnswer"]
    assert funnel["losses"]["answer_without_completion"] == expected["funnel"]["answerWithoutCompletion"]
    assert funnel["attempts"] == expected["funnel"]["attempts"]
    assert funnel["cancellations"] == expected["funnel"]["cancellations"]
    assert funnel["incomplete_attempts"] == expected["funnel"]["incompleteAttempts"]
    assert growth["timing"]["time_to_first_answer_seconds"]["median"] == expected["timing"]["firstAnswerMedianSeconds"]
    assert growth["timing"]["time_to_first_answer_seconds"]["count"] == expected["timing"]["firstAnswerCount"]
    within = growth["timing"]["completion_within_24h"]
    assert within["numerator"] == expected["timing"]["completionWithin24h"]["numerator"]
    assert within["denominator"] == expected["timing"]["completionWithin24h"]["denominator"]
    assert within["pending"] == expected["timing"]["pending24h"]
    weekly = growth["weekly"]
    assert weekly["two_day_learners"] == expected["weekly"]["twoDayLearners"]
    assert weekly["weekly_completers"] == expected["weekly"]["weeklyCompleters"]
    assert weekly["share"] == expected["weekly"]["share"]
    drill = growth["drill_return"]
    assert drill["repeat_later_day"]["numerator"] == expected["drillReturn"]["repeatLaterDay"]["numerator"]
    assert drill["repeat_later_day"]["denominator"] == expected["drillReturn"]["repeatLaterDay"]["denominator"]
    assert drill["repeat_later_day"]["pending"] == expected["drillReturn"]["repeatLaterDay"]["pending"]
    assert drill["d1"]["numerator"] == expected["drillReturn"]["d1"]["numerator"]
    assert drill["d1"]["denominator"] == expected["drillReturn"]["d1"]["denominator"]
    assert drill["d7"]["share"] == 0.0
    assert growth["site_return"]["d1"]["numerator"] == expected["siteReturnD1"]["numerator"]
    assert growth["site_return"]["d1"]["denominator"] == expected["siteReturnD1"]["denominator"]
    assert growth["splits"]["source"]["guest"]["visit"] == expected["splits"]["guestVisit"]
    assert growth["splits"]["source"]["account"]["visit"] == expected["splits"]["accountVisit"]
    assert growth["splits"]["entry"]["home"]["visit"] == expected["splits"]["entryHome"]
    assert growth["splits"]["entry"]["lesson"]["visit"] == expected["splits"]["entryLesson"]
    assert growth["splits"]["entry"]["catalog"]["visit"] == expected["splits"]["entryCatalog"]
    assert growth["splits"]["entry"]["guide"]["visit"] == expected["splits"]["entryGuide"]
    assert growth["splits"]["acquisition"]["reddit"]["visit"] == expected["splits"]["acquisitionReddit"]
    assert growth["splits"]["home_variant"]["control"]["exposure"] == expected["splits"]["homeVariantControl"]
    assert growth["splits"]["drill_family"]["notation"]["completion"] == expected["splits"]["familyNotation"]
    assert growth["splits"]["drill_family"]["memorization"]["completion"] == expected["splits"]["familyMemorization"]
    assert growth["splits"]["drill_family"]["tracing"]["completion"] == expected["splits"]["familyTracing"]
    assert payload["metrics"]["first_week_return"]["share"] is None or payload["status"] in {"ok", INSUFFICIENT}
    dumped = json.dumps(payload)
    for secret in ("@", "firebase", "utm_campaign", "https://", "visitonly01", "repeatacct1"):
        assert secret not in dumped


def test_power_user_counts_once_while_three_learners_count_separately(db):
    power = add_user(db)
    for index in range(58):
        add_practice(db, power, f"power-{index}", "2026-12-21")
    others = [add_user(db) for _ in range(3)]
    for index, user in enumerate(others):
        add_practice(db, user, f"one-{index}", "2026-12-21")
    payload = report(db, cohort_to=date(2026, 12, 21))
    growth = growth_of(payload)
    assert growth["weekly"]["weekly_completers"] == 4
    assert growth["weekly"]["two_day_learners"] == 0
    assert growth["drill_return"]["repeat_later_day"]["numerator"] == 0
    assert payload["coverage"]["accounts"] == 4


def test_duplicate_uploads_and_corrections_do_not_inflate_return(db):
    user = add_user(db)
    add_practice(db, user, "same-drill", "2026-12-21")
    add_practice(db, user, "same-drill-copy", "2026-12-21")
    add_event(db, f"acct_{user.id.hex[:24]}", {
        "event_id": "dup-grade",
        "kind": "graded_practice",
        "occurred_at": "2026-12-21T15:00:00Z",
        "time_zone": "UTC",
        "drill_type": "FLASH_PAIRS",
        "outcome": "graded",
        "activity_id": "same-drill",
        "attempt_id": "att_dup0001",
    }, user_id=user.id, source="account")
    add_practice(db, user, "corr-1", "2026-12-24", kind="correction", outcome=None)
    add_event(db, f"acct_{user.id.hex[:24]}", {
        "event_id": "corr-evt",
        "kind": "correction",
        "occurred_at": "2026-12-24T15:00:00Z",
        "time_zone": "UTC",
        "drill_type": "FLASH_PAIRS",
    }, user_id=user.id, source="account")
    payload = report(db)
    growth = growth_of(payload)
    assert growth["weekly"]["weekly_completers"] == 1
    assert growth["weekly"]["two_day_learners"] == 0
    assert growth["drill_return"]["repeat_later_day"]["numerator"] == 0
    assert payload["metrics"]["first_week_return"]["numerator"] == 0


def test_unbound_guest_history_is_not_merged_into_an_account(db):
    user = add_user(db)
    add_practice(db, user, "acct-1", "2026-12-21")
    add_event(db, "guestunbound1", {
        "event_id": "g-visit",
        "kind": "visit",
        "occurred_at": "2026-12-21T12:00:00Z",
        "time_zone": "UTC",
        "entry_source": "home",
    })
    add_event(db, "guestunbound1", {
        "event_id": "g-grade",
        "kind": "graded_practice",
        "occurred_at": "2026-12-24T12:00:00Z",
        "time_zone": "UTC",
        "drill_type": "FLASH_PAIRS",
        "outcome": "graded",
        "activity_id": "guest-act-1",
        "attempt_id": "att_guest001",
    })
    payload = report(db)
    growth = growth_of(payload)
    assert payload["coverage"]["unlinked_guests"] == 1
    assert growth["weekly"]["weekly_completers"] == 2
    db.add(MeasurementGuestBinding(guest_key="guestunbound1", user_id=user.id))
    db.query(MeasurementEvent).filter(MeasurementEvent.learner_key == "guestunbound1").update({"user_id": user.id})
    db.commit()
    bound = report(db)
    assert bound["coverage"]["unlinked_guests"] == 0
    assert growth_of(bound)["weekly"]["two_day_learners"] == 1


def test_gaps_midnight_and_changing_zones_use_recorded_local_dates(db):
    gap = add_user(db)
    add_practice(db, gap, "gap-0", "2026-12-21")
    add_practice(db, gap, "gap-3", "2026-12-24")
    midnight = add_user(db)
    add_practice(
        db, midnight, "ny-1", "2026-12-21",
        occurred_at=datetime(2026, 12, 22, 4, 30, tzinfo=timezone.utc),
        time_zone="America/New_York",
    )
    add_practice(
        db, midnight, "tokyo-1", "2026-12-25",
        occurred_at=datetime(2026, 12, 24, 16, 0, tzinfo=timezone.utc),
        time_zone="Asia/Tokyo",
    )
    dst = add_user(db)
    add_practice(
        db, dst, "dst-1", "2026-03-08",
        occurred_at=datetime(2026, 3, 8, 7, 30, tzinfo=timezone.utc),
        time_zone="America/New_York",
    )
    payload = report(db, as_of=date(2026, 12, 28), cohort_from=date(2026, 3, 1), cohort_to=date(2026, 12, 28))
    growth = growth_of(payload)
    assert growth["drill_return"]["repeat_later_day"]["numerator"] == 2
    assert growth["drill_return"]["d1"]["numerator"] == 0
    ny = db.query(PracticeActivity).filter(PracticeActivity.activity_id == "ny-1").one()
    tokyo = db.query(PracticeActivity).filter(PracticeActivity.activity_id == "tokyo-1").one()
    dst_row = db.query(PracticeActivity).filter(PracticeActivity.activity_id == "dst-1").one()
    assert ny.local_date == date(2026, 12, 21)
    assert tokyo.local_date == date(2026, 12, 25)
    assert dst_row.local_date == date(2026, 3, 8)


def test_discarded_grades_keep_the_completion_date(db):
    user = add_user(db)
    add_practice(db, user, "kept", "2026-12-21", outcome="discarded")
    add_practice(db, user, "later", "2026-12-23")
    payload = report(db)
    growth = growth_of(payload)
    assert growth["weekly"]["two_day_learners"] == 1
    assert growth["drill_return"]["repeat_later_day"]["numerator"] == 1
    assert payload["metrics"]["first_week_return"]["numerator"] == 1


def test_lesson_days_and_site_visits_are_not_drill_return(db):
    user = add_user(db)
    add_practice(db, user, "drill-1", "2026-12-21")
    add_practice(db, user, "lesson-1", "2026-12-22", kind="lesson", outcome=None, drill_type=None, lesson=1)
    add_event(db, f"acct_{user.id.hex[:24]}", {
        "event_id": "visit-d1",
        "kind": "visit",
        "occurred_at": "2026-12-22T12:00:00Z",
        "time_zone": "UTC",
        "entry_source": "home",
    }, user_id=user.id, source="account")
    add_event(db, f"acct_{user.id.hex[:24]}", {
        "event_id": "visit-d0",
        "kind": "visit",
        "occurred_at": "2026-12-21T12:00:00Z",
        "time_zone": "UTC",
        "entry_source": "lesson",
    }, user_id=user.id, source="account")
    payload = report(db)
    growth = growth_of(payload)
    assert growth["drill_return"]["d1"]["numerator"] == 0
    assert growth["site_return"]["d1"]["numerator"] == 1
    assert growth["learning_days"]["d1"]["numerator"] == 1


def test_unmatched_and_opted_out_observations_stay_separate(db):
    add_event(db, "unmatched01", {
        "event_id": "answer-only",
        "kind": "first_answer",
        "occurred_at": "2026-12-21T12:03:00Z",
        "time_zone": "UTC",
        "drill_type": "FLASH_PAIRS",
        "attempt_id": "att_orphan01",
    })
    add_event(db, "optedguest1", {
        "event_id": "opt-visit",
        "kind": "visit",
        "occurred_at": "2026-12-21T12:00:00Z",
        "time_zone": "UTC",
        "entry_source": "unknown",
    })
    db.add(MeasurementOptOut(learner_key="optedguest1"))
    db.commit()
    add_event(db, "nosource01", {
        "event_id": "visit-missing",
        "kind": "visit",
        "occurred_at": "2026-12-21T12:00:00Z",
        "time_zone": "UTC",
    })
    payload = report(db)
    growth = growth_of(payload)
    assert growth["funnel"]["unmatched"]["answers"] >= 1
    assert growth["funnel"]["steps"]["visit"]["learners"] == 1
    assert growth["coverage"]["opted_out"] >= 1
    assert growth["coverage"]["missing_source"] >= 1
    assert growth["coverage"]["excluded_internal"]["observed"] is False
    assert growth["coverage"]["missing_instrumentation"]["completions_without_attempt"] >= 0
    empty = report(db, cohort_from=date(2026, 1, 1), cohort_to=date(2026, 1, 2))
    assert growth_of(empty)["weekly"]["share"] is None or empty["growth"]["funnel"]["steps"]["visit"]["learners"] == 0
    assert growth_of(empty)["drill_return"]["d1"]["share"] is None


def test_empty_rates_are_null_and_there_is_no_public_report(db):
    payload = report(db)
    growth = growth_of(payload)
    assert growth["funnel"]["steps"]["visit"]["learners"] == 0
    assert growth["timing"]["completion_within_24h"]["share"] is None
    assert growth["weekly"]["share"] is None
    assert growth["drill_return"]["d1"]["share"] is None
    app = FastAPI()
    app.include_router(measurement.router)

    async def get(path):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            return await client.get(path)

    assert asyncio.run(get("/measurement/report")).status_code == 404
    assert asyncio.run(get("/measurement/growth")).status_code == 404


def test_cli_prints_growth_section_for_the_hand_fixture(tmp_path):
    url = f"sqlite:///{tmp_path / 'growth.db'}"
    engine = create_engine(url)
    models = (
        User, SessionModel, NotationSession, PracticeActivity,
        MeasurementEvent, MeasurementGuestBinding, MeasurementOptOut,
    )
    Base.metadata.create_all(engine, tables=[model.__table__ for model in models])
    db = sessionmaker(bind=engine)()
    seed_growth(db)
    db.close()
    backend = Path(__file__).resolve().parents[1]
    result = subprocess.run(
        [
            sys.executable, "-m", "scripts.retention_report",
            "--as-of", GROWTH["asOf"],
            "--cohort-from", GROWTH["cohortFrom"],
            "--cohort-to", GROWTH["cohortTo"],
        ],
        cwd=backend,
        capture_output=True,
        text=True,
        check=False,
        env={**os.environ, "DATABASE_URL": url, "FIREBASE_PROJECT_ID": "test"},
    )
    assert result.returncode == 0, result.stderr
    payload = json.loads(result.stdout)
    growth = payload["growth"]
    assert growth["version"] == 1
    assert growth["funnel"]["steps"]["visit"]["learners"] == GROWTH["expected"]["funnel"]["visit"]
    assert growth["weekly"]["two_day_learners"] == GROWTH["expected"]["weekly"]["twoDayLearners"]
    assert "metrics" in payload
    engine.dispose()
