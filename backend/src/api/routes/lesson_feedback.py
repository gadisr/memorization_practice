"""Lesson ratings, guest ownership, and private review."""
import base64
import csv
import hashlib
import io
import secrets
from datetime import datetime
from uuid import UUID
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import StreamingResponse, JSONResponse
from fastapi.exceptions import RequestValidationError
from fastapi.routing import APIRoute
from ...core.database import SessionLocal
from sqlalchemy import and_, or_
from sqlalchemy.orm import Session
from ...core.auth import get_current_user, optional_security
from firebase_admin import auth as firebase_auth
from ...core.config import settings
from ...core.database import get_db
from ...core.rate_limit import check_rate_limit
from ...models.lesson_feedback import LessonFeedback as Row
from ...schemas.lesson_feedback import FeedbackWrite, LESSONS, Reason
from ...repositories import lesson_feedback_repository as repo

class PrivateFeedbackRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()
        async def private_handler(request):
            try:
                response = await handler(request)
            except RequestValidationError:
                response = JSONResponse({"detail": "Invalid feedback request"}, status_code=422)
            except HTTPException as error:
                response = JSONResponse({"detail": error.detail}, status_code=error.status_code, headers=error.headers)
            response.headers["Cache-Control"] = "no-store"
            return response
        return private_handler


router = APIRouter(tags=["lesson feedback"], route_class=PrivateFeedbackRoute)
COOKIE = "bld_lesson_feedback"


def no_cache(response: Response):
    response.headers["Cache-Control"] = "no-store"


def check_origin(request: Request):
    origin = request.headers.get("origin")
    if origin and origin not in settings.ALLOWED_ORIGINS:
        raise HTTPException(403, "Origin not allowed")
    if request.headers.get("sec-fetch-site") == "cross-site":
        raise HTTPException(403, "Origin not allowed")


def validate_lesson(slug, version):
    if slug not in LESSONS:
        raise HTTPException(404, "Unknown lesson")
    if LESSONS[slug][1] != version:
        raise HTTPException(409, "Lesson changed. Refresh the page.")


def guest_digest(request):
    token = request.cookies.get(COOKIE, "")
    if len(token) == 43 and all(c.isascii() and (c.isalnum() or c in "-_") for c in token):
        return hashlib.sha256(token.encode()).hexdigest()
    return None


async def feedback_user(request: Request, credentials=Depends(optional_security), db: Session=Depends(get_db)):
    if credentials is None:
        if request.headers.get("authorization"):
            raise HTTPException(401, "Invalid authorization")
        return None
    try:
        return await get_current_user(credentials, db)
    except (ValueError, firebase_auth.InvalidIdTokenError, firebase_auth.ExpiredIdTokenError, firebase_auth.RevokedIdTokenError):
        raise HTTPException(401, "Invalid authorization")


async def owner(request: Request, user=Depends(feedback_user)):
    if request.headers.get("authorization") and user is None:
        raise HTTPException(401, "Invalid authorization")
    return (user.id, None) if user else (None, guest_digest(request))


@router.post("/lessons/feedback/guest-session", dependencies=[Depends(check_origin)])
def guest_session(request: Request, response: Response):
    no_cache(response)
    if not guest_digest(request):
        check_rate_limit(request, key_prefix="lesson-feedback-bootstrap", max_hits=120, window_seconds=3600)
        response.set_cookie(COOKIE, secrets.token_urlsafe(32), httponly=True,
                            secure=request.url.scheme == "https" or request.headers.get("host", "").split(":")[0] in
                            {"blindfoldcubing.com", "www.blindfoldcubing.com", "staging.blindfoldcubing.com"},
                            samesite="lax", path="/api/v1/lessons", max_age=365*86400)
    return {"ok": True}


@router.get("/lessons/{slug}/feedback/me")
def mine(slug: str, version: int, response: Response, identity=Depends(owner), db: Session=Depends(get_db)):
    no_cache(response)
    validate_lesson(slug, version)
    row = repo.owned(db, slug, version, *identity)
    return {"response": repo.serialize(row) if row else None}


@router.put("/lessons/{slug}/feedback", dependencies=[Depends(check_origin)])
def put(slug: str, body: FeedbackWrite, request: Request, response: Response, identity=Depends(owner), db: Session=Depends(get_db)):
    no_cache(response)
    validate_lesson(slug, body.version)
    if not any(identity):
        raise HTTPException(428, "Enable cookies to save feedback")
    check_rate_limit(request, key_prefix="lesson-feedback-write", max_hits=600, window_seconds=3600)
    if any(identity):
        check_rate_limit(request, key_prefix="lesson-feedback-owner", max_hits=100, window_seconds=3600, actor=str(identity[0] or identity[1]))
    return repo.save(db, slug, body, *identity)


@router.delete("/lessons/{slug}/feedback", dependencies=[Depends(check_origin)])
def remove(slug: str, version: int, request: Request, identity=Depends(owner), db: Session=Depends(get_db)):
    validate_lesson(slug, version)
    check_rate_limit(request, key_prefix="lesson-feedback-write", max_hits=600, window_seconds=3600)
    if any(identity):
        check_rate_limit(request, key_prefix="lesson-feedback-owner", max_hits=100, window_seconds=3600, actor=str(identity[0] or identity[1]))
    row = repo.owned(db, slug, version, *identity, lock=True)
    if row:
        if request.headers.get("if-match") != str(row.revision):
            raise HTTPException(409, "Feedback changed. Reload before removing.")
        db.delete(row)
        db.commit()
    return Response(status_code=204, headers={"Cache-Control": "no-store"})


async def reviewer(user=Depends(feedback_user)):
    if user is None:
        raise HTTPException(401, "Sign in required")
    if user.firebase_uid not in {uid.strip() for uid in settings.LESSON_FEEDBACK_REVIEWER_UIDS.split(",") if uid.strip()}:
        raise HTTPException(403, "Reviewer access required")


class Filters:
    def __init__(self, lesson: str | None = None, version: str = "current",
                 rating: Literal["1", "2", "3", "4", "5", "unrated"] | None = None,
                 comment_present: bool | None = None, reason: Reason | None = None,
                 from_date: datetime | None = None, to_date: datetime | None = None):
        if lesson and lesson not in LESSONS or version not in {"current", "all"} and not (version.isascii() and version.isdecimal() and 0 < len(version) <= 6 and int(version) > 0):
            raise HTTPException(422, "Invalid lesson or version")
        if any(d and d.tzinfo is None for d in (from_date, to_date)) or from_date and to_date and from_date >= to_date:
            raise HTTPException(422, "Use a valid UTC date range")
        self.lesson, self.version, self.rating = lesson, version, rating
        self.comment_present, self.reason, self.from_date, self.to_date = comment_present, reason, from_date, to_date


@router.get("/admin/lesson-feedback", dependencies=[Depends(reviewer)])
def review_list(response: Response, f: Filters=Depends(), cursor: str | None=Query(None, max_length=256),
                limit: int=Query(50, ge=1, le=100), db: Session=Depends(get_db)):
    no_cache(response)
    q = repo.filtered(db, f)
    if cursor:
        try:
            timestamp, row_id = base64.urlsafe_b64decode(cursor.encode()).decode().split("|")
            stamp, id_ = datetime.fromisoformat(timestamp), UUID(row_id)
        except Exception:
            raise HTTPException(422, "Invalid cursor")
        q = q.filter(or_(Row.updated_at < stamp, and_(Row.updated_at == stamp, Row.id < id_)))
    rows = q.order_by(Row.updated_at.desc(), Row.id.desc()).limit(limit + 1).all()
    next_cursor = None
    if len(rows) > limit:
        rows = rows[:limit]
        next_cursor = base64.urlsafe_b64encode(f"{rows[-1].updated_at.isoformat()}|{rows[-1].id}".encode()).decode()
    return {"rows": [repo.reviewer_row(row) for row in rows], "next_cursor": next_cursor}


@router.get("/admin/lesson-feedback/summary", dependencies=[Depends(reviewer)])
def summary(response: Response, f: Filters=Depends(), db: Session=Depends(get_db)):
    no_cache(response)
    by_lesson = {slug: {"lesson_id": slug, "title": title, "total": 0, "ratings": [0]*5,
                         "comments": 0, "reasons": {}} for slug, (title, _) in LESSONS.items() if not f.lesson or f.lesson == slug}
    for row in repo.filtered(db, f).yield_per(500):
        item = by_lesson[row.lesson_id]
        item["total"] += 1
        item["comments"] += bool(row.comment)
        if row.rating:
            item["ratings"][row.rating - 1] += 1
        for reason in row.reasons:
            item["reasons"][reason] = item["reasons"].get(reason, 0) + 1
    for item in by_lesson.values():
        n = sum(item["ratings"])
        item["rating_count"] = n
        item["average"] = sum((i+1)*v for i, v in enumerate(item["ratings"])) / n if n else None
        item["low_rating_share"] = sum(item["ratings"][:3]) / n if n else None
    return {"lessons": list(by_lesson.values())}


def safe_csv(value):
    value = str(value) if value is not None else ""
    if value.startswith(("\t", "\r", "\n")) or value.lstrip().startswith(("=", "+", "-", "@")):
        return "'" + value
    return value


@router.get("/admin/lesson-feedback/export.csv", dependencies=[Depends(reviewer)])
def export(f: Filters=Depends()):
    def generate():
        buf = io.StringIO()
        writer = csv.writer(buf, quoting=csv.QUOTE_ALL)
        writer.writerow(["lesson_id", "lesson_title", "lesson_version", "rating", "reasons", "comment", "created_at_utc", "updated_at_utc"])
        yield buf.getvalue()
        with SessionLocal() as db:
            for row in repo.filtered(db, f).order_by(Row.updated_at.desc(), Row.id.desc()).yield_per(500):
                buf.seek(0); buf.truncate(0)
                writer.writerow(map(safe_csv, [row.lesson_id, LESSONS[row.lesson_id][0], row.lesson_version,
                                                row.rating, "|".join(row.reasons), row.comment,
                                                row.created_at.isoformat(), row.updated_at.isoformat()]))
                yield buf.getvalue()
    return StreamingResponse(generate(), media_type="text/csv", headers={"Cache-Control": "no-store",
                              "Content-Disposition": "attachment; filename=lesson-feedback.csv"})
