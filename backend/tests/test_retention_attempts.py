"""Attempt journal, recovery actions, skill evidence and owner isolation through the real routes."""

import asyncio
import json
from datetime import datetime
from pathlib import Path
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from pydantic import ValidationError
from sqlalchemy import create_engine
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
from src.services.attempt_recovery import recovery_for

FIXTURE = Path(__file__).resolve().parents[2] / "src/tests/fixtures/attempt-journal.json"
JOURNAL = json.loads(FIXTURE.read_text())
ATTEMPTS = "/users/me/solve-attempts"
EVIDENCE = "/users/me/skill-evidence"
ACTIVITIES = "/users/me/practice-activities"
EVENTS = "/measurement/events"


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
        "time_zone": JOURNAL["zone"],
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


def test_recovery_follows_the_lesson_10_hypotheses():
    for symptom, expected in JOURNAL["symptoms"].items():
        offer = recovery_for("independent", "unsuccessful", symptom)
        assert offer["hypothesis"] == expected["hypothesis"]
        assert offer["next_action"] == expected["nextAction"]
        assert [link["href"] for link in offer["links"]] == expected["links"]
    assert recovery_for("guided", "unsuccessful", "lost-memo")["next_action"]
    assert recovery_for("independent", "solved", None) is None


def test_a_signed_in_learner_stores_an_attempt_once(app, learner):
    result, = put_attempts(app, attempt())
    assert result["status"] == "stored"
    saved, = stored_attempts(app)["attempts"]
    assert saved["id"] == "attempt-1"
    assert saved["local_date"] == "2026-06-09"
    assert saved["mode"] == "independent"
    assert saved["recovery"]["next_action"] == JOURNAL["symptoms"]["lost-memo"]["nextAction"]

    again, = put_attempts(app, attempt())
    assert again["status"] == "duplicate"
    assert len(stored_attempts(app)["attempts"]) == 1


def test_guided_and_independent_attempts_stay_distinct(app, learner):
    put_attempts(
        app,
        attempt(id="guided-1", mode="guided", outcome="solved", symptom=None),
        attempt(id="blind-1"),
    )
    rows = {row["id"]: row for row in stored_attempts(app)["attempts"]}
    assert rows["guided-1"]["mode"] == "guided"
    assert rows["blind-1"]["mode"] == "independent"
    assert call(app, "GET", ACTIVITIES, params={"kind": "solve"}).json() == []


def test_edits_need_the_current_version(app, learner):
    put_attempts(app, attempt())
    updated, = put_attempts(app, attempt(version=2, base_version=1, outcome="almost-solved", symptom="unsure"))
    assert updated["status"] == "stored"
    assert stored_attempts(app)["attempts"][0]["outcome"] == "almost-solved"
    conflict, = put_attempts(app, attempt(version=2, base_version=1, outcome="solved", symptom=None))
    assert conflict["status"] == "conflict"
    assert stored_attempts(app)["attempts"][0]["outcome"] == "almost-solved"


def test_deletion_replay_keeps_the_tombstone(app, learner):
    put_attempts(app, attempt())
    deleted, = put_attempts(app, attempt(version=2, base_version=1, deleted=True))
    assert deleted["status"] == "stored"
    body = stored_attempts(app)
    assert body["attempts"] == []
    assert body["tombstones"][0]["id"] == "attempt-1"

    replay_delete, = put_attempts(app, attempt(version=2, base_version=1, deleted=True))
    assert replay_delete["status"] == "duplicate"
    resurrect, = put_attempts(app, attempt())
    assert resurrect["status"] in {"duplicate", "conflict"}
    assert stored_attempts(app)["attempts"] == []


def test_accounts_do_not_share_journal_rows(app, db, learner):
    put_attempts(app, attempt())
    other = add_user(db)
    sign_in(app, other)
    assert stored_attempts(app)["attempts"] == []
    put_attempts(app, attempt(occurred_at="2026-07-01T15:00:00Z", time_zone="UTC"))
    sign_in(app, learner)
    assert stored_attempts(app)["attempts"][0]["occurred_at"].startswith("2026-06-10")


def test_journal_routes_need_a_signed_in_owner(app):
    assert call(app, "GET", ATTEMPTS).status_code in (401, 403)
    assert call(app, "PUT", ATTEMPTS, json={"version": 1, "attempts": []}).status_code in (401, 403)


def test_an_old_lesson_milestone_survives_the_journal(app, learner):
    put = call(app, "PUT", ACTIVITIES, json={"version": 1, "activities": [{
        "id": "first-solve",
        "kind": "solve",
        "occurred_at": "2026-06-01T12:00:00Z",
        "time_zone": "UTC",
        "source": "lesson-9",
    }]})
    assert put.status_code == 200, put.text
    put_attempts(app, attempt())
    solves = call(app, "GET", ACTIVITIES, params={"kind": "solve"}).json()
    assert solves[0]["id"] == "first-solve"
    assert solves[0]["source"] == "lesson-9"


def test_skill_evidence_is_owner_scoped(app, db, learner):
    response = call(app, "PUT", EVIDENCE, json={"version": 1, "evidence": [{
        "id": "execution-edges",
        "kind": "execution-edges",
        "confirmed": True,
        "occurred_at": "2026-06-10T15:00:00Z",
        "time_zone": "UTC",
    }]})
    assert response.status_code == 200, response.text
    assert call(app, "GET", EVIDENCE).json()["evidence"][0]["kind"] == "execution-edges"
    sign_in(app, add_user(db))
    assert call(app, "GET", EVIDENCE).json()["evidence"] == []


@pytest.mark.parametrize("invalid", [
    attempt(mode="blindfold"),
    attempt(outcome="won"),
    attempt(symptom="mystery"),
    attempt(id=""),
    attempt(occurred_at="2026-06-10T03:30:00"),
])
def test_invalid_attempts_are_refused(app, learner, invalid):
    with pytest.raises(ValidationError):
        SolveAttemptCreate(**invalid)
    body = {"version": 1, "attempts": [invalid]}
    assert call(app, "PUT", ATTEMPTS, json=body).status_code == 422
    assert stored_attempts(app)["attempts"] == []


def test_first_attempt_recovery_and_corrected_success_events_are_accepted(app, learner):
    for kind in ("first_attempt", "recovery", "corrected_success", "journal"):
        payload = {
            "event_id": kind.replace("_", "-"),
            "kind": kind,
            "learner_key": "guestbrowser01",
            "occurred_at": "2026-06-10T15:00:00Z",
            "time_zone": "UTC",
            "source_category": "guest",
        }
        MeasurementEventCreate(**payload)
        response = call(app, "POST", EVENTS, json={"version": 1, "events": [payload]})
        assert response.status_code == 200, response.text
        assert response.json()["results"][0]["status"] == "stored"
