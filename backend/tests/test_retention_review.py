"""Sticker review events, server ownership, duplicate writes and the deterministic schedule."""

import asyncio
import json
from datetime import datetime
from pathlib import Path
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from src.api.routes import users
from src.core.auth import get_current_user
from src.core.database import Base, get_db
from src.models.session import NotationSession
from src.models.sticker_review import StickerReviewEvent
from src.models.user import User
from src.services.review_reducer import reduce_review_events

FIXTURE = Path(__file__).resolve().parents[2] / "src/tests/fixtures/sticker-review.json"
STICKER = json.loads(FIXTURE.read_text())
REVIEWS = "/users/me/sticker-reviews"


@pytest.fixture
def db():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(
        engine, tables=[User.__table__, StickerReviewEvent.__table__, NotationSession.__table__]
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
    """Request the real route in process."""

    async def request():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            return await client.request(method, path, **options)

    return asyncio.run(request())


def review(**overrides):
    sticker = STICKER["edgeA"]
    return {
        "id": "review-1",
        "scheme": STICKER["scheme"],
        "kind": sticker["kind"],
        "piece_id": sticker["pieceId"],
        "asked_side": sticker["askedSide"],
        "letter": sticker["letter"],
        "user_answer": sticker["letter"],
        "is_correct": True,
        "is_correction": False,
        "is_timed": True,
        "time_seconds": 1.2,
        "occurred_at": "2026-06-10T15:00:00Z",
        "time_zone": STICKER["zone"],
        "session_id": "session-1",
        **overrides,
    }


def put(app, *events):
    response = call(app, "PUT", REVIEWS, json={"version": 1, "events": list(events)})
    assert response.status_code == 200, response.text
    return response.json()


def stored(app):
    response = call(app, "GET", REVIEWS)
    assert response.status_code == 200, response.text
    return response.json()


def parse(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00")) if value else None


def test_the_reducer_spaces_comfortable_answers_and_resets_on_a_miss():
    first = review()
    later = review(id="review-2", occurred_at="2026-06-11T15:00:00Z")
    miss = review(id="review-3", is_correct=False, user_answer="b", occurred_at="2026-06-11T16:00:00Z")
    records = reduce_review_events([later, first, miss])
    assert len(records) == 1
    record = records[0]
    assert record["comfortable_streak"] == 0
    assert record["next_due_date"] == "2026-06-12"
    assert record["last_processed_attempt_id"] == "review-3"


def test_untimed_and_correction_answers_do_not_advance_the_streak():
    comfortable = review()
    untimed = review(id="review-2", is_timed=False, occurred_at="2026-06-11T15:00:00Z")
    correction = review(
        id="review-3", is_correction=True, is_timed=False, occurred_at="2026-06-12T15:00:00Z"
    )
    record = reduce_review_events([comfortable, untimed, correction])[0]
    assert record["comfortable_streak"] == 1
    assert record["next_due_date"] == "2026-06-13"


def test_the_same_letter_on_an_edge_and_a_corner_keeps_two_histories():
    edge = review()
    corner = review(
        id="review-corner",
        kind="corner",
        piece_id=STICKER["cornerA"]["pieceId"],
        asked_side=STICKER["cornerA"]["askedSide"],
        letter=STICKER["cornerA"]["letter"],
        user_answer="A",
    )
    records = reduce_review_events([edge, corner])
    assert {(row["kind"], row["letter"]) for row in records} == {("edge", "a"), ("corner", "A")}


def test_a_signed_in_learner_stores_a_review_once(app, learner):
    result = put(app, review())
    assert result["results"][0]["status"] == "stored"
    body = stored(app)
    assert len(body["events"]) == 1
    assert body["events"][0]["local_date"] == "2026-06-10"
    assert parse(body["events"][0]["occurred_at"]) == parse("2026-06-10T15:00:00Z")
    assert body["records"][0]["next_due_date"] == "2026-06-11"

    again = put(app, review())
    assert again["results"][0]["status"] == "duplicate"
    assert len(stored(app)["events"]) == 1


def test_a_conflict_leaves_the_original_review(app, learner):
    put(app, review())
    original = stored(app)["events"][0]
    conflict = put(app, review(user_answer="b", is_correct=False))
    assert conflict["results"][0]["status"] == "conflict"
    assert stored(app)["events"] == [original]


def test_accounts_do_not_share_review_history(app, db, learner):
    put(app, review())
    other = add_user(db)
    sign_in(app, other)
    assert stored(app)["events"] == []
    assert put(app, review(occurred_at="2026-07-01T15:00:00Z"))["results"][0]["status"] == "stored"
    sign_in(app, learner)
    assert stored(app)["events"][0]["occurred_at"].startswith("2026-06-10")


def test_an_unauthenticated_write_is_rejected(app, db):
    user = add_user(db)
    response = call(app, "PUT", REVIEWS, json={"version": 1, "events": [review()]})
    assert response.status_code in (401, 403)
    sign_in(app, user)
    assert stored(app)["events"] == []


def test_out_of_order_import_replays_by_occurrence_then_id(app, learner):
    later = review(id="review-b", occurred_at="2026-06-14T15:00:00Z")
    earlier = review(id="review-a", occurred_at="2026-06-10T15:00:00Z")
    put(app, later)
    put(app, earlier)
    record = stored(app)["records"][0]
    assert record["comfortable_streak"] == 2
    assert record["next_due_date"] == "2026-06-17"
    assert record["last_processed_attempt_id"] == "review-b"


def test_guest_review_is_bound_to_one_account(app, db, learner):
    guest = {"guest_key": "guest-a"}
    assert put(app, review(**guest))["results"][0]["status"] == "stored"
    sign_in(app, add_user(db))
    rejected = put(app, review(**guest), review(id="own"))
    assert [(row["id"], row["status"]) for row in rejected["results"]] == [
        ("review-1", "rejected"),
        ("own", "stored"),
    ]
