"""Journey measurement ingest: visit source, attempt correlation, v1 compatibility."""

import asyncio
import os
from datetime import date
from pathlib import Path
from uuid import uuid4

import httpx
import pytest
from alembic import command
from alembic.config import Config
from fastapi import FastAPI
from pydantic import ValidationError
from sqlalchemy import create_engine, inspect, text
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
from src.services.retention_report import build_retention_report

EVENTS = "/measurement/events"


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


def post_events(app, *events):
    response = call(app, "POST", EVENTS, json={"version": 1, "events": list(events)})
    assert response.status_code == 200, response.text
    return response.json()["results"]


def test_v1_visit_and_grade_still_store(app, db):
    visit = {
        "event_id": "visit-1",
        "kind": "visit",
        "learner_key": "guestbrowser01",
        "occurred_at": "2026-12-21T12:00:00Z",
        "time_zone": "UTC",
        "source_category": "guest",
    }
    results = post_events(app, visit, event())
    assert [row["status"] for row in results] == ["stored", "stored"]
    stored = {row.kind: row for row in db.query(MeasurementEvent)}
    assert stored["visit"].entry_source is None
    assert stored["graded_practice"].outcome == "graded"


def test_journey_kinds_store_coarse_source_and_opaque_attempt(app, db):
    rows = post_events(
        app,
        {
            "event_id": "visit-home",
            "kind": "visit",
            "learner_key": "guestbrowser01",
            "occurred_at": "2026-12-21T12:00:00Z",
            "time_zone": "UTC",
            "source_category": "guest",
            "entry_source": "home",
        },
        {
            "event_id": "setup-1",
            "kind": "drill_setup",
            "learner_key": "guestbrowser01",
            "occurred_at": "2026-12-21T12:01:00Z",
            "time_zone": "UTC",
            "source_category": "guest",
            "drill_type": "EDGE_NOTATION_DRILL",
            "entry_source": "lesson",
        },
        {
            "event_id": "start-1",
            "kind": "drill_start",
            "learner_key": "guestbrowser01",
            "occurred_at": "2026-12-21T12:02:00Z",
            "time_zone": "UTC",
            "source_category": "guest",
            "drill_type": "EDGE_NOTATION_DRILL",
            "attempt_id": "attemptopaque01",
            "entry_source": "lesson",
        },
        {
            "event_id": "answer-1",
            "kind": "first_answer",
            "learner_key": "guestbrowser01",
            "occurred_at": "2026-12-21T12:03:00Z",
            "time_zone": "UTC",
            "source_category": "guest",
            "drill_type": "EDGE_NOTATION_DRILL",
            "attempt_id": "attemptopaque01",
        },
        event(attempt_id="attemptopaque01", event_id="grade-1"),
        {
            "event_id": "expose-1",
            "kind": "home_exposure",
            "learner_key": "guestbrowser01",
            "occurred_at": "2026-12-21T12:00:30Z",
            "time_zone": "UTC",
            "source_category": "guest",
            "variant": "control",
        },
    )
    assert all(row["status"] == "stored" for row in rows)
    by_kind = {row.kind: row for row in db.query(MeasurementEvent)}
    assert by_kind["visit"].entry_source == "home"
    assert by_kind["drill_setup"].entry_source == "lesson"
    assert by_kind["drill_start"].attempt_id == "attemptopaque01"
    assert by_kind["first_answer"].attempt_id == "attemptopaque01"
    assert by_kind["graded_practice"].attempt_id == "attemptopaque01"
    assert by_kind["home_exposure"].variant == "control"


def test_out_of_order_first_answer_is_kept(app, db):
    post_events(
        app,
        {
            "event_id": "answer-early",
            "kind": "first_answer",
            "learner_key": "guestbrowser01",
            "occurred_at": "2026-12-21T12:03:00Z",
            "time_zone": "UTC",
            "source_category": "guest",
            "drill_type": "FLASH_PAIRS",
            "attempt_id": "attemptorder01",
        },
        {
            "event_id": "start-late",
            "kind": "drill_start",
            "learner_key": "guestbrowser01",
            "occurred_at": "2026-12-21T12:02:00Z",
            "time_zone": "UTC",
            "source_category": "guest",
            "drill_type": "FLASH_PAIRS",
            "attempt_id": "attemptorder01",
        },
    )
    kinds = {row.kind for row in db.query(MeasurementEvent)}
    assert kinds == {"first_answer", "drill_start"}


def test_journey_payloads_drop_answers_urls_and_ids(app, db):
    post_events(
        app,
        {
            "event_id": "visit-secret",
            "kind": "visit",
            "learner_key": "guestbrowser01",
            "occurred_at": "2026-12-21T12:00:00Z",
            "time_zone": "UTC",
            "source_category": "guest",
            "entry_source": "share",
            "email": "a@b.com",
            "href": "https://blindfoldcubing.com/drill?utm_source=x",
            "answer": "A",
            "notes": "private-note",
            "firebase_uid": "uid",
        },
    )
    row = db.query(MeasurementEvent).one()
    values = " ".join(str(getattr(row, column.name)) for column in MeasurementEvent.__table__.columns)
    assert "a@b.com" not in values
    assert "private-note" not in values
    assert "utm_source" not in values
    assert row.entry_source == "share"


@pytest.mark.parametrize(
    "invalid",
    [
        event(kind="page_view"),
        event(kind="drill_start", drill_type="FLASH_PAIRS", outcome=None, activity_id=None, entry_source="direct"),
        {
            "event_id": "visit-bad",
            "kind": "visit",
            "learner_key": "guestbrowser01",
            "occurred_at": "2026-12-21T12:00:00Z",
            "time_zone": "UTC",
            "source_category": "guest",
            "entry_source": "https://example.com",
        },
    ],
)
def test_unknown_or_fabricated_journey_fields_are_refused(app, invalid):
    with pytest.raises(ValidationError):
        MeasurementEventCreate(**invalid)
    assert call(app, "POST", EVENTS, json={"version": 1, "events": [invalid]}).status_code == 422


def test_duplicate_first_answer_does_not_replace_the_original(app, db):
    first = {
        "event_id": "answer-once",
        "kind": "first_answer",
        "learner_key": "guestbrowser01",
        "occurred_at": "2026-12-21T12:03:00Z",
        "time_zone": "UTC",
        "source_category": "guest",
        "drill_type": "EDGE_TRACING_DRILL",
        "attempt_id": "attemptonce01",
    }
    assert post_events(app, first)[0]["status"] == "stored"
    assert post_events(app, first)[0]["status"] == "duplicate"
    conflict = post_events(app, {**first, "drill_type": "CORNER_TRACING_DRILL"})[0]
    assert conflict["status"] == "conflict"
    assert db.query(MeasurementEvent).one().drill_type == "EDGE_TRACING_DRILL"


def test_new_kinds_do_not_change_retention_grade_counts(app, db):
    user = User(id=uuid4(), firebase_uid=uuid4().hex, email=f"{uuid4().hex}@example.com")
    db.add(user)
    db.commit()
    db.add(
        PracticeActivity(
            user_id=user.id,
            activity_id="drill-1",
            version=1,
            kind="drill",
            outcome="graded",
            occurred_at=__import__("datetime").datetime.fromisoformat("2026-12-21T15:00:00+00:00"),
            time_zone="UTC",
            is_time_zone_fallback=False,
            local_date=date.fromisoformat("2026-12-21"),
            drill_type="FLASH_PAIRS",
        )
    )
    db.commit()
    before = build_retention_report(
        db, as_of=date.fromisoformat("2026-12-28"), cohort_from=date.fromisoformat("2026-12-21"), cohort_to=date.fromisoformat("2026-12-27")
    )
    post_events(
        app,
        {
            "event_id": "start-keep",
            "kind": "drill_start",
            "learner_key": "guestbrowser01",
            "occurred_at": "2026-12-21T12:02:00Z",
            "time_zone": "UTC",
            "source_category": "guest",
            "drill_type": "FLASH_PAIRS",
            "attempt_id": "attemptkeep01",
        },
    )
    after = build_retention_report(
        db, as_of=date.fromisoformat("2026-12-28"), cohort_from=date.fromisoformat("2026-12-21"), cohort_to=date.fromisoformat("2026-12-27")
    )
    assert after["metrics"] == before["metrics"]


def _alembic_config(url: str) -> Config:
    backend_root = Path(__file__).resolve().parents[1]
    config = Config(str(backend_root / "alembic.ini"))
    config.set_main_option("script_location", str(backend_root / "alembic"))
    config.set_main_option("sqlalchemy.url", url)
    return config


def test_journey_columns_upgrade_and_downgrade_on_sqlite(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path / 'journey.db'}"
    monkeypatch.setenv("DATABASE_URL", url)
    engine = create_engine(url)
    with engine.begin() as connection:
        connection.execute(text("CREATE TABLE users (id CHAR(36) PRIMARY KEY, firebase_uid TEXT NOT NULL, email TEXT NOT NULL)"))
        connection.execute(
            text(
                "CREATE TABLE course_progress (user_id CHAR(36) PRIMARY KEY, course_version INTEGER, started BOOLEAN,"
                " completed_lessons TEXT, last_visited_lesson INTEGER, last_visited_at TIMESTAMP)"
            )
        )
        connection.execute(
            text(
                "CREATE TABLE leads (id CHAR(36) PRIMARY KEY, email TEXT NOT NULL, consent_at TIMESTAMP,"
                " consent_version TEXT, unsubscribe_token TEXT)"
            )
        )
        connection.execute(
            text(
                "CREATE TABLE sessions (id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL, session_date TIMESTAMP,"
                " drill_type TEXT, pair_count INTEGER, pairs TEXT, timings TEXT, average_time NUMERIC,"
                " recall_accuracy NUMERIC, notes TEXT)"
            )
        )
        connection.execute(
            text(
                "CREATE TABLE notation_sessions (id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL,"
                " session_date TIMESTAMP, drill_type TEXT, attempts TEXT, total_pieces INTEGER,"
                " correct_count INTEGER, accuracy NUMERIC, average_time NUMERIC, notes TEXT)"
            )
        )
    config = _alembic_config(url)
    command.stamp(config, "007")
    command.upgrade(config, "017")
    columns_before = {column["name"] for column in inspect(engine).get_columns("measurement_events")}
    assert "entry_source" not in columns_before
    command.upgrade(config, "018")
    columns_after = {column["name"] for column in inspect(engine).get_columns("measurement_events")}
    assert {"entry_source", "attempt_id", "variant"} <= columns_after
    command.downgrade(config, "017")
    columns_down = {column["name"] for column in inspect(engine).get_columns("measurement_events")}
    assert "entry_source" not in columns_down
    command.upgrade(config, "018")
    engine.dispose()
    assert os.environ["DATABASE_URL"] == url
