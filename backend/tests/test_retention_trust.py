"""Streak dates, comparable speeds and withheld population comparisons."""

import asyncio
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import create_engine
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from src.api.routes import stats as stats_routes
from src.core.auth import get_current_user
from src.core.database import Base, get_db
from src.models.practice_activity import PracticeActivity
from src.models.session import NotationSession, Session as SessionModel
from src.models.user import User
from src.repositories import stats_repository
from src.schemas.stats import PopulationStatsResponse
from src.services.local_dates import calculate_streak, resolve_time_zone
from src.services.population_cohort import (
    COHORT_WINDOW_DAYS,
    MIN_COHORT_LEARNERS,
    CohortConfiguration,
    CohortSample,
    build_cohort,
    quantile,
    share_at_or_better,
)

FIXTURE = Path(__file__).resolve().parents[2] / "src/tests/fixtures/local-date-streaks.json"
STREAK_CASES = json.loads(FIXTURE.read_text())["cases"]
NOW = datetime(2026, 6, 10, 14, tzinfo=timezone.utc)
FULL_EDGES = CohortConfiguration(drill_type="EDGE_NOTATION_DRILL", size=24, mode="full")


@compiles(JSONB, "sqlite")
def _jsonb_as_json(_type, _compiler, **_kwargs):
    """Lets the real models and queries run in memory."""
    return "JSON"


@pytest.fixture
def db():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    tables = [User.__table__, SessionModel.__table__, NotationSession.__table__, PracticeActivity.__table__]
    Base.metadata.create_all(engine, tables=tables)
    session = sessionmaker(bind=engine)()
    yield session
    session.close()
    engine.dispose()


@pytest.fixture
def app(db):
    application = FastAPI()
    application.include_router(stats_routes.router)
    application.dependency_overrides[get_db] = lambda: db
    return application


def get(app, path, **params):
    """Request the real route in process."""
    async def request():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            return await client.get(path, params=params)

    return asyncio.run(request())


def parse(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00")) if value else None


def add_user(db):
    user = User(id=uuid4(), firebase_uid=uuid4().hex, email=f"{uuid4().hex}@example.com")
    db.add(user)
    db.commit()
    return user


def pair_session(user, **overrides):
    values = {
        "session_date": NOW, "drill_type": "FLASH_PAIRS", "pair_count": 8, "pairs": [],
        "timings": [], "average_time": 2, "recall_accuracy": 75,
    }
    return SessionModel(user_id=user.id, **{**values, **overrides})


def notation_session(user, **overrides):
    values = {
        "session_date": NOW, "drill_type": "EDGE_NOTATION_DRILL", "attempts": [],
        "total_pieces": 24, "correct_count": 18, "average_time": 2, "accuracy": 75,
    }
    return NotationSession(user_id=user.id, **{**values, **overrides})


def save(db, *rows):
    db.add_all(rows)
    db.commit()


@pytest.mark.parametrize("case", STREAK_CASES, ids=lambda case: case["name"])
def test_shared_streak_dates(db, case):
    expected = case["expected"]
    zone = resolve_time_zone(case["timeZone"])
    assert zone.key == expected["timeZone"]

    instants = [parse(value) for value in case["sessions"]]
    streak = calculate_streak(reversed(instants), now=parse(case["now"]), zone=zone)
    assert streak.current_streak == expected["currentStreak"]
    assert streak.best_streak == expected["bestStreak"]
    assert streak.days_since_last_session == expected["daysSinceLastSession"]
    assert streak.last_session_date == parse(expected["lastSession"])

    # The stored sessions, split over both tables, give the same answer
    user = add_user(db)
    save(db, *[
        (pair_session if index % 2 == 0 else notation_session)(user, session_date=instant)
        for index, instant in enumerate(instants)
    ])
    stats = stats_repository.get_user_stats(
        db, user.id, time_zone=case["timeZone"], now=parse(case["now"])
    )
    assert stats["current_streak"] == expected["currentStreak"]
    assert stats["best_streak"] == expected["bestStreak"]
    assert stats["days_since_last_session"] == expected["daysSinceLastSession"]
    assert stats["streak_timezone"] == expected["timeZone"]
    assert stats["total_sessions"] == len(instants)


@pytest.mark.parametrize("name", [None, "", "America", "../../etc/passwd", "/etc/passwd", "x" * 5000, "a\0b"])
def test_unusable_zone_names_fall_back_to_utc(name):
    assert resolve_time_zone(name).key == "UTC"


def test_user_stats_route_ends_old_streaks_and_accepts_old_clients(db, app):
    user = add_user(db)
    app.dependency_overrides[get_current_user] = lambda: user
    today = datetime.now(timezone.utc)
    save(db, *[pair_session(user, session_date=today - timedelta(days=days)) for days in (7, 8, 9)])

    body = get(app, "/stats").json()
    assert body["current_streak"] == 0
    assert body["best_streak"] == 3
    assert body["days_since_last_session"] == 7
    assert body["total_sessions"] == 3
    assert body["streak_timezone"] == "UTC"

    assert get(app, "/stats", timezone="Asia/Tokyo").json()["streak_timezone"] == "Asia/Tokyo"
    invalid = get(app, "/stats", timezone="not a zone")
    assert invalid.status_code == 200
    assert invalid.json()["streak_timezone"] == "UTC"


def test_untimed_and_short_sets_have_no_speed_record(db):
    user = add_user(db)
    save(
        db,
        pair_session(user, average_time=4),
        pair_session(user, average_time=2),
        pair_session(user, average_time=0),
        notation_session(user, average_time=3),
        notation_session(user, average_time=0.5, total_pieces=5),
        notation_session(user, average_time=0.5, total_pieces=5, drill_type="CORNER_NOTATION_DRILL"),
    )

    stats = stats_repository.get_user_stats(db, user.id)
    assert stats["total_sessions"] == 6
    assert stats["best_speed"] == 2
    assert stats["avg_speed"] == 3
    drills = {drill["drill_type"]: drill for drill in stats["drill_stats"]}
    assert drills["FLASH_PAIRS"]["best_speed"] == 2
    assert drills["EDGE_NOTATION_DRILL"]["session_count"] == 2
    assert drills["EDGE_NOTATION_DRILL"]["best_speed"] == 3
    assert drills["EDGE_NOTATION_DRILL"]["avg_speed"] == 3
    assert drills["CORNER_NOTATION_DRILL"]["best_speed"] == 0


def assert_comparisons_withheld(body):
    assert body["comparison_status"] == "unavailable"
    assert body["percentiles"] == {}
    assert body["improvement_benchmarks"] == []
    assert body["drill_popularity"] == {}
    assert body["avg_accuracy"] == body["avg_speed"] == body["avg_quality"] == 0
    assert "improve" not in json.dumps(body).replace("improvement_benchmarks", "")


@pytest.mark.parametrize("learners, sessions_each", [(0, 0), (1, 60), (3, 1), (40, 2)])
def test_population_route_reports_only_the_true_count(db, app, learners, sessions_each):
    """No accounts, one prolific account, low membership and many learners."""
    for _ in range(learners):
        user = add_user(db)
        save(db, *[pair_session(user, vividness=5) for _ in range(sessions_each)])
        save(db, notation_session(user))

    response = get(app, "/stats/population")
    assert response.status_code == 200
    assert response.json()["completed_session_count"] == learners * (sessions_each + 1)
    assert_comparisons_withheld(response.json())


def test_population_response_keeps_every_legacy_field(app):
    body = get(app, "/stats/population").json()
    legacy = {
        "avg_accuracy": float, "avg_speed": float, "avg_quality": float, "percentiles": dict,
        "improvement_benchmarks": list, "drill_popularity": dict, "completed_session_count": int,
    }
    for field, kind in legacy.items():
        assert isinstance(body[field], kind), field

    # A payload from the previous version still validates
    band = {"p25": 1, "p50": 2, "p75": 3, "p90": 4}
    old = PopulationStatsResponse(
        avg_accuracy=80, avg_speed=2, avg_quality=3,
        percentiles={"accuracy": band, "speed": band, "quality": band},
        improvement_benchmarks=[], drill_popularity={"FLASH_PAIRS": 1}, completed_session_count=9,
    )
    assert old.comparison_status == "unavailable"


def sample(learner, value, **overrides):
    values = {
        "learner_id": learner, "configuration": FULL_EDGES, "value": value,
        "occurred_at": NOW - timedelta(days=1),
    }
    return CohortSample(**{**values, **overrides})


def cohort(samples):
    return build_cohort(samples, configuration=FULL_EDGES, as_of=NOW)


def test_cohort_needs_thirty_distinct_learners():
    assert (MIN_COHORT_LEARNERS, COHORT_WINDOW_DAYS) == (30, 28)
    samples = [sample(f"learner-{i}", i + 1) for i in range(30)]
    assert cohort(samples) == tuple(float(i + 1) for i in range(30))
    assert cohort(samples[:29]) is None
    assert cohort([]) is None
    assert cohort([sample("prolific", 1) for _ in range(500)] + samples[:28]) is None


@pytest.mark.parametrize("overrides", [
    {"configuration": CohortConfiguration("CORNER_NOTATION_DRILL", 24, "full")},
    {"configuration": CohortConfiguration("EDGE_NOTATION_DRILL", 5, "short")},
    {"configuration": CohortConfiguration("EDGE_NOTATION_DRILL", 24, "untimed")},
    {"configuration": CohortConfiguration("EDGE_NOTATION_DRILL", 24, "retry")},
    {"occurred_at": NOW - timedelta(days=28, seconds=1)},
    {"occurred_at": NOW + timedelta(seconds=1)},
])
def test_unlike_or_old_sessions_do_not_fill_a_cohort(overrides):
    samples = [sample(f"learner-{i}", 2) for i in range(29)]
    assert cohort(samples + [sample("learner-29", 2, **overrides)]) is None
    assert cohort(samples + [sample("learner-29", 2)]) is not None


def test_one_prolific_account_counts_once():
    others = [sample(f"learner-{i}", 10) for i in range(29)]
    values = cohort(others + [sample("prolific", 1) for _ in range(500)])
    assert values == (1.0,) + (10.0,) * 29
    assert quantile(values, 0.5) == 10


def test_fast_times_are_the_lower_tail():
    times = tuple(float(value) for value in range(1, 101))
    assert quantile(times, 0) == 1
    assert quantile(times, 0.10) == pytest.approx(10.9)
    assert quantile(times, 0.90) == pytest.approx(90.1)
    assert quantile(times, 1) == 100

    fast = share_at_or_better(times, 5, lower_is_better=True)
    slow = share_at_or_better(times, 95, lower_is_better=True)
    assert (fast, slow) == (0.05, 0.95)
    assert share_at_or_better(times, 95, lower_is_better=False) == pytest.approx(0.06)


def test_tied_learners_share_the_same_place():
    assert share_at_or_better((2.0,) * 30, 2, lower_is_better=True) == 1
    assert share_at_or_better((1.0, 2.0, 2.0, 3.0), 2, lower_is_better=True) == 0.75
