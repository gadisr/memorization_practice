"""Owner-safe discard of one graded result and the evidence derived from it."""

from datetime import datetime, timezone
from typing import Optional, Union
from uuid import UUID

from sqlalchemy.orm import Session

from ..models.drill_feedback import DrillFeedback
from ..models.practice_activity import PracticeActivity
from ..models.session import NotationSession, Session as SessionModel
from ..models.sticker_review import StickerReviewEvent
from ..models.tracing_result import TracingResult

StoredResult = Union[SessionModel, NotationSession, TracingResult]


def parse_uuid(value: str) -> Optional[UUID]:
    try:
        return UUID(value)
    except ValueError:
        return None


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def mark_activity_discarded(db: Session, user_id: UUID, activity_id: Optional[str]) -> None:
    """A saved or graded drill keeps its date and becomes discarded."""
    if not activity_id:
        return
    row = (
        db.query(PracticeActivity)
        .filter(PracticeActivity.user_id == user_id, PracticeActivity.activity_id == activity_id)
        .first()
    )
    if row and row.kind == "drill" and row.outcome in {"graded", "saved"}:
        row.outcome = "discarded"


def tombstone_feedback(db: Session, user_id: UUID, source_kind: str, source_id: str) -> None:
    rows = (
        db.query(DrillFeedback)
        .filter(
            DrillFeedback.user_id == user_id,
            DrillFeedback.source_kind == source_kind,
            DrillFeedback.source_id == source_id,
        )
        .all()
    )
    for row in rows:
        row.deleted = True
        row.note = ""
        row.tags = "[]"
        row.version = (row.version or 1) + 1


def drop_session_reviews(db: Session, user_id: UUID, session_id: Optional[str]) -> None:
    if not session_id:
        return
    db.query(StickerReviewEvent).filter(
        StickerReviewEvent.user_id == user_id,
        StickerReviewEvent.session_id == session_id,
    ).delete(synchronize_session=False)


def notation_session_discarded(db: Session, user_id: UUID, session_id: str) -> bool:
    row = (
        db.query(NotationSession)
        .filter(
            NotationSession.user_id == user_id,
            NotationSession.client_session_id == session_id,
            NotationSession.discarded_at.isnot(None),
        )
        .first()
    )
    return row is not None
