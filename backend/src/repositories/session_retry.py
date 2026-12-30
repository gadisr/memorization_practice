"""Store a session once when a device sends it again."""

from typing import Optional, Type, TypeVar
from uuid import UUID

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..models.session import NotationSession, Session as SessionModel

StoredSession = TypeVar("StoredSession", SessionModel, NotationSession)


def _find(
    db: Session, model: Type[StoredSession], user_id: UUID, client_session_id: Optional[str]
) -> Optional[StoredSession]:
    if not client_session_id:
        return None
    return db.query(model).filter(
        model.user_id == user_id, model.client_session_id == client_session_id
    ).first()


def create_session_once(db: Session, model: Type[StoredSession], user_id: UUID, values: dict) -> StoredSession:
    """Create a session, or return the unchanged original when this learner already sent its ID.

    Older clients send no ID, so each of their requests creates a session.
    """
    client_session_id = values.get("client_session_id")
    existing = _find(db, model, user_id, client_session_id)
    if existing:
        return existing

    session = model(user_id=user_id, **values)
    db.add(session)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = _find(db, model, user_id, client_session_id)
        if existing is None:
            raise
        return existing
    db.refresh(session)
    return session
