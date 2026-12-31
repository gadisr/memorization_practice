"""Dated practice, session retries and first-solve reports through the real routes."""

import asyncio
import json
from datetime import datetime, timedelta, timezone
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

from src.api.routes import notation_sessions, sessions, stats, users
from src.core.auth import get_current_user
from src.core.database import Base, get_db
from src.models.course_progress import CourseProgress
from src.models.practice_activity import PracticeActivity
from src.models.session import NotationSession, Session as SessionModel
from src.models.user import User
from src.repositories import stats_repository
from src.schemas.practice_activity import PracticeActivityCreate
from src.services.local_dates import RecordedPractice, calculate_streak, resolve_time_zone

FIXTURE = Path(__file__).resolve().parents[2] / "src/tests/fixtures/dated-practice.json"
DATED_CASES = json.loads(FIXTURE.read_text())["cases"]
ACTIVITIES = "/users/me/practice-activities"


@compiles(JSONB, "sqlite")
def _jsonb_as_json(_type, _compiler, **_kwargs):
    """Lets the real models and queries run in memory."""
    return "JSON"


@pytest.fixture
def db():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    models = (User, SessionModel, NotationSession, CourseProgress, PracticeActivity)
    Base.metadata.create_all(engine, tables=[model.__table__ for model in models])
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


def drill(**overrides):
    return {
        "id": "drill-1", "kind": "drill", "occurred_at": "2026-06-10T03:30:00.123Z",
        "time_zone": "America/New_York", "drill_type": "FLASH_PAIRS", "outcome": "graded",
        **overrides,
    }


def solve(**overrides):
    return {
        "id": "solve-1", "kind": "solve", "occurred_at": "2026-06-10T03:30:00Z",
        "time_zone": "UTC", "source": "lesson-9", **overrides,
    }


def put(app, *activities):
    response = call(app, "PUT", ACTIVITIES, json={"version": 1, "activities": list(activities)})
    assert response.status_code == 200, response.text
    return response.json()["results"]


def stored(app, **params):
    response = call(app, "GET", ACTIVITIES, params=params)
    assert response.status_code == 200, response.text
    return response.json()


def parse(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00")) if value else None


def test_the_server_derives_the_date_from_the_zone_at_occurrence(app, learner):
    result, = put(app, drill())
    assert result["status"] == "stored"
    saved, = stored(app)
    assert saved == result["activity"]
    assert saved["local_date"] == "2026-06-09"
    assert saved["time_zone"] == "America/New_York"
    assert saved["is_time_zone_fallback"] is False
    assert parse(saved["occurred_at"]) == parse("2026-06-10T03:30:00.123Z")


@pytest.mark.parametrize("zone", [
    {"time_zone": "Not/AZone"},
    {"time_zone": None},
    {"time_zone": "UTC", "is_time_zone_fallback": True},
])
def test_an_unusable_zone_is_recorded_as_a_utc_fallback(app, learner, zone):
    saved = put(app, drill(**zone))[0]["activity"]
    assert (saved["time_zone"], saved["is_time_zone_fallback"]) == ("UTC", True)
    assert saved["local_date"] == "2026-06-10"


def test_a_retry_is_stored_once_and_a_conflict_leaves_the_original(app, learner):
    put(app, drill())
    original, = stored(app)
    assert put(app, drill())[0]["status"] == "duplicate"

    for change in (
        {"occurred_at": "2026-06-12T03:30:00Z"},
        {"drill_type": "EDGE_NOTATION_DRILL"},
        {"time_zone": "Asia/Tokyo"},
    ):
        result, = put(app, drill(**change, outcome="saved"))
        assert result["status"] == "conflict"
        assert result["activity"] == original
    assert stored(app) == [original]


def test_the_same_activity_twice_in_one_request_is_stored_once(app, learner):
    assert [r["status"] for r in put(app, drill(), drill())] == ["stored", "duplicate"]
    assert len(stored(app)) == 1


@pytest.mark.parametrize("final", ["saved", "discarded"])
def test_a_final_outcome_survives_late_and_repeated_messages(app, learner, final):
    put(app, drill())
    assert put(app, drill(outcome=final))[0]["status"] == "duplicate"
    assert [row["outcome"] for row in stored(app)] == [final]
    assert put(app, drill(outcome="graded"))[0]["status"] == "duplicate"
    assert [row["outcome"] for row in stored(app)] == [final]
    if final == "saved":
        # Undo may discard a saved drill. A later save must not restore it.
        assert put(app, drill(outcome="discarded"))[0]["status"] == "duplicate"
        assert [row["outcome"] for row in stored(app)] == ["discarded"]
        assert put(app, drill(outcome="saved"))[0]["status"] == "duplicate"
        assert [row["outcome"] for row in stored(app)] == ["discarded"]
    else:
        assert put(app, drill(outcome="saved"))[0]["status"] == "duplicate"
        assert [row["outcome"] for row in stored(app)] == ["discarded"]
        assert put(app, drill(outcome="discarded"))[0]["status"] == "duplicate"
        assert [row["outcome"] for row in stored(app)] == ["discarded"]


def test_answers_and_notes_are_never_stored(app, learner, db):
    put(app, drill(outcome="discarded", user_recall="AB CD", notes="private", attempts=[1], email="x@y.z"))
    row = db.query(PracticeActivity).one()
    values = " ".join(str(getattr(row, column.name)) for column in PracticeActivity.__table__.columns)
    assert not any(secret in values for secret in ("AB CD", "private", "x@y.z"))


def test_accounts_do_not_share_activities(app, db, learner):
    put(app, drill(), solve())
    other = add_user(db)
    sign_in(app, other)
    assert stored(app) == []
    # The same ID from another account is a separate fact and cannot change the first one
    assert put(app, drill(occurred_at="2026-07-01T00:00:00Z"))[0]["status"] == "stored"
    sign_in(app, learner)
    assert {row["local_date"] for row in stored(app, kind="drill")} == {"2026-06-09"}


def test_guest_practice_is_bound_to_one_account(app, db, learner):
    guest = {"guest_key": "guest-a"}
    assert put(app, drill(**guest))[0]["status"] == "stored"
    assert put(app, drill(**guest))[0]["status"] == "duplicate"

    sign_in(app, add_user(db))
    results = put(app, drill(**guest), drill(id="own"))
    assert [(r["id"], r["status"]) for r in results] == [("drill-1", "rejected"), ("own", "stored")]
    assert results[0]["activity"] is None
    assert [row["id"] for row in stored(app)] == ["own"]


def test_solves_from_two_devices_keep_both_reports(app, learner):
    put(app, solve(id="phone", occurred_at="2026-06-11T10:00:00Z", source="lesson-10"))
    put(app, solve(id="laptop"), drill())
    solves = stored(app, kind="solve")
    assert [row["id"] for row in solves] == ["phone", "laptop"]
    assert min(solves, key=lambda row: row["occurred_at"])["source"] == "lesson-9"


def test_reads_are_paged_newest_first(app, learner):
    put(app, *[drill(id=f"d{day}", occurred_at=f"2026-06-0{day}T12:00:00Z") for day in range(1, 6)])
    pages = [stored(app, skip=skip, limit=2) for skip in (0, 2, 4)]
    assert [row["id"] for page in pages for row in page] == ["d5", "d4", "d3", "d2", "d1"]


@pytest.mark.parametrize("invalid", [
    drill(drill_type=None),
    drill(outcome=None),
    drill(kind="page_view"),
    drill(id=""),
    drill(id="a b"),
    drill(occurred_at="2026-06-10T03:30:00"),
    drill(occurred_at="0001-01-01T00:00:00Z"),
    drill(lesson=2),
    {**drill(), "kind": "lesson"},
    {"id": "l", "kind": "lesson", "occurred_at": "2026-06-10T03:30:00Z", "lesson": 11},
    solve(source=None),
    solve(source="lesson-3"),
])
def test_invalid_activities_are_refused(app, learner, invalid):
    with pytest.raises(ValidationError):
        PracticeActivityCreate(**invalid)
    body = {"version": 1, "activities": [invalid]}
    assert call(app, "PUT", ACTIVITIES, json=body).status_code == 422
    assert stored(app) == []


def test_unknown_versions_and_large_batches_are_refused(app, learner):
    assert call(app, "PUT", ACTIVITIES, json={"version": 2, "activities": []}).status_code == 422
    too_many = [drill(id=f"d{i}") for i in range(101)]
    assert call(app, "PUT", ACTIVITIES, json={"version": 1, "activities": too_many}).status_code == 422


def test_activity_routes_need_a_signed_in_owner(app):
    assert call(app, "GET", ACTIVITIES).status_code in (401, 403)
    assert call(app, "PUT", ACTIVITIES, json={"version": 1, "activities": []}).status_code in (401, 403)


PAIRS = {
    "session_date": "2026-06-10T03:20:00Z", "drill_type": "FLASH_PAIRS", "pair_count": 8, "pairs": [],
    "timings": [2], "average_time": 2, "recall_accuracy": 75,
}
NOTATION = {
    "session_date": "2026-06-10T03:20:00Z", "drill_type": "EDGE_NOTATION_DRILL", "attempts": [],
    "total_pieces": 24, "correct_count": 18, "accuracy": 75, "average_time": 2,
}


@pytest.mark.parametrize("path, body, change", [
    ("/sessions", PAIRS, {"recall_accuracy": 10}),
    ("/notation-sessions", NOTATION, {"accuracy": 10}),
])
def test_a_retried_session_is_stored_once(app, db, learner, path, body, change):
    keyed = {**body, "client_session_id": "drill-1"}
    first = call(app, "POST", path, json=keyed)
    again = call(app, "POST", path, json={**keyed, **change})
    assert (first.status_code, again.status_code) == (201, 201)
    assert again.json() == first.json()
    assert first.json()["client_session_id"] == "drill-1"
    assert len(call(app, "GET", path).json()) == 1

    # Another learner may use the same ID, and older clients send none
    sign_in(app, add_user(db))
    assert call(app, "POST", path, json=keyed).json()["id"] != first.json()["id"]
    for _ in range(2):
        assert call(app, "POST", path, json=body).json()["client_session_id"] is None
    assert len(call(app, "GET", path).json()) == 3


@pytest.mark.parametrize("case", DATED_CASES, ids=lambda case: case["name"])
def test_shared_dated_practice(app, db, learner, case):
    expected = case["expected"]
    now, zone = parse(case["now"]), resolve_time_zone(case["timeZone"])
    recorded = [
        RecordedPractice(datetime.fromisoformat(entry["localDate"]).date(), parse(entry["occurredAt"]))
        for entry in case["recorded"]
    ]
    streak = calculate_streak(
        [parse(value) for value in case["sessions"]], now=now, zone=zone, recorded=recorded
    )
    assert (streak.current_streak, streak.best_streak) == (expected["currentStreak"], expected["bestStreak"])
    assert streak.days_since_last_session == expected["daysSinceLastSession"]
    assert streak.last_session_date == parse(expected["lastSession"])

    # The stored rows give the same answer
    db.add_all([
        PracticeActivity(
            user_id=learner.id, activity_id=f"a{index}", version=1, kind="drill", outcome="graded",
            occurred_at=entry.occurred_at, time_zone="UTC", is_time_zone_fallback=False,
            local_date=entry.local_date, drill_type="FLASH_PAIRS",
        )
        for index, entry in enumerate(recorded)
    ])
    db.add_all([
        SessionModel(user_id=learner.id, **{**PAIRS, "session_date": parse(value)}) for value in case["sessions"]
    ])
    db.commit()
    result = stats_repository.get_user_stats(db, learner.id, time_zone=case["timeZone"], now=now)
    assert result["current_streak"] == expected["currentStreak"]
    assert result["best_streak"] == expected["bestStreak"]
    assert result["days_since_last_session"] == expected["daysSinceLastSession"]
    assert result["total_sessions"] == len(case["sessions"])


def test_a_saved_session_uses_its_recorded_date_once(app, learner, db):
    """Started at 23:58 and graded at 00:02. Only the graded date counts."""
    put(app, drill(occurred_at="2026-06-10T00:02:00Z", time_zone="UTC", outcome="saved"))
    call(app, "POST", "/sessions", json={
        **PAIRS, "session_date": "2026-06-09T23:58:00Z", "client_session_id": "drill-1",
    })
    now = parse("2026-06-10T12:00:00Z")
    result = stats_repository.get_user_stats(db, learner.id, now=now)
    assert (result["best_streak"], result["total_sessions"]) == (1, 1)


def test_only_practice_counts_towards_a_streak(app, learner, db):
    now = parse("2026-06-10T12:00:00Z")

    def streak():
        return stats_repository.get_user_stats(db, learner.id, now=now)["current_streak"]

    put(
        app,
        drill(id="retry", kind="correction", outcome=None),
        {"id": "l", "kind": "lesson", "occurred_at": "2026-06-10T03:30:00Z", "time_zone": "UTC", "lesson": 3},
    )
    assert streak() == 0
    put(app, solve())
    assert streak() == 1
    put(app, drill(occurred_at="2026-06-09T12:00:00Z", outcome="discarded"))
    assert streak() == 2


def test_completed_lessons_without_a_date_stay_undated(app, learner, db):
    """Lesson numbers from older clients never become dated evidence."""
    db.add(CourseProgress(
        user_id=learner.id, course_version=3, started=True, completed_lessons=[1, 2, 9],
        last_visited_lesson=9, last_visited_at=datetime.now(timezone.utc) - timedelta(days=1),
    ))
    db.commit()
    progress = call(app, "GET", "/users/me/course-progress").json()
    assert progress["completed_lessons"] == [1, 2, 9]
    assert stored(app) == []
    assert call(app, "GET", "/stats").json()["current_streak"] == 0
