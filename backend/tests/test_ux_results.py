"""Owner-safe result deletion, retries and delayed writes on local SQLite."""

import asyncio
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import create_engine
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from src.api.routes import notation_sessions, sessions, stats, users
from src.core.auth import get_current_user
from src.core.database import Base, get_db
from src.models.drill_feedback import DrillFeedback
from src.models.practice_activity import PracticeActivity
from src.models.session import NotationSession, Session as SessionModel
from src.models.sticker_review import StickerReviewEvent
from src.models.tracing_result import TracingResult
from src.models.user import User

ACTIVITIES = "/users/me/practice-activities"
TRACES = "/users/me/tracing-results"
FEEDBACK = "/users/me/drill-feedback"
REVIEWS = "/users/me/sticker-reviews"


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
        tables=[
            User.__table__,
            SessionModel.__table__,
            NotationSession.__table__,
            PracticeActivity.__table__,
            TracingResult.__table__,
            DrillFeedback.__table__,
            StickerReviewEvent.__table__,
        ],
    )
    session = sessionmaker(bind=engine)()
    yield session
    session.close()
    engine.dispose()


@pytest.fixture
def app(db):
    application = FastAPI()
    for module in (users, sessions, notation_sessions, stats):
        application.include_router(module.router)
    application.dependency_overrides[get_db] = lambda: db
    return application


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


def session_payload(client_id="pair-1", drill="FLASH_PAIRS"):
    return {
        "client_session_id": client_id,
        "session_date": "2026-06-10T16:00:00+00:00",
        "drill_type": drill,
        "pair_count": 2,
        "pairs": [{"pair": "AB", "displayOrder": 0}],
        "timings": [1.2],
        "average_time": 1.2,
        "recall_accuracy": 50,
    }


def notation_payload(client_id="note-1"):
    return {
        "client_session_id": client_id,
        "session_date": "2026-06-10T16:00:00+00:00",
        "drill_type": "EDGE_NOTATION_DRILL",
        "attempts": [],
        "total_pieces": 5,
        "correct_count": 4,
        "accuracy": 80,
        "average_time": 1.1,
    }


def tracing_payload(result_id="trace-1"):
    return {
        "version": 1,
        "results": [{
            "id": result_id,
            "drill_type": "EDGE_TRACING_DRILL",
            "scramble": "R U R'",
            "is_correct": False,
            "is_correction": False,
            "occurred_at": "2026-06-10T16:00:00+00:00",
            "time_zone": "America/New_York",
            "is_time_zone_fallback": False,
        }],
    }


def activity(activity_id, outcome="saved"):
    return {
        "id": activity_id,
        "kind": "drill",
        "occurred_at": "2026-06-10T16:00:00+00:00",
        "time_zone": "America/New_York",
        "is_time_zone_fallback": False,
        "drill_type": "EDGE_NOTATION_DRILL",
        "outcome": outcome,
    }


def review_event(event_id, session_id):
    return {
        "id": event_id,
        "scheme": "speffz",
        "kind": "edge",
        "piece_id": "u|f",
        "asked_side": "u",
        "letter": "A",
        "user_answer": "B",
        "is_correct": False,
        "is_correction": False,
        "is_timed": False,
        "time_seconds": 1.0,
        "occurred_at": "2026-06-10T16:00:00+00:00",
        "time_zone": "America/New_York",
        "is_time_zone_fallback": False,
        "session_id": session_id,
    }


def test_notation_and_tracing_can_be_deleted_by_the_owner(app, db):
    owner = add_user(db)
    sign_in(app, owner)
    created = call(app, "POST", "/notation-sessions", json=notation_payload())
    assert created.status_code == 201
    client_id = created.json()["client_session_id"]
    deleted = call(app, "DELETE", f"/notation-sessions/{client_id}")
    assert deleted.status_code == 204
    assert call(app, "GET", "/notation-sessions").json() == []
    again = call(app, "DELETE", f"/notation-sessions/{client_id}")
    assert again.status_code == 204

    stored = call(app, "PUT", TRACES, json=tracing_payload())
    assert stored.status_code == 200
    gone = call(app, "DELETE", f"{TRACES}/trace-1")
    assert gone.status_code == 204
    assert call(app, "GET", TRACES).json()["results"] == []
    assert call(app, "DELETE", f"{TRACES}/trace-1").status_code == 204


def test_a_session_can_be_deleted_by_client_id(app, db):
    owner = add_user(db)
    sign_in(app, owner)
    created = call(app, "POST", "/sessions", json=session_payload("cube-1", "LETTER_EXECUTION"))
    assert created.status_code == 201
    assert call(app, "DELETE", "/sessions/cube-1").status_code == 204
    assert call(app, "GET", "/sessions").json() == []


def test_cross_owner_delete_is_forbidden_and_other_rows_stay(app, db):
    owner = add_user(db)
    other = add_user(db)
    sign_in(app, owner)
    created = call(app, "POST", "/notation-sessions", json=notation_payload("shared-note"))
    session_id = created.json()["id"]
    call(app, "POST", "/sessions", json=session_payload("keep-pair"))
    sign_in(app, other)
    forbidden = call(app, "DELETE", f"/notation-sessions/{session_id}")
    assert forbidden.status_code == 403
    sign_in(app, owner)
    listed = call(app, "GET", "/notation-sessions").json()
    assert len(listed) == 1
    assert len(call(app, "GET", "/sessions").json()) == 1


def test_a_discarded_result_is_not_restored_by_retry_or_delayed_sync(app, db):
    owner = add_user(db)
    sign_in(app, owner)
    call(app, "PUT", ACTIVITIES, json={"version": 1, "activities": [activity("note-1", "saved")]})
    first = call(app, "POST", "/notation-sessions", json=notation_payload("note-1"))
    assert first.status_code == 201
    call(app, "PUT", REVIEWS, json={"version": 1, "events": [review_event("rev-1", "note-1")]})
    call(app, "PUT", FEEDBACK, json={"version": 1, "items": [{
        "source_kind": "notation",
        "source_id": "note-1",
        "drill_type": "EDGE_NOTATION_DRILL",
        "tags": ["sticker-side"],
        "note": "side mixup",
        "version": 1,
        "occurred_at": "2026-06-10T16:05:00+00:00",
        "time_zone": "America/New_York",
        "is_time_zone_fallback": False,
    }]})
    assert call(app, "DELETE", "/notation-sessions/note-1").status_code == 204
    replay = call(app, "POST", "/notation-sessions", json=notation_payload("note-1"))
    assert replay.status_code in {200, 201, 409}
    assert call(app, "GET", "/notation-sessions").json() == []
    delayed_review = call(app, "PUT", REVIEWS, json={"version": 1, "events": [review_event("rev-1", "note-1")]})
    assert delayed_review.status_code == 200
    live_events = [event for event in call(app, "GET", REVIEWS).json()["events"] if event["session_id"] == "note-1"]
    assert live_events == []
    feedback = call(app, "GET", FEEDBACK).json()
    assert all(item["source_id"] != "note-1" or item.get("deleted") for item in feedback["items"])
    outcomes = [row["outcome"] for row in call(app, "GET", ACTIVITIES).json() if row["id"] == "note-1"]
    assert outcomes == ["discarded"]
    stats = call(app, "GET", "/stats", params={"time_zone": "America/New_York"}).json()
    assert stats["total_sessions"] == 0


def test_two_owners_can_reuse_a_client_id_and_duplicates_stay_single(app, db):
    first = add_user(db)
    second = add_user(db)
    sign_in(app, first)
    created = call(app, "POST", "/sessions", json=session_payload("same-id"))
    again = call(app, "POST", "/sessions", json={**session_payload("same-id"), "recall_accuracy": 10})
    assert created.json()["id"] == again.json()["id"]
    assert len(call(app, "GET", "/sessions").json()) == 1
    sign_in(app, second)
    other = call(app, "POST", "/sessions", json=session_payload("same-id"))
    assert other.json()["id"] != created.json()["id"]
    sign_in(app, first)
    assert call(app, "DELETE", "/sessions/same-id").status_code == 204
    sign_in(app, second)
    assert len(call(app, "GET", "/sessions").json()) == 1
