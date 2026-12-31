"""Physical solve attempts: optional timing/comment, omission versus clear, privacy and migration."""

import asyncio
import math
import os
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

import httpx
import pytest
from alembic import command
from alembic.config import Config
from fastapi import FastAPI
from pydantic import ValidationError
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from src.api.routes import measurement, users
from src.core.auth import get_current_user, get_optional_user
from src.core.database import Base, get_db
from src.models.measurement_event import MeasurementEvent, MeasurementGuestBinding, MeasurementOptOut
from src.models.practice_activity import PracticeActivity
from src.models.skill_evidence import SkillEvidence
from src.models.solve_attempt import SolveAttempt
from src.models.user import User
from src.schemas.measurement import MeasurementEventCreate
from src.schemas.solve_attempt import SolveAttemptCreate

ATTEMPTS = "/users/me/solve-attempts"
EVENTS = "/measurement/events"
BACKEND_ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture
def db():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(
        engine,
        tables=[
            User.__table__,
            PracticeActivity.__table__,
            SolveAttempt.__table__,
            SkillEvidence.__table__,
            MeasurementEvent.__table__,
            MeasurementGuestBinding.__table__,
            MeasurementOptOut.__table__,
        ],
    )
    session = sessionmaker(bind=engine)()
    yield session
    session.close()
    engine.dispose()


@pytest.fixture
def app(db):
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
    """Request the real route in process."""

    async def request():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            return await client.request(method, path, **options)

    return asyncio.run(request())


def attempt(**overrides):
    return {
        "id": "attempt-1",
        "mode": "independent",
        "outcome": "unsuccessful",
        "symptom": "lost-memo",
        "occurred_at": "2026-06-10T03:30:00Z",
        "time_zone": "America/New_York",
        "version": 1,
        **overrides,
    }


def put_attempts(app, *attempts):
    response = call(app, "PUT", ATTEMPTS, json={"version": 1, "attempts": list(attempts)})
    assert response.status_code == 200, response.text
    return response.json()["results"]


def stored_attempts(app):
    response = call(app, "GET", ATTEMPTS)
    assert response.status_code == 200, response.text
    return response.json()


def test_optional_times_and_comment_round_trip(app, learner):
    result, = put_attempts(app, attempt(
        memo_seconds=0,
        execution_seconds=12.5,
        comment="Held the story",
        outcome="solved",
        symptom=None,
    ))
    assert result["status"] == "stored"
    saved, = stored_attempts(app)["attempts"]
    assert saved["memo_seconds"] == 0
    assert saved["execution_seconds"] == 12.5
    assert saved["comment"] == "Held the story"
    assert saved["local_date"] == "2026-06-09"


def test_old_payload_without_new_fields_stays_readable(app, learner):
    put_attempts(app, attempt())
    saved, = stored_attempts(app)["attempts"]
    assert saved["id"] == "attempt-1"
    assert saved.get("memo_seconds") is None
    assert saved.get("execution_seconds") is None
    assert saved.get("comment") in (None, "")


def test_omitted_fields_do_not_erase_metadata_on_unrelated_edit(app, learner):
    put_attempts(app, attempt(memo_seconds=40, execution_seconds=80, comment="keep me"))
    updated, = put_attempts(app, attempt(
        version=2,
        base_version=1,
        outcome="almost-solved",
        symptom="unsure",
    ))
    assert updated["status"] == "stored"
    saved, = stored_attempts(app)["attempts"]
    assert saved["outcome"] == "almost-solved"
    assert saved["memo_seconds"] == 40
    assert saved["execution_seconds"] == 80
    assert saved["comment"] == "keep me"
    assert saved["local_date"] == "2026-06-09"
    assert saved["occurred_at"].startswith("2026-06-10")


def test_explicit_clear_removes_optional_metadata(app, learner):
    put_attempts(app, attempt(memo_seconds=40, execution_seconds=80, comment="clear me"))
    cleared, = put_attempts(app, attempt(
        version=2,
        base_version=1,
        memo_seconds=None,
        execution_seconds=None,
        comment=None,
    ))
    assert cleared["status"] == "stored"
    saved, = stored_attempts(app)["attempts"]
    assert saved["memo_seconds"] is None
    assert saved["execution_seconds"] is None
    assert saved["comment"] in (None, "")


@pytest.mark.parametrize("invalid", [
    attempt(memo_seconds=-1),
    attempt(execution_seconds=86401),
    attempt(memo_seconds=math.inf),
    attempt(comment="x" * 501),
    attempt(comment="<script>" + ("a" * 500)),
])
def test_invalid_timing_and_comment_are_refused(app, learner, invalid):
    with pytest.raises(ValidationError):
        SolveAttemptCreate(**invalid)
    serializable = {
        key: (None if isinstance(value, float) and not math.isfinite(value) else value)
        for key, value in invalid.items()
    }
    if invalid.get("memo_seconds") is math.inf:
        serializable["memo_seconds"] = "Infinity"
    body = {"version": 1, "attempts": [serializable if invalid.get("memo_seconds") is math.inf else invalid]}
    assert call(app, "PUT", ATTEMPTS, json=body).status_code == 422
    assert stored_attempts(app)["attempts"] == []


def test_comment_and_times_stay_out_of_measurement(app, learner):
    put_attempts(app, attempt(comment="private", memo_seconds=9, execution_seconds=11))
    payload = {
        "event_id": "journal-private",
        "kind": "journal",
        "learner_key": "guestbrowser01",
        "occurred_at": "2026-06-10T15:00:00Z",
        "time_zone": "UTC",
        "source_category": "guest",
        "activity_id": "attempt-1",
        "comment": "private",
        "memo_seconds": 9,
        "execution_seconds": 11,
    }
    event = MeasurementEventCreate(**payload)
    dumped = event.model_dump()
    assert "comment" not in dumped
    assert "memo_seconds" not in dumped
    response = call(app, "POST", EVENTS, json={"version": 1, "events": [payload]})
    assert response.status_code == 200, response.text
    stored = response.json()["results"][0]
    assert stored["status"] == "stored"
    assert "comment" not in stored.get("event", stored)


def test_guided_success_does_not_create_a_first_solve(app, learner):
    put_attempts(app, attempt(id="guided-1", mode="guided", outcome="solved", symptom=None))
    assert call(app, "GET", "/users/me/practice-activities", params={"kind": "solve"}).json() == []


def test_accounts_cannot_read_another_learners_comment(app, db, learner):
    put_attempts(app, attempt(comment="owner only", memo_seconds=5))
    other = add_user(db)
    sign_in(app, other)
    assert stored_attempts(app)["attempts"] == []
    sign_in(app, learner)
    assert stored_attempts(app)["attempts"][0]["comment"] == "owner only"


def _alembic_config(url: str) -> Config:
    config = Config(str(BACKEND_ROOT / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))
    config.set_main_option("sqlalchemy.url", url)
    return config


PRIOR_SQLITE_SCHEMA = (
    "CREATE TABLE users (id CHAR(36) PRIMARY KEY, firebase_uid TEXT NOT NULL, email TEXT NOT NULL)",
    "CREATE TABLE course_progress (user_id CHAR(36) PRIMARY KEY, course_version INTEGER, started BOOLEAN,"
    " completed_lessons TEXT, last_visited_lesson INTEGER, last_visited_at TIMESTAMP)",
    "CREATE TABLE leads (id CHAR(36) PRIMARY KEY, email TEXT NOT NULL, consent_at TIMESTAMP,"
    " consent_version TEXT, unsubscribe_token TEXT)",
    "CREATE TABLE sessions (id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL, session_date TIMESTAMP,"
    " drill_type TEXT, pair_count INTEGER, pairs TEXT, timings TEXT, average_time NUMERIC,"
    " recall_accuracy NUMERIC, notes TEXT)",
    "CREATE TABLE notation_sessions (id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL,"
    " session_date TIMESTAMP, drill_type TEXT, attempts TEXT, total_pieces INTEGER,"
    " correct_count INTEGER, accuracy NUMERIC, average_time NUMERIC, notes TEXT)",
)


def test_upgrade_from_015_adds_nullable_attempt_fields(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path / 'physical.db'}"
    monkeypatch.setenv("DATABASE_URL", url)
    engine = create_engine(url)
    with engine.begin() as connection:
        for statement in PRIOR_SQLITE_SCHEMA:
            connection.execute(text(statement))
    config = _alembic_config(url)
    command.stamp(config, "007")
    command.upgrade(config, "015")
    user_id = str(uuid4())
    with engine.begin() as connection:
        connection.execute(text(
            "INSERT INTO users (id, firebase_uid, email) VALUES (:id, :uid, :email)"
        ), {"id": user_id, "uid": user_id, "email": f"{user_id}@example.com"})
        connection.execute(text(
            "INSERT INTO solve_attempts (id, user_id, attempt_id, version, mode, outcome, symptom,"
            " recovery_status, deleted, occurred_at, time_zone, is_time_zone_fallback, local_date)"
            " VALUES (:id, :user_id, 'legacy-1', 1, 'independent', 'unsuccessful', 'lost-memo',"
            " 'open', 0, '2026-06-10 03:30:00', 'America/New_York', 0, '2026-06-09')"
        ), {"id": str(uuid4()), "user_id": user_id})
    command.upgrade(config, "head")
    columns = {column["name"] for column in inspect(engine).get_columns("solve_attempts")}
    assert {"memo_seconds", "execution_seconds", "comment"} <= columns
    with engine.connect() as connection:
        row = connection.execute(text(
            "SELECT attempt_id, memo_seconds, execution_seconds, comment, local_date FROM solve_attempts"
        )).one()
        assert row.attempt_id == "legacy-1"
        assert row.memo_seconds is None
        assert row.execution_seconds is None
        assert row.comment is None
        assert str(row.local_date).startswith("2026-06-09")
    command.downgrade(config, "015")
    columns_after = {column["name"] for column in inspect(engine).get_columns("solve_attempts")}
    assert "memo_seconds" not in columns_after
    command.upgrade(config, "head")
    columns_again = {column["name"] for column in inspect(engine).get_columns("solve_attempts")}
    assert {"memo_seconds", "execution_seconds", "comment"} <= columns_again
    engine.dispose()


@pytest.mark.skipif(not os.environ.get("TEST_DATABASE_URL"), reason="TEST_DATABASE_URL not set")
def test_postgres_round_trip_keeps_attempt_fields(monkeypatch):
    url = os.environ["TEST_DATABASE_URL"]
    monkeypatch.setenv("DATABASE_URL", url)
    engine = create_engine(url)
    config = _alembic_config(url)
    command.upgrade(config, "head")
    columns = {column["name"] for column in inspect(engine).get_columns("solve_attempts")}
    assert {"memo_seconds", "execution_seconds", "comment"} <= columns
    command.downgrade(config, "015")
    command.upgrade(config, "head")
    engine.dispose()
