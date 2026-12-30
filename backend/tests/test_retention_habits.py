"""Weekly targets, learning-day history and a private challenge through the real routes."""

import asyncio
import os
from datetime import date
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import create_engine
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from src.api.routes import users
from src.core.auth import get_current_user
from src.core.database import Base, get_db
from src.models.personal_challenge import PersonalChallenge
from src.models.user import User
from src.models.weekly_practice import WeeklyPractice
from src.services.weekly_practice import (
    consecutive_weeks,
    learning_dates,
    monday_of,
    summarize_week,
    week_dates,
)

WEEKLY = "/users/me/weekly-practice"
CHALLENGE = "/users/me/challenge"


@compiles(JSONB, "sqlite")
def _jsonb_as_json(_type, _compiler, **_kwargs):
    return "JSON"


@pytest.fixture
def db():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(
        engine,
        tables=[User.__table__, WeeklyPractice.__table__, PersonalChallenge.__table__],
    )
    session = sessionmaker(bind=engine)()
    yield session
    session.close()
    engine.dispose()


@pytest.fixture
def app(db):
    application = FastAPI()
    application.include_router(users.router)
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


def call(app, method, path, **options):
    async def request():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            return await client.request(method, path, **options)

    return asyncio.run(request())


def test_week_helpers_cover_partial_dst_and_year_boundary():
    assert monday_of(date(2026, 6, 12)) == date(2026, 6, 8)
    assert week_dates(date(2026, 3, 2))[-1] == date(2026, 3, 8)
    assert week_dates(date(2026, 12, 28))[-1] == date(2027, 1, 3)
    partial = summarize_week(
        today=date(2026, 6, 13),
        learning_dates=[date(2026, 6, 12), date(2026, 6, 13)],
        target=4,
        first_learning_date=date(2026, 6, 12),
    )
    assert partial["days_this_week"] == 2
    assert partial["first_week_partial"] is True
    assert partial["first_week_failed"] is False


def test_learning_days_count_lessons_and_physical_once():
    dates = learning_dates(
        activities=[
            {"kind": "drill", "outcome": "saved", "local_date": date(2026, 6, 10)},
            {"kind": "drill", "outcome": "saved", "local_date": date(2026, 6, 10)},
            {"kind": "drill", "outcome": "discarded", "local_date": date(2026, 6, 11)},
            {"kind": "correction", "local_date": date(2026, 6, 11)},
            {"kind": "lesson", "lesson": 2, "local_date": date(2026, 6, 11)},
            {"kind": "lesson", "lesson": 2, "local_date": date(2026, 6, 12)},
            {"kind": "lesson", "lesson": 3, "local_date": date(2026, 6, 12)},
        ],
        attempts=[{"mode": "independent", "deleted": False, "local_date": date(2026, 6, 13)}],
        skill_evidence=[
            {"kind": "execution-edges", "confirmed": True, "local_date": date(2026, 6, 15)},
            {"kind": "execution-edges", "confirmed": True, "local_date": date(2026, 6, 16)},
            {"kind": "parity-odd", "confirmed": True, "local_date": date(2026, 6, 17)},
        ],
    )
    assert dates == [
        date(2026, 6, 10),
        date(2026, 6, 11),
        date(2026, 6, 12),
        date(2026, 6, 13),
        date(2026, 6, 15),
    ]


def test_partial_current_week_keeps_completed_run():
    history = [
        date(2026, 6, 1), date(2026, 6, 2), date(2026, 6, 3), date(2026, 6, 4),
        date(2026, 6, 8), date(2026, 6, 9), date(2026, 6, 10), date(2026, 6, 11),
    ]
    snapshots = {date(2026, 6, 1): 4, date(2026, 6, 8): 4}
    assert consecutive_weeks(
        today=date(2026, 6, 16),
        learning_dates=history,
        snapshots=snapshots,
        default_target=4,
        first_learning_date=date(2026, 6, 1),
    ) == 2


def test_weekly_target_round_trip_and_owner_isolation(app, db, learner):
    empty = call(app, "GET", WEEKLY, params={"today": "2026-06-10"})
    assert empty.status_code == 200, empty.text
    assert empty.json()["current_target"] == 4
    saved = call(
        app,
        "PUT",
        WEEKLY,
        json={"version": 1, "today": "2026-06-10", "target": 6},
    )
    assert saved.status_code == 200, saved.text
    body = saved.json()
    assert body["current_target"] == 4
    assert body["pending_target"] == 6
    assert body["snapshots"]["2026-06-08"] == 4

    other = add_user(db)
    sign_in(app, other)
    foreign = call(app, "GET", WEEKLY, params={"today": "2026-06-10"})
    assert foreign.json()["pending_target"] is None
    sign_in(app, learner)
    still = call(app, "GET", WEEKLY, params={"today": "2026-06-10"})
    assert still.json()["pending_target"] == 6

    next_week = call(app, "GET", WEEKLY, params={"today": "2026-06-15"})
    assert next_week.json()["current_target"] == 6
    assert next_week.json()["snapshots"]["2026-06-08"] == 4
    assert next_week.json()["snapshots"]["2026-06-15"] == 6


def test_url_cannot_enroll_a_challenge(app, learner):
    viewed = call(app, "GET", CHALLENGE, params={"challenge": "offer", "today": "2026-06-10"})
    assert viewed.status_code == 200, viewed.text
    assert viewed.json()["status"] == "none"
    assert viewed.json()["preselect_offer"] is True


def test_challenge_edits_lapse_and_cancel_preserve_history(app, learner):
    call(app, "PUT", WEEKLY, json={"version": 1, "today": "2026-06-10", "target": 6})
    started = call(
        app,
        "PUT",
        CHALLENGE,
        json={"version": 1, "action": "accept", "today": "2026-06-10"},
    )
    assert started.status_code == 200, started.text
    assert started.json()["status"] == "active"
    assert started.json()["end_date"] == "2026-07-09"

    edited = call(
        app,
        "PUT",
        CHALLENGE,
        json={"version": 1, "action": "edit", "today": "2026-06-11", "end_date": "2026-07-20"},
    )
    assert edited.json()["end_date"] == "2026-07-20"
    paused = call(app, "PUT", CHALLENGE, json={"version": 1, "action": "pause", "today": "2026-06-12"})
    assert paused.json()["status"] == "paused"
    resumed = call(app, "PUT", CHALLENGE, json={"version": 1, "action": "resume", "today": "2026-06-14"})
    assert resumed.json()["status"] == "active"

    lapsed = call(app, "GET", CHALLENGE, params={"today": "2026-07-21"})
    assert lapsed.json()["status"] == "lapsed"
    assert lapsed.json()["end_date"] == "2026-07-20"
    restarted = call(
        app,
        "PUT",
        CHALLENGE,
        json={"version": 1, "action": "accept", "today": "2026-07-21", "end_date": "2026-08-19"},
    )
    assert restarted.json()["status"] == "active"

    cancelled = call(app, "PUT", CHALLENGE, json={"version": 1, "action": "cancel", "today": "2026-07-22"})
    assert cancelled.json()["status"] == "cancelled"
    weekly = call(app, "GET", WEEKLY, params={"today": "2026-07-22"})
    assert weekly.status_code == 200
    assert weekly.json()["snapshots"]["2026-06-08"] == 4


@pytest.mark.skipif(not os.environ.get("TEST_DATABASE_URL"), reason="TEST_DATABASE_URL not set")
def test_postgres_weekly_practice_survives_round_trip():
    url = os.environ["TEST_DATABASE_URL"]
    engine = create_engine(url)
    Base.metadata.create_all(engine, tables=[User.__table__, WeeklyPractice.__table__, PersonalChallenge.__table__])
    session = sessionmaker(bind=engine)()
    user = User(id=uuid4(), firebase_uid=uuid4().hex, email=f"{uuid4().hex}@example.com")
    session.add(user)
    session.commit()
    from src.repositories.weekly_practice_repository import get_weekly, save_target

    stored = save_target(session, user.id, today=date(2026, 6, 10), target=5)
    assert stored["current_target"] == 4
    assert stored["pending_target"] == 5
    assert get_weekly(session, user.id, today=date(2026, 6, 10))["pending_target"] == 5
    session.close()
    engine.dispose()
