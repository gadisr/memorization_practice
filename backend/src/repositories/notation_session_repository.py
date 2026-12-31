"""Notation session repository for data access."""

from sqlalchemy.orm import Session
from typing import List, Optional
from uuid import UUID
from ..models.session import NotationSession
from ..schemas.session import NotationSessionCreate
from ..services.result_discard import (
    drop_session_reviews,
    mark_activity_discarded,
    parse_uuid,
    tombstone_feedback,
    utc_now,
)
from .session_retry import create_session_once


def create_notation_session(
    db: Session, 
    user_id: UUID, 
    session_data: NotationSessionCreate
) -> NotationSession:
    """Create a notation session, or return the original on a retry."""
    return create_session_once(db, NotationSession, user_id, session_data.model_dump())


def get_notation_session_by_id(db: Session, session_id: UUID) -> Optional[NotationSession]:
    """Get notation session by ID."""
    return db.query(NotationSession).filter(NotationSession.id == session_id).first()


def get_owned_notation_session(db: Session, user_id: UUID, session_key: str) -> Optional[NotationSession]:
    """Find this learner's live or discarded notation session by server ID or client ID."""
    parsed = parse_uuid(session_key)
    query = db.query(NotationSession).filter(NotationSession.user_id == user_id)
    if parsed:
        row = query.filter(NotationSession.id == parsed).first()
        if row:
            return row
    return query.filter(NotationSession.client_session_id == session_key).first()


def get_user_notation_sessions(
    db: Session,
    user_id: UUID,
    skip: int = 0,
    limit: int = 100,
    drill_type: Optional[str] = None
) -> List[NotationSession]:
    """Get all notation sessions for a user."""
    query = db.query(NotationSession).filter(
        NotationSession.user_id == user_id,
        NotationSession.discarded_at.is_(None),
    )
    
    if drill_type:
        query = query.filter(NotationSession.drill_type == drill_type)
    
    return query.order_by(NotationSession.session_date.desc(), NotationSession.id.desc()).offset(skip).limit(limit).all()


def delete_notation_session(db: Session, session_id: UUID) -> None:
    """Delete a notation session."""
    session = get_notation_session_by_id(db, session_id)
    if session:
        db.delete(session)
        db.commit()


def discard_notation_session(db: Session, user_id: UUID, session_key: str) -> str:
    """Soft-delete one owned notation session and its review and feedback evidence."""
    row = get_owned_notation_session(db, user_id, session_key)
    if row is None:
        parsed = parse_uuid(session_key)
        other = get_notation_session_by_id(db, parsed) if parsed else None
        return "forbidden" if other and other.user_id != user_id else "missing"
    if row.discarded_at is None:
        row.discarded_at = utc_now()
        source_id = row.client_session_id or str(row.id)
        mark_activity_discarded(db, user_id, row.client_session_id)
        drop_session_reviews(db, user_id, row.client_session_id)
        tombstone_feedback(db, user_id, "notation", source_id)
        db.commit()
    return "discarded"
