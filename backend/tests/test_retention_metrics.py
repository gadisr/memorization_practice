"""Cohort reporting, guest measurement ingest, conversion and the published fixture."""

import asyncio
import json
import subprocess
import sys
from datetime import date, datetime, timezone
from pathlib import Path
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from src.api.routes import measurement, users
from src.core.auth import get_current_user, get_optional_user
from src.core.database import Base, get_db
from src.core.rate_limit import reset_rate_limits
from src.models.measurement_event import MeasurementEvent, MeasurementGuestBinding, MeasurementOptOut
from src.models.practice_activity import PracticeActivity
from src.models.session import NotationSession, Session as SessionModel
from src.models.user import User
from src.schemas.measurement import MeasurementEventCreate
from src.services.retention_report import INSUFFICIENT, build_retention_report

FIXTURE = Path(__file__).resolve().parents[2] / "src/tests/fixtures/three-learner-cohort.json"
COHORT = json.loads(FIXTURE.read_text())
EVENTS = "/measurement/events"
BIND = "/measurement/guest-bind"
AS_OF = date.fromisoformat(COHORT["asOf"])
COHORT_FROM = date.fromisoformat(COHORT["cohortFrom"])
COHORT_TO = date.fromisoformat(COHORT["cohortTo"])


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


@pytest.fixture
def app(db):
    reset_rate_limits()
    application = FastAPI()
    application.include_router(users.router)
    application.include_router(measurement.router)
    application.dependency_overrides[get_db] = lambda: db
    return application


@pytest.fixture
def learner(db, app):
    user = add_user(db)
    sign_in(app, user)
    return user


def add_user(db):
    user = User(id=uuid4(), firebase_uid=uuid4().hex, email=f"{uuid4().hex}@example.com")
    db.add(user)
    db.commit()
    return user


def sign_in(app, user):
    app.dependency_overrides[get_current_user] = lambda: user
    app.dependency_overrides[get_optional_user] = lambda: user


def call(app, method, path, **options):
    async def request():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            return await client.request(method, path, **options)

    return asyncio.run(request())


def event(**overrides):
    return {
        "event_id": "evt-1",
        "kind": "graded_practice",
        "learner_key": "guestbrowser01",
        "occurred_at": "2026-12-21T15:00:00Z",
        "time_zone": "UTC",
        "source_category": "guest",
        "activity_id": "drill-1",
        "drill_type": "FLASH_PAIRS",
        "outcome": "graded",
        **overrides,
    }


def post_events(app, *events, headers=None):
    response = call(app, "POST", EVENTS, json={"version": 1, "events": list(events)}, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()["results"]


def report(db, **overrides):
    return build_retention_report(
        db,
        as_of=overrides.get("as_of", AS_OF),
        cohort_from=overrides.get("cohort_from", COHORT_FROM),
        cohort_to=overrides.get("cohort_to", COHORT_TO),
    )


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


def seed_fixture(db, learners=COHORT["learners"]):
    users_by_key = {}
    for learner in learners:
        user = add_user(db)
        users_by_key[learner["key"]] = user
        for index, day in enumerate(learner["dates"]):
            add_practice(db, user, f"{learner['key']}-{index}", day)
    return users_by_key


def metric(payload, name):
    row = payload["metrics"][name]
    return {"numerator": row["numerator"], "denominator": row["denominator"]}


def test_the_published_fixture_matches_the_plan(db):
    seed_fixture(db)
    three = report(db, cohort_to=date(2026, 12, 21))
    assert metric(three, "first_week_return") == COHORT["expected"]["firstWeekReturn"]
    assert metric(three, "d1") == COHORT["expected"]["d1"]
    assert metric(three, "habit") == COHORT["expected"]["habit"]
    assert metric(three, "d7") == COHORT["expected"]["d7"]
    assert three["status"] == "ok"
    wide = report(db)
    assert metric(wide, "first_week_return") == COHORT["expected"]["firstWeekReturn"]
    assert wide["exclusions"]["immature_first_week"] == 1


def test_zero_eligible_learners_return_insufficient_data(db):
    payload = report(db)
    assert payload["status"] == INSUFFICIENT
    assert payload["metrics"]["first_week_return"]["share"] is None
    assert payload["eligible"]["first_week_return"] == 0


def test_corrections_do_not_create_return_or_activation(db, learner):
    add_practice(db, learner, "d0", "2026-12-21")
    add_practice(db, learner, "c3", "2026-12-24", kind="correction", outcome=None)
    payload = report(db)
    assert metric(payload, "first_week_return") == {"numerator": 0, "denominator": 1}
    assert payload["metrics"]["first_week_return"]["denominator"] == 1


def test_day_seven_is_outside_the_first_week_window(db, learner):
    add_practice(db, learner, "d0", "2026-12-21")
    add_practice(db, learner, "d7", "2026-12-28")
    payload = report(db)
    assert metric(payload, "first_week_return") == {"numerator": 0, "denominator": 1}
    assert metric(payload, "d7") == {"numerator": 1, "denominator": 1}


def test_recorded_dates_survive_a_later_timezone(db, learner):
    add_practice(
        db, learner, "ny", "2026-12-21",
        occurred_at=datetime(2026, 12, 22, 3, 30, tzinfo=timezone.utc),
        time_zone="America/New_York",
    )
    add_practice(
        db, learner, "tokyo", "2026-12-25",
        occurred_at=datetime(2026, 12, 24, 16, 0, tzinfo=timezone.utc),
        time_zone="Asia/Tokyo",
    )
    payload = report(db)
    assert metric(payload, "first_week_return") == {"numerator": 1, "denominator": 1}
    row = db.query(PracticeActivity).filter(PracticeActivity.activity_id == "ny").one()
    assert row.local_date == date(2026, 12, 21)
    assert row.time_zone == "America/New_York"


def test_preexisting_sessions_stay_outside_the_new_learner_baseline(db, learner):
    db.add(SessionModel(
        user_id=learner.id, session_date=datetime(2026, 6, 1, 12, tzinfo=timezone.utc),
        drill_type="FLASH_PAIRS", pair_count=8, pairs=[], timings=[2], average_time=2, recall_accuracy=75,
    ))
    add_practice(db, learner, "later", "2026-12-24")
    payload = report(db, cohort_from=date(2026, 12, 24), cohort_to=date(2026, 12, 24), as_of=date(2026, 12, 31))
    assert payload["exclusions"]["first_observed"] >= 1
    assert payload["eligible"]["first_week_return"] == 0
    assert payload["status"] == INSUFFICIENT


def test_future_events_are_excluded(db, learner):
    add_practice(db, learner, "d0", "2026-12-21")
    add_practice(db, learner, "later", "2026-12-29")
    payload = report(db, as_of=date(2026, 12, 28))
    assert metric(payload, "first_week_return") == {"numerator": 0, "denominator": 1}


def test_guest_events_are_accepted_without_an_account(app, db):
    results = post_events(app, event())
    assert results[0]["status"] == "stored"
    stored = db.query(MeasurementEvent).one()
    assert stored.learner_key == "guestbrowser01"
    assert stored.user_id is None
    assert stored.local_date == date(2026, 12, 21)
    payload = report(db)
    assert payload["coverage"]["unlinked_guests"] == 1
    assert payload["eligible"]["first_week_return"] == 0


def test_a_replay_keeps_the_original_and_a_conflict_does_not_overwrite(app, db):
    post_events(app, event())
    original = db.query(MeasurementEvent).one()
    assert post_events(app, event())[0]["status"] == "duplicate"
    conflict = post_events(app, event(drill_type="EDGE_NOTATION_DRILL"))[0]
    assert conflict["status"] == "conflict"
    again = db.query(MeasurementEvent).one()
    assert again.drill_type == original.drill_type == "FLASH_PAIRS"


def test_guest_payloads_drop_personal_fields(app, db):
    post_events(app, event(email="a@b.com", firebase_uid="uid", scramble="R U", notes="secret"))
    row = db.query(MeasurementEvent).one()
    values = " ".join(str(getattr(row, column.name)) for column in MeasurementEvent.__table__.columns)
    assert "a@b.com" not in values
    assert "secret" not in values
    assert "R U" not in values


@pytest.mark.parametrize("invalid", [
    event(learner_key="a@b.com"),
    event(kind="page_view"),
    event(event_id=""),
    event(occurred_at="2026-12-21T15:00:00"),
    event(source_category="device"),
])
def test_invalid_measurement_events_are_refused(app, invalid):
    with pytest.raises(ValidationError):
        MeasurementEventCreate(**invalid)
    assert call(app, "POST", EVENTS, json={"version": 1, "events": [invalid]}).status_code == 422


def test_guest_reporting_is_rate_limited(app):
    reset_rate_limits()
    for index in range(30):
        response = call(app, "POST", EVENTS, json={"version": 1, "events": [event(event_id=f"e{index}")]})
        assert response.status_code == 200, response.text
    blocked = call(app, "POST", EVENTS, json={"version": 1, "events": [event(event_id="overflow")]})
    assert blocked.status_code == 429


def test_confirmed_import_binds_a_guest_without_changing_counts(app, db, learner):
    post_events(app, event())
    add_practice(db, learner, "drill-1", "2026-12-21")
    for day, activity_id in (("2026-12-21", "a0"), ("2026-12-24", "b0")):
        add_practice(db, add_user(db), activity_id, day)
    before = report(db)
    bind = call(app, "POST", BIND, json={"guest_key": "guestbrowser01", "activity_ids": ["drill-1"]})
    assert bind.status_code == 200, bind.text
    after = report(db)
    assert after["metrics"]["first_week_return"] == before["metrics"]["first_week_return"]
    assert after["coverage"]["unlinked_guests"] == 0
    assert db.query(MeasurementEvent).one().user_id == learner.id

    other = add_user(db)
    sign_in(app, other)
    stolen = call(app, "POST", BIND, json={"guest_key": "guestbrowser01", "activity_ids": ["drill-1"]})
    assert stolen.status_code == 409


def test_replayed_import_leaves_the_fixture_counts_unchanged(app, db):
    users_by_key = seed_fixture(db, COHORT["learners"][:3])
    guest = users_by_key["learner-a"]
    post_events(app, event(learner_key="guestconverta1", activity_id="learner-a-0"))
    sign_in(app, guest)
    first = report(db)
    for _ in range(2):
        assert call(app, "POST", BIND, json={"guest_key": "guestconverta1"}).status_code == 200
    second = report(db)
    assert metric(first, "first_week_return") == COHORT["expected"]["firstWeekReturn"]
    assert metric(second, "first_week_return") == COHORT["expected"]["firstWeekReturn"]
    assert metric(second, "d1") == COHORT["expected"]["d1"]
    assert metric(second, "habit") == COHORT["expected"]["habit"]


def test_opt_out_stops_later_guest_events_and_can_delete_them(app, db):
    post_events(app, event())
    opted = call(app, "POST", "/measurement/opt-out", json={"learner_key": "guestbrowser01"})
    assert opted.status_code == 200, opted.text
    refused = call(app, "POST", EVENTS, json={"version": 1, "events": [event(event_id="evt-2", activity_id="drill-2")]})
    assert refused.status_code == 200
    assert refused.json()["results"][0]["status"] == "rejected"
    from src.services.retention_report import cleanup_measurement_events
    cleanup_measurement_events(db, as_of=AS_OF, retain_days=400, learner_key="guestbrowser01")
    assert db.query(MeasurementEvent).count() == 0


def test_signed_in_events_use_the_account_not_the_client_key(app, db, learner):
    sign_in(app, learner)
    results = post_events(app, event(source_category="account", learner_key="shouldnotwin1"))
    assert results[0]["status"] == "stored"
    row = db.query(MeasurementEvent).one()
    assert row.user_id == learner.id
    assert row.learner_key != learner.firebase_uid
    assert row.learner_key != learner.email


def test_there_is_no_public_learner_report(app):
    assert call(app, "GET", "/measurement/report").status_code == 404
    assert call(app, "GET", "/stats/retention").status_code == 404


def test_the_internal_command_prints_the_fixture(tmp_path):
    url = f"sqlite:///{tmp_path / 'metrics.db'}"
    engine = create_engine(url)
    models = (
        User, SessionModel, NotationSession, PracticeActivity,
        MeasurementEvent, MeasurementGuestBinding, MeasurementOptOut,
    )
    Base.metadata.create_all(engine, tables=[model.__table__ for model in models])
    db = sessionmaker(bind=engine)()
    seed_fixture(db)
    db.close()
    backend = Path(__file__).resolve().parents[1]
    result = subprocess.run(
        [
            sys.executable, "-m", "scripts.retention_report",
            "--as-of", COHORT["asOf"],
            "--cohort-from", COHORT["cohortFrom"],
            "--cohort-to", COHORT["cohortTo"],
        ],
        cwd=backend,
        capture_output=True,
        text=True,
        check=False,
        env={**__import__("os").environ, "DATABASE_URL": url, "FIREBASE_PROJECT_ID": "test"},
    )
    assert result.returncode == 0, result.stderr
    payload = json.loads(result.stdout)
    three = subprocess.run(
        [
            sys.executable, "-m", "scripts.retention_report",
            "--as-of", COHORT["asOf"],
            "--cohort-from", COHORT["cohortFrom"],
            "--cohort-to", "2026-12-21",
        ],
        cwd=backend,
        capture_output=True,
        text=True,
        check=False,
        env={**__import__("os").environ, "DATABASE_URL": url, "FIREBASE_PROJECT_ID": "test"},
    )
    assert three.returncode == 0, three.stderr
    payload = json.loads(three.stdout)
    assert payload["metrics"]["first_week_return"]["numerator"] == 2
    assert payload["metrics"]["first_week_return"]["denominator"] == 3
    wide = json.loads(result.stdout)
    assert wide["exclusions"]["immature_first_week"] == 1
    engine.dispose()


def test_cleanup_removes_events_older_than_the_retention_window(app, db):
    post_events(app, event(occurred_at="2025-01-01T00:00:00Z", event_id="old", activity_id="old"))
    post_events(app, event())
    from src.services.retention_report import cleanup_measurement_events
    removed = cleanup_measurement_events(db, as_of=AS_OF, retain_days=400)
    assert removed == 1
    assert db.query(MeasurementEvent).one().event_id == "evt-1"


def test_measurement_schema_keeps_unknown_fields_out():
    created = MeasurementEventCreate(**event(email="hidden@example.com"))
    assert not hasattr(created, "email")
    dumped = created.model_dump()
    assert "email" not in dumped
    assert dumped["kind"] == "graded_practice"
