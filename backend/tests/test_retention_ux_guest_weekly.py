"""Account weekly goals, learning dates and challenges. Visibility is frontend-only."""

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
from src.repositories.weekly_practice_repository import get_weekly, save_target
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


def test_learning_dates_dedupe_and_cross_week_year_and_dst():
    dates = learning_dates(
        activities=[
            {"kind": "drill", "outcome": "saved", "local_date": date(2026, 6, 10)},
            {"kind": "drill", "outcome": "saved", "local_date": date(2026, 6, 10)},
            {"kind": "drill", "outcome": "discarded", "local_date": date(2026, 6, 11)},
            {"kind": "lesson", "lesson": 1, "local_date": date(2026, 6, 10)},
            {"kind": "lesson", "lesson": 2, "local_date": date(2026, 6, 14)},
            {"kind": "lesson", "lesson": 3, "local_date": date(2026, 6, 15)},
        ],
        attempts=[
            {"mode": "independent", "deleted": False, "local_date": date(2026, 12, 31)},
            {"mode": "guided", "deleted": False, "local_date": date(2027, 1, 2)},
        ],
        skill_evidence=[
            {"kind": "execution-edges", "confirmed": True, "local_date": date(2027, 1, 1)},
        ],
    )
    assert dates == [
        date(2026, 6, 10),
        date(2026, 6, 14),
        date(2026, 6, 15),
        date(2026, 12, 31),
        date(2027, 1, 1),
    ]
    assert monday_of(date(2026, 6, 14)) == date(2026, 6, 8)
    assert monday_of(date(2026, 6, 15)) == date(2026, 6, 15)
    assert week_dates(monday_of(date(2026, 3, 8)))[-1] == date(2026, 3, 8)
    assert week_dates(date(2026, 12, 28))[-1] == date(2027, 1, 3)

    empty_week = summarize_week(
        today=date(2026, 6, 16),
        learning_dates=[date(2026, 6, 10), date(2026, 6, 11)],
        target=4,
        first_learning_date=date(2026, 6, 10),
    )
    assert empty_week["days_this_week"] == 0
    assert empty_week["first_week_failed"] is False

    friday = summarize_week(
        today=date(2026, 6, 12),
        learning_dates=[date(2026, 6, 12), date(2026, 6, 13)],
        target=4,
        first_learning_date=date(2026, 6, 12),
    )
    assert friday["first_week_partial"] is True
    assert friday["first_week_failed"] is False


def test_partial_current_week_does_not_count_as_failed():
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


def test_registered_empty_account_keeps_default_goal_and_history(app, learner):
    empty = call(app, "GET", WEEKLY, params={"today": "2026-06-10"})
    assert empty.status_code == 200, empty.text
    body = empty.json()
    assert body["current_target"] == 4
    assert body["pending_target"] is None
    assert body["snapshots"]["2026-06-08"] == 4

    saved = call(app, "PUT", WEEKLY, json={"version": 1, "today": "2026-06-10", "target": 6})
    assert saved.status_code == 200, saved.text
    assert saved.json()["current_target"] == 4
    assert saved.json()["pending_target"] == 6

    next_week = call(app, "GET", WEEKLY, params={"today": "2026-06-15"})
    assert next_week.json()["current_target"] == 6
    assert next_week.json()["snapshots"]["2026-06-08"] == 4


def test_weekly_goal_and_challenge_stay_owner_scoped(app, db, learner):
    call(app, "PUT", WEEKLY, json={"version": 1, "today": "2026-06-10", "target": 5})
    started = call(app, "PUT", CHALLENGE, json={"version": 1, "action": "accept", "today": "2026-06-10"})
    assert started.json()["status"] == "active"
    paused = call(app, "PUT", CHALLENGE, json={"version": 1, "action": "pause", "today": "2026-06-12"})
    assert paused.json()["status"] == "paused"

    other = add_user(db)
    sign_in(app, other)
    foreign_weekly = call(app, "GET", WEEKLY, params={"today": "2026-06-10"})
    assert foreign_weekly.json()["pending_target"] is None
    foreign_challenge = call(app, "GET", CHALLENGE, params={"today": "2026-06-10"})
    assert foreign_challenge.json()["status"] == "none"

    sign_in(app, learner)
    still = call(app, "GET", WEEKLY, params={"today": "2026-06-10"})
    assert still.json()["pending_target"] == 5
    own = call(app, "GET", CHALLENGE, params={"today": "2026-06-12"})
    assert own.json()["status"] == "paused"


def test_campaign_offer_does_not_enroll_and_history_survives_cancel(app, learner):
    viewed = call(app, "GET", CHALLENGE, params={"challenge": "offer", "today": "2026-06-10"})
    assert viewed.json()["status"] == "none"
    assert viewed.json()["preselect_offer"] is True
    before_accept = call(app, "GET", CHALLENGE, params={"today": "2026-06-10"})
    assert before_accept.json()["status"] == "none"

    call(app, "PUT", WEEKLY, json={"version": 1, "today": "2026-06-10", "target": 6})
    call(app, "PUT", CHALLENGE, json={"version": 1, "action": "accept", "today": "2026-06-10"})
    cancelled = call(app, "PUT", CHALLENGE, json={"version": 1, "action": "cancel", "today": "2026-06-11"})
    assert cancelled.json()["status"] == "cancelled"
    weekly = call(app, "GET", WEEKLY, params={"today": "2026-06-11"})
    assert weekly.json()["pending_target"] == 6
    assert weekly.json()["snapshots"]["2026-06-08"] == 4


@pytest.mark.skipif(not os.environ.get("TEST_DATABASE_URL"), reason="TEST_DATABASE_URL not set")
def test_postgres_weekly_target_round_trip():
    url = os.environ["TEST_DATABASE_URL"]
    engine = create_engine(url)
    Base.metadata.create_all(engine, tables=[User.__table__, WeeklyPractice.__table__, PersonalChallenge.__table__])
    session = sessionmaker(bind=engine)()
    user = User(id=uuid4(), firebase_uid=uuid4().hex, email=f"{uuid4().hex}@example.com")
    session.add(user)
    session.commit()
    stored = save_target(session, user.id, today=date(2026, 6, 10), target=5)
    assert stored["current_target"] == 4
    assert stored["pending_target"] == 5
    assert get_weekly(session, user.id, today=date(2026, 6, 10))["pending_target"] == 5
    session.close()
    engine.dispose()
