"""Atomic, owner-scoped updates and reviewer queries."""
from datetime import datetime, timezone
from sqlalchemy import and_, or_, select
from sqlalchemy.exc import IntegrityError
from fastapi import HTTPException
from ..models.lesson_feedback import LessonFeedback as Row
from ..schemas.lesson_feedback import LESSONS


def owned(db, slug, version, user_id, guest_digest, lock=False):
    q = db.query(Row).filter(Row.lesson_id == slug, Row.lesson_version == version)
    q = q.filter(Row.user_id == user_id) if user_id else q.filter(Row.guest_digest == guest_digest, Row.user_id.is_(None))
    if not user_id and not guest_digest:
        return None
    return (q.with_for_update() if lock else q).one_or_none()


def serialize(row):
    return {"rating": row.rating, "comment": row.comment, "reasons": row.reasons,
            "revision": row.revision, "version": row.lesson_version}


def save(db, slug, body, user_id, guest_digest):
    values = {"rating": body.rating, "comment": body.comment, "reasons": sorted(body.reasons)}
    row = owned(db, slug, body.version, user_id, guest_digest, True)
    if row and all(getattr(row, k) == v for k, v in values.items()):
        return {"response": serialize(row), "changed": False}
    if body.expected_revision != (row.revision if row else 0):
        raise HTTPException(409, "Feedback changed. Reload and review before saving.")
    if row:
        for key, value in values.items():
            setattr(row, key, value)
        row.revision += 1
        row.updated_at = datetime.now(timezone.utc)
    else:
        row = Row(lesson_id=slug, lesson_version=body.version, user_id=user_id,
                  guest_digest=guest_digest, revision=1, created_at=datetime.now(timezone.utc),
                  updated_at=datetime.now(timezone.utc), **values)
        db.add(row)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = owned(db, slug, body.version, user_id, guest_digest)
        if existing and all(getattr(existing, k) == v for k, v in values.items()):
            return {"response": serialize(existing), "changed": False}
        raise HTTPException(409, "Feedback changed. Reload and review before saving.")
    db.refresh(row)
    return {"response": serialize(row), "changed": True}


def filtered(db, f):
    q = db.query(Row)
    if f.lesson:
        q = q.filter(Row.lesson_id == f.lesson)
    if f.version == "current":
        q = q.filter(or_(*(and_(Row.lesson_id == slug, Row.lesson_version == entry[1]) for slug, entry in LESSONS.items())))
    elif f.version != "all":
        q = q.filter(Row.lesson_version == int(f.version))
    if f.rating == "unrated":
        q = q.filter(Row.rating.is_(None))
    elif f.rating:
        q = q.filter(Row.rating == int(f.rating))
    if f.comment_present is not None:
        q = q.filter(Row.comment.is_not(None) if f.comment_present else Row.comment.is_(None))
    if f.reason:
        # Codes are tightly allowlisted. Match quoted JSON strings, not substrings.
        from sqlalchemy import cast, String
        q = q.filter(cast(Row.reasons, String).like('%"' + f.reason + '"%'))
    if f.from_date:
        q = q.filter(Row.created_at >= f.from_date)
    if f.to_date:
        q = q.filter(Row.created_at < f.to_date)
    return q


def reviewer_row(row):
    return {**serialize(row), "lesson_id": row.lesson_id, "lesson_title": LESSONS[row.lesson_id][0],
            "created_at": row.created_at.isoformat(), "updated_at": row.updated_at.isoformat()}
