"""Daily plans, tracing evidence, coaching switch and paged history through the real routes."""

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

from src.api.routes import coaching, measurement, users
from src.core.auth import get_current_user, get_optional_user
from src.core.config import settings
from src.core.database import Base, get_db
from src.models.daily_plan import DailyPlan
from src.models.measurement_event import MeasurementEvent, MeasurementGuestBinding, MeasurementOptOut
from src.models.tracing_result import TracingResult
from src.models.user import User
from src.repositories.daily_plan_repository import get_plan, save_plan
from src.schemas.daily_plan import DailyPlanPayload
from src.services.coaching import coaching_enabled
from src.services.daily_plan import snapshot_plan
from src.services.skill_checks import evaluate_skill_checks

PLANS = "/users/me/daily-plans"
TRACES = "/users/me/tracing-results"
COACHING = "/users/me/coaching"
PUBLIC_COACHING = "/coaching"
EVENTS = "/measurement/events"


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
            DailyPlan.__table__,
            TracingResult.__table__,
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
    application.include_router(coaching.router)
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


def plan_payload(**overrides):
    return {
        "plan_id": "plan-2026-06-10",
        "local_date": "2026-06-10",
        "time_zone": "America/New_York",
        "version": 1,
        "budget": "standard",
        "minutes": 8,
        "reason": "You missed two edge stickers yesterday.",
        "steps": [
            {
                "id": "review-edges",
                "kind": "review",
                "label": "Review eight edge stickers",
                "minutes": 2,
                "href": "/drill?review=edge",
                "status": "pending",
            }
        ],
        **overrides,
    }


def test_skill_checks_stay_unknown_without_coverage():
    checks = evaluate_skill_checks(
        {
            "notation_sessions": [],
            "sessions": [],
            "tracing_results": [],
            "skill_evidence": [],
        }
    )
    assert [check["id"] for check in checks] == [
        "letters",
        "edge-tracing",
        "corner-tracing",
        "memorization",
        "execution",
        "parity",
    ]
    assert all(check["status"] == "unknown" for check in checks)
    assert all(check["next_step"] for check in checks)


def test_snapshot_is_stable_for_one_date():
    first = snapshot_plan(plan_payload(), existing=None)
    second = snapshot_plan(plan_payload(reason="A later rewrite"), existing=first)
    assert second["plan_id"] == first["plan_id"]
    assert second["reason"] == first["reason"]
    assert second["steps"][0]["id"] == "review-edges"


def test_daily_plan_round_trip_and_owner_isolation(app, db, learner):
    stored = call(app, "PUT", PLANS, json={"version": 1, "plan": plan_payload()})
    assert stored.status_code == 200, stored.text
    body = stored.json()
    assert body["plan"]["plan_id"] == "plan-2026-06-10"
    again = call(app, "PUT", PLANS, json={"version": 1, "plan": plan_payload(reason="Rewrite")})
    assert again.json()["plan"]["reason"] == "You missed two edge stickers yesterday."
    listed = call(app, "GET", PLANS, params={"local_date": "2026-06-10"})
    assert listed.status_code == 200
    assert listed.json()["plan"]["plan_id"] == "plan-2026-06-10"

    other = add_user(db)
    sign_in(app, other)
    missing = call(app, "GET", PLANS, params={"local_date": "2026-06-10"})
    assert missing.status_code == 200
    assert missing.json()["plan"] is None
    sign_in(app, learner)
    still = call(app, "GET", PLANS, params={"local_date": "2026-06-10"})
    assert still.json()["plan"]["plan_id"] == "plan-2026-06-10"


def test_completed_steps_stay_immutable(app, learner):
    call(app, "PUT", PLANS, json={"version": 1, "plan": plan_payload()})
    progressed = plan_payload()
    progressed["steps"][0]["status"] = "completed"
    progressed["steps"][0]["activity_id"] = "activity-1"
    saved = call(app, "PUT", PLANS, json={"version": 1, "plan": progressed})
    assert saved.json()["plan"]["steps"][0]["status"] == "completed"
    rewritten = plan_payload()
    rewritten["steps"][0]["status"] = "pending"
    kept = call(app, "PUT", PLANS, json={"version": 1, "plan": rewritten})
    assert kept.json()["plan"]["steps"][0]["status"] == "completed"
    assert kept.json()["plan"]["steps"][0]["activity_id"] == "activity-1"


def test_tracing_results_are_owner_scoped(app, db, learner):
    payload = {
        "version": 1,
        "results": [
            {
                "id": "trace-1",
                "drill_type": "EDGE_TRACING_DRILL",
                "scramble": "R U R'",
                "is_correct": True,
                "is_correction": False,
                "occurred_at": "2026-06-10T16:00:00Z",
                "time_zone": "America/New_York",
            }
        ],
    }
    stored = call(app, "PUT", TRACES, json=payload)
    assert stored.status_code == 200, stored.text
    assert stored.json()["results"][0]["status"] == "stored"
    listed = call(app, "GET", TRACES)
    assert listed.json()["results"][0]["id"] == "trace-1"
    other = add_user(db)
    sign_in(app, other)
    assert call(app, "GET", TRACES).json()["results"] == []


def test_coaching_respects_configured_origins():
    """Exercise the actual app without starting Firebase or a database."""
    from src.main import app as application

    async def read(origin: str) -> httpx.Response:
        transport = httpx.ASGITransport(app=application)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            return await client.get(settings.API_V1_PREFIX + PUBLIC_COACHING, headers={"Origin": origin})

    origins = settings.ALLOWED_ORIGINS
    allowed = asyncio.run(read(origins[0]))
    assert allowed.status_code == 200
    assert allowed.headers.get("access-control-allow-origin") == origins[0]
    for host in ("127.0.0.1", "localhost", "example.invalid"):
        candidates = (f"http://{host}:{port}" for port in range(60932, 65536))
        origin = next(url for url in candidates if url not in origins)
        blocked = asyncio.run(read(origin))
        assert blocked.status_code == 200
        assert "access-control-allow-origin" not in blocked.headers


def test_coaching_switch_ignores_mail_keys(app, learner, monkeypatch):
    monkeypatch.setattr(settings, "RESEND_API_KEY", None)
    monkeypatch.setattr(settings, "BREVO_API_KEY", None)
    monkeypatch.setattr(settings, "COACHING_ENABLED", True)
    assert coaching_enabled() is True
    public = call(app, "GET", PUBLIC_COACHING)
    assert public.status_code == 200
    assert public.json()["enabled"] is True
    current = call(app, "GET", COACHING)
    assert current.json()["enabled"] is True
    turned = call(app, "PUT", COACHING, json={"enabled": False})
    assert turned.status_code == 200
    assert turned.json()["enabled"] is False
    restored = call(app, "PUT", COACHING, json={"enabled": True})
    assert restored.json()["enabled"] is True
    monkeypatch.setattr(settings, "COACHING_ENABLED", False)
    assert coaching_enabled() is False
    assert call(app, "GET", PUBLIC_COACHING).json()["enabled"] is False


def test_plan_events_accept_shown_started_and_finished(app, learner):
    events = []
    for kind, suffix in (
        ("plan_exposure", "shown"),
        ("plan_started", "started"),
        ("plan_finished", "finished"),
    ):
        events.append(
            {
                "event_id": f"plan-2026-06-10-{suffix}",
                "kind": kind,
                "learner_key": "learnerkey01",
                "occurred_at": "2026-06-10T16:00:00Z",
                "time_zone": "America/New_York",
                "source_category": "account",
                "plan_id": "plan-2026-06-10",
            }
        )
    stored = call(app, "POST", EVENTS, json={"version": 1, "events": events})
    assert stored.status_code == 200, stored.text
    assert [row["status"] for row in stored.json()["results"]] == ["stored", "stored", "stored"]
    replay = call(app, "POST", EVENTS, json={"version": 1, "events": events})
    assert [row["status"] for row in replay.json()["results"]] == ["duplicate", "duplicate", "duplicate"]


@pytest.mark.skipif(not os.environ.get("TEST_DATABASE_URL"), reason="TEST_DATABASE_URL not set")
def test_postgres_plan_survives_round_trip():
    url = os.environ["TEST_DATABASE_URL"]
    engine = create_engine(url)
    Base.metadata.create_all(engine, tables=[User.__table__, DailyPlan.__table__])
    session = sessionmaker(bind=engine)()
    user = User(id=uuid4(), firebase_uid=uuid4().hex, email=f"{uuid4().hex}@example.com")
    session.add(user)
    session.commit()
    stored = save_plan(
        session,
        user.id,
        DailyPlanPayload(
            plan_id="plan-pg-1",
            local_date=date(2026, 6, 10),
            time_zone="America/New_York",
            version=1,
            budget="standard",
            minutes=8,
            reason="You missed two edge stickers yesterday.",
            steps=[
                {
                    "id": "review-edges",
                    "kind": "review",
                    "label": "Review eight edge stickers",
                    "minutes": 2,
                    "href": "/drill?review=edge",
                    "status": "pending",
                }
            ],
        ),
    )
    assert stored["plan_id"] == "plan-pg-1"
    assert get_plan(session, user.id, date(2026, 6, 10))["plan_id"] == "plan-pg-1"
    session.close()
    engine.dispose()
