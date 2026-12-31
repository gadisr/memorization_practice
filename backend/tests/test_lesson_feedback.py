"""Exercise feedback API against a disposable DB, with authentication overridden."""
import asyncio
import csv
import io
import os
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import FastAPI, HTTPException
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from src.api.routes import lesson_feedback as routes
from src.core.auth import get_current_user, get_optional_user
from src.core.database import get_db
from src.core.config import settings
from src.models.lesson_feedback import LessonFeedback
from src.models.user import User
from src.schemas.lesson_feedback import FeedbackWrite
from src.repositories import lesson_feedback_repository as repo

@pytest.fixture
def database(tmp_path):
    engine = create_engine("sqlite:///" + str(tmp_path / "feedback.db"))
    User.__table__.create(engine)
    LessonFeedback.__table__.create(engine)
    db = sessionmaker(bind=engine)()
    yield db
    db.close()
    engine.dispose()


def test_validation():
    for invalid in [
        {"rating": True}, {"rating": 6}, {"comment": " "}, {"comment": "🙂"*301},
        {"comment": "\0"}, {"rating": 5, "reasons": ["visuals"]},
        {"rating": 2, "reasons": ["visuals","visuals"]}, {"rating": 2, "user_id": "x"}
    ]:
        with pytest.raises(ValidationError):
            FeedbackWrite(version=1, expected_revision=0, **invalid)
    assert FeedbackWrite(version=1, expected_revision=0, comment=" 🙂 ").comment == "🙂"

def body(rev=0, rating=2, comment=None, reasons=()):
    return FeedbackWrite(version=2, expected_revision=rev, rating=rating, comment=comment, reasons=list(reasons))

def test_idempotency_isolation_edit_and_conflict(database):
    db = database
    a = repo.save(db, "how-it-works", body(), None, "a")
    assert a["response"]["revision"] == 1
    assert not repo.save(db, "how-it-works", body(), None, "a")["changed"]
    assert repo.owned(db, "how-it-works", 2, None, "b") is None
    assert repo.owned(db, "letters", 2, None, "a") is None
    with pytest.raises(HTTPException) as exc:
        repo.save(db, "how-it-works", body(rating=4), None, "a")
    assert exc.value.status_code == 409
    edited = repo.save(db, "how-it-works", body(1, 2, "help", ["visuals"]), None, "a")
    assert edited["response"]["revision"] == 2
    assert edited["response"]["comment"] == "help"
    repo.save(db, "how-it-works", body(2, 5), None, "a")
    assert repo.owned(db, "how-it-works", 2, None, "a").reasons == []


def test_review_summary_export_and_auth(database, monkeypatch):
    db = database
    repo.save(db, "how-it-works", body(comment='  =1+2\n"example"', reasons=["visuals","examples"]), None, "a")
    repo.save(db, "how-it-works", body(rating=5), None, "b")
    repo.save(db, "how-it-works", body(rating=None, comment="only text"), None, "c")
    repo.save(db, "letters", body(), None, "d")
    from starlette.responses import Response
    f = routes.Filters(lesson="how-it-works")
    s = routes.summary(Response(), f, db)["lessons"][0]
    assert (s["total"], s["rating_count"], s["average"], s["low_rating_share"], s["comments"]) == (3,2,3.5,.5,2)
    result = routes.review_list(Response(), f, None, 2, db)
    assert len(result["rows"]) == 2 and result["next_cursor"]
    assert len(routes.review_list(Response(), f, result["next_cursor"], 2, db)["rows"]) == 1
    assert routes.safe_csv("  =1+2") == "'  =1+2"
    monkeypatch.setattr(settings, "LESSON_FEEDBACK_REVIEWER_UIDS", "allowed")
    with pytest.raises(HTTPException):
        asyncio.run(routes.reviewer(SimpleNamespace(firebase_uid="denied")))
    asyncio.run(routes.reviewer(SimpleNamespace(firebase_uid="allowed")))


def test_guest_and_account_routes(database, monkeypatch):
    # FastAPI's actual router and HTTP cookie semantics, when httpx is installed.
    httpx = pytest.importorskip("httpx")
    app = FastAPI()
    app.include_router(routes.router, prefix="/api/v1")
    app.dependency_overrides[get_db] = lambda: database
    app.dependency_overrides[routes.feedback_user] = lambda: None
    async def exercise():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as a, httpx.AsyncClient(transport=transport, base_url="http://testserver") as b:
            path = "/api/v1/lessons/how-it-works/feedback"
            payload = body().model_dump()
            assert (await a.put(path, json=payload)).status_code == 428
            assert (await a.post("/api/v1/lessons/feedback/guest-session")).status_code == 200
            assert (await a.put(path, json=payload)).status_code == 200
            assert (await a.get(path+"/me?version=2")).json()["response"]["rating"] == 2
            assert (await b.get(path+"/me?version=2")).json()["response"] is None
            assert (await a.get("/api/v1/admin/lesson-feedback")).status_code == 401
            assert (await a.delete(path+"?version=2",headers={"If-Match":"1"})).status_code == 204
            assert (await a.get(path+"/me?version=2")).json()["response"] is None
    asyncio.run(exercise())


def test_reviewer_http_and_csv(database, monkeypatch):
    httpx = pytest.importorskip("httpx")
    repo.save(database, "how-it-works", body(comment='=1+1\n"quote"', reasons=["visuals"]), None, "a")
    repo.save(database, "letters", body(rating=4), None, "b")
    app = FastAPI()
    app.include_router(routes.router, prefix="/api/v1")
    app.dependency_overrides[get_db] = lambda: database
    monkeypatch.setattr(routes, "SessionLocal", sessionmaker(bind=database.bind))
    monkeypatch.setattr(settings, "LESSON_FEEDBACK_REVIEWER_UIDS", "allowed")
    actor = SimpleNamespace(firebase_uid="denied")
    app.dependency_overrides[routes.feedback_user] = lambda: actor
    async def exercise():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://testserver") as client:
            base = "/api/v1/admin/lesson-feedback"
            for endpoint in ["", "/summary", "/export.csv"]:
                assert (await client.get(base+endpoint)).status_code == 403
            actor.firebase_uid = "allowed"
            response = await client.get(base+"/export.csv?lesson=how-it-works")
            assert response.status_code == 200 and response.headers["cache-control"] == "no-store"
            result = list(csv.DictReader(io.StringIO(response.text)))
            assert len(result) == 1 and result[0]["comment"] == "'=1+1\n\"quote\""
            assert result[0]["reasons"] == "visuals"
            assert "guest_digest" not in result[0] and "user_id" not in result[0]
    asyncio.run(exercise())

def test_historical_feedback_version(database):
    old = body().model_copy(update={"version": 1})
    repo.save(database, "how-it-works", old, None, "a")
    repo.save(database, "how-it-works", body(rating=5), None, "a")
    assert repo.owned(database, "how-it-works", 1, None, "a").rating == 2
    assert repo.owned(database, "how-it-works", 2, None, "a").rating == 5
    with pytest.raises(HTTPException) as exc:
        routes.validate_lesson("how-it-works", 1)
    assert exc.value.status_code == 409
    from starlette.responses import Response
    current = routes.summary(Response(), routes.Filters(lesson="how-it-works"), database)["lessons"][0]
    all_rows = routes.summary(Response(), routes.Filters(lesson="how-it-works", version="all"), database)["lessons"][0]
    assert current["total"] == 1 and all_rows["total"] == 2
