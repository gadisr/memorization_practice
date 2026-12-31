"""Optional drill feedback through the real routes, owner isolation and source identity."""

import asyncio
import os
from datetime import datetime, timezone
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from pydantic import ValidationError
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from src.api.routes import notation_sessions, sessions, users
from src.core.auth import get_current_user, get_optional_user
from src.core.config import settings
from src.core.database import Base, get_db
from src.models.drill_feedback import DrillFeedback
from src.models.measurement_event import MeasurementEvent
from src.models.session import NotationSession, Session as SessionModel
from src.models.tracing_result import TracingResult
from src.models.user import User
from src.schemas.drill_feedback import DrillFeedbackCreate
from src.schemas.measurement import MeasurementEventCreate

FEEDBACK = "/users/me/drill-feedback"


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
            TracingResult.__table__,
            DrillFeedback.__table__,
            MeasurementEvent.__table__,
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
    application.include_router(sessions.router)
    application.include_router(notation_sessions.router)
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


def session_payload(client_id="pair-1", drill="FLASH_PAIRS", notes="legacy note"):
    return {
        "client_session_id": client_id,
        "session_date": "2026-06-10T16:00:00+00:00",
        "drill_type": drill,
        "pair_count": 2,
        "pairs": [{"pair": "AB", "displayOrder": 0}],
        "timings": [1.2],
        "average_time": 1.2,
        "recall_accuracy": 50,
        "notes": notes,
    }


def notation_payload(client_id="note-1", drill="EDGE_NOTATION_DRILL"):
    return {
        "client_session_id": client_id,
        "session_date": "2026-06-10T16:00:00+00:00",
        "drill_type": drill,
        "attempts": [],
        "total_pieces": 5,
        "correct_count": 4,
        "accuracy": 80,
        "average_time": 1.1,
        "notes": "old notation note",
    }


def tracing_payload(result_id="trace-1", drill="EDGE_TRACING_DRILL"):
    return {
        "version": 1,
        "results": [{
            "id": result_id,
            "drill_type": drill,
            "scramble": "R U R'",
            "is_correct": False,
            "is_correction": False,
            "occurred_at": "2026-06-10T16:00:00+00:00",
            "time_zone": "America/New_York",
            "is_time_zone_fallback": False,
        }],
    }


def feedback(**overrides):
    body = {
        "source_kind": "session",
        "source_id": "pair-1",
        "drill_type": "FLASH_PAIRS",
        "tags": ["image-recall"],
        "note": "Need a clearer image",
        "version": 1,
        "occurred_at": "2026-06-10T16:05:00+00:00",
        "time_zone": "America/New_York",
        "is_time_zone_fallback": False,
    }
    body.update(overrides)
    return {"version": 1, "items": [body]}


def test_legacy_notes_survive_and_feedback_is_optional(app, learner):
    created = call(app, "POST", "/sessions", json=session_payload())
    assert created.status_code == 201
    assert created.json()["notes"] == "legacy note"
    listed = call(app, "GET", FEEDBACK)
    assert listed.status_code == 200
    assert listed.json()["items"] == []
    empty = call(app, "PUT", FEEDBACK, json=feedback(tags=[], note=""))
    assert empty.status_code == 200
    assert empty.json()["results"][0]["status"] in {"stored", "duplicate"}
    stored = call(app, "GET", FEEDBACK).json()["items"]
    assert stored[0]["source_id"] == "pair-1"
    assert stored[0]["note"] == ""
    sessions_after = call(app, "GET", "/sessions")
    assert float(sessions_after.json()[0]["recall_accuracy"]) == 50
    assert sessions_after.json()[0]["notes"] == "legacy note"


def test_each_graded_family_accepts_its_own_tags(app, learner):
    families = [
        ("session", "FLASH_PAIRS", "pair-flash", ["image-recall"], lambda: call(app, "POST", "/sessions", json=session_payload("pair-flash"))),
        ("notation", "EDGE_NOTATION_DRILL", "note-edge", ["sticker-side"], lambda: call(app, "POST", "/notation-sessions", json=notation_payload("note-edge"))),
        ("notation", "CORNER_NOTATION_DRILL", "note-corner", ["letter-recall"], lambda: call(app, "POST", "/notation-sessions", json=notation_payload("note-corner", "CORNER_NOTATION_DRILL"))),
        ("tracing", "EDGE_TRACING_DRILL", "trace-edge", ["cycle-break"], lambda: call(app, "PUT", "/users/me/tracing-results", json=tracing_payload("trace-edge"))),
        ("tracing", "CORNER_TRACING_DRILL", "trace-corner", ["buffer"], lambda: call(app, "PUT", "/users/me/tracing-results", json=tracing_payload("trace-corner", "CORNER_TRACING_DRILL"))),
        ("session", "EDGE_MEMORIZATION", "memo-edge", ["lost-memo"], lambda: call(app, "POST", "/sessions", json=session_payload("memo-edge", "EDGE_MEMORIZATION"))),
        ("session", "CORNER_MEMORIZATION", "memo-corner", ["concentration"], lambda: call(app, "POST", "/sessions", json=session_payload("memo-corner", "CORNER_MEMORIZATION"))),
        ("session", "ALGORITHM_DRILL", "cube-alg", ["algorithm", "orientation"], lambda: call(app, "POST", "/sessions", json=session_payload("cube-alg", "ALGORITHM_DRILL"))),
        ("session", "LETTER_EXECUTION", "cube-letter", ["setup"], lambda: call(app, "POST", "/sessions", json=session_payload("cube-letter", "LETTER_EXECUTION", notes="4 of 6 letters."))),
        ("session", "BLIND_SEQUENCE", "cube-blind", ["undo"], lambda: call(app, "POST", "/sessions", json=session_payload("cube-blind", "BLIND_SEQUENCE", notes="Memo 8.00s. 5 of 6 letters."))),
    ]
    for kind, drill, source_id, tags, create in families:
        created = create()
        assert created.status_code in {200, 201}, drill
        saved = call(app, "PUT", FEEDBACK, json=feedback(
            source_kind=kind, source_id=source_id, drill_type=drill, tags=tags, note=""
        ))
        assert saved.status_code == 200, drill
        assert saved.json()["results"][0]["status"] == "stored", drill
        if drill in {"LETTER_EXECUTION", "BLIND_SEQUENCE"}:
            row = next(item for item in call(app, "GET", "/sessions").json() if item["client_session_id"] == source_id)
            assert row["notes"]
            assert "setup" not in (row["notes"] or "")


def test_invalid_tags_and_notes_are_rejected(app, learner):
    call(app, "POST", "/sessions", json=session_payload())
    bad_tag = call(app, "PUT", FEEDBACK, json=feedback(tags=["cycle-break"]))
    assert bad_tag.status_code == 422
    too_many = call(app, "PUT", FEEDBACK, json=feedback(tags=["image-recall", "story-link", "lost-memo", "concentration", "other"]))
    assert too_many.status_code == 422
    too_long = call(app, "PUT", FEEDBACK, json=feedback(note="x" * 501))
    assert too_long.status_code == 422
    with pytest.raises(ValidationError):
        DrillFeedbackCreate(
            source_kind="session",
            source_id="pair-1",
            drill_type="FLASH_PAIRS",
            tags=["image-recall", "image-recall"],
            note="",
            occurred_at=datetime.now(timezone.utc),
        )


def test_feedback_requires_an_owned_source_and_can_arrive_out_of_order(app, db, learner):
    missing = call(app, "PUT", FEEDBACK, json=feedback())
    assert missing.status_code == 200
    assert missing.json()["results"][0]["status"] == "pending"
    assert call(app, "GET", FEEDBACK).json()["items"] == []
    call(app, "POST", "/sessions", json=session_payload())
    retry = call(app, "PUT", FEEDBACK, json=feedback())
    assert retry.status_code == 200
    assert retry.json()["results"][0]["status"] == "stored"
    other = add_user(db)
    sign_in(app, other)
    stolen = call(app, "PUT", FEEDBACK, json=feedback(note="not yours"))
    assert stolen.status_code in {200, 404, 409}
    if stolen.status_code == 200:
        assert stolen.json()["results"][0]["status"] in {"rejected", "pending"}
    sign_in(app, learner)
    mine = call(app, "GET", FEEDBACK).json()["items"]
    assert mine[0]["note"] == "Need a clearer image"
    sign_in(app, other)
    assert call(app, "GET", FEEDBACK).json()["items"] == []


def test_retry_edit_conflict_and_tombstone(app, learner):
    call(app, "POST", "/sessions", json=session_payload())
    first = call(app, "PUT", FEEDBACK, json=feedback())
    assert first.json()["results"][0]["status"] == "stored"
    again = call(app, "PUT", FEEDBACK, json=feedback())
    assert again.json()["results"][0]["status"] == "duplicate"
    edited = call(app, "PUT", FEEDBACK, json=feedback(tags=["story-link"], note="edited", version=2, base_version=1))
    assert edited.json()["results"][0]["status"] == "stored"
    stale = call(app, "PUT", FEEDBACK, json=feedback(note="stale", version=2, base_version=1))
    assert stale.json()["results"][0]["status"] == "conflict"
    deleted = call(app, "PUT", FEEDBACK, json=feedback(deleted=True, version=3, base_version=2, tags=[], note=""))
    assert deleted.json()["results"][0]["status"] == "stored"
    live = call(app, "GET", FEEDBACK).json()
    assert live["items"] == []
    assert live["tombstones"][0]["source_id"] == "pair-1"
    replay = call(app, "PUT", FEEDBACK, json=feedback(note="resurrect", version=4, base_version=3))
    assert replay.json()["results"][0]["status"] in {"duplicate", "conflict", "rejected"}
    assert call(app, "GET", FEEDBACK).json()["items"] == []


def test_guest_import_key_cannot_move_to_another_account(app, db, learner):
    call(app, "POST", "/sessions", json=session_payload())
    imported = call(app, "PUT", FEEDBACK, json=feedback(guest_key="guest-a"))
    assert imported.json()["results"][0]["status"] == "stored"
    other = add_user(db)
    sign_in(app, other)
    call(app, "POST", "/sessions", json=session_payload())
    taken = call(app, "PUT", FEEDBACK, json=feedback(guest_key="guest-a"))
    assert taken.json()["results"][0]["status"] == "rejected"


def test_measurement_and_cors_stay_unchanged(app, learner):
    event = MeasurementEventCreate(
        event_id="evt-1",
        kind="graded_practice",
        learner_key="guestkey1",
        occurred_at=datetime.now(timezone.utc),
        source_category="guest",
        drill_type="FLASH_PAIRS",
        outcome="graded",
        notes="secret",
        tags=["image-recall"],
    )
    dumped = event.model_dump()
    assert "notes" not in dumped
    assert "tags" not in dumped
    assert "https://blindfoldcubing.com" in settings.ALLOWED_ORIGINS
    assert os.environ.get("API_BASE_URL", "http://localhost:8000/api/v1").endswith("/api/v1")


def test_feedback_table_is_on_the_model_metadata(db):
    assert "drill_feedback" in inspect(db.get_bind()).get_table_names()
    columns = {column["name"] for column in inspect(db.get_bind()).get_columns("drill_feedback")}
    for name in ("user_id", "source_kind", "source_id", "drill_type", "tags", "note", "version", "deleted"):
        assert name in columns
    db.execute(text("SELECT COUNT(*) FROM sessions"))
