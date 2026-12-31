"""Session repository for data access."""

from sqlalchemy.orm import Session
from typing import List, Optional
from datetime import datetime
from uuid import UUID
from ..models.session import Session as SessionModel
from ..schemas.session import SessionCreate
from ..services.result_discard import mark_activity_discarded, parse_uuid, tombstone_feedback, utc_now
from .session_retry import create_session_once


def create_session(db: Session, user_id: UUID, session_data: SessionCreate) -> SessionModel:
    """Create a training session, or return the original on a retry."""
    return create_session_once(db, SessionModel, user_id, session_data.model_dump())


def get_session_by_id(db: Session, session_id: UUID) -> Optional[SessionModel]:
    """Get session by ID."""
    return db.query(SessionModel).filter(SessionModel.id == session_id).first()


def get_owned_session(db: Session, user_id: UUID, session_key: str) -> Optional[SessionModel]:
    """Find this learner's live or discarded session by server ID or client ID."""
    parsed = parse_uuid(session_key)
    query = db.query(SessionModel).filter(SessionModel.user_id == user_id)
    if parsed:
        row = query.filter(SessionModel.id == parsed).first()
        if row:
            return row
    return query.filter(SessionModel.client_session_id == session_key).first()


def get_user_sessions(
    db: Session,
    user_id: UUID,
    skip: int = 0,
    limit: int = 100,
    drill_type: Optional[str] = None,
    start_date: Optional[datetime] = None,
    end_date: Optional[datetime] = None
) -> List[SessionModel]:
    """Get all sessions for a user with optional filters."""
    query = db.query(SessionModel).filter(
        SessionModel.user_id == user_id,
        SessionModel.discarded_at.is_(None),
    )
    
    if drill_type:
        query = query.filter(SessionModel.drill_type == drill_type)
    
    if start_date:
        query = query.filter(SessionModel.session_date >= start_date)
    
    if end_date:
        query = query.filter(SessionModel.session_date <= end_date)
    
    return query.order_by(SessionModel.session_date.desc(), SessionModel.id.desc()).offset(skip).limit(limit).all()


def delete_session(db: Session, session_id: UUID) -> None:
    """Delete a session."""
    session = get_session_by_id(db, session_id)
    if session:
        db.delete(session)
        db.commit()


def discard_session(db: Session, user_id: UUID, session_key: str) -> str:
    """Soft-delete one owned session. Returns missing, forbidden or discarded."""
    row = get_owned_session(db, user_id, session_key)
    if row is None:
        parsed = parse_uuid(session_key)
        other = get_session_by_id(db, parsed) if parsed else None
        return "forbidden" if other and other.user_id != user_id else "missing"
    if row.discarded_at is None:
        row.discarded_at = utc_now()
        source_id = row.client_session_id or str(row.id)
        mark_activity_discarded(db, user_id, row.client_session_id)
        tombstone_feedback(db, user_id, "session", source_id)
        db.commit()
    return "discarded"
