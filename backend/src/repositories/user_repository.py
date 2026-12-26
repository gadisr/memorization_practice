"""User repository for data access."""

import re
from datetime import datetime, timezone
from sqlalchemy import update
from sqlalchemy.orm import Session
from typing import Optional
from uuid import UUID
from ..models.user import User
from ..schemas.user import AttributionClaim, UserCreate, UserUpdate

UTM_VALUE = re.compile(r"^[A-Za-z0-9._~-]{1,100}$")


def _clean_utm(value: Optional[str]) -> Optional[str]:
    if not value:
        return None
    stripped = "".join(ch for ch in value if ord(ch) >= 32)
    if not UTM_VALUE.fullmatch(stripped):
        return None
    return stripped


def _clean_path(value: str) -> str:
    path = value.split("?", 1)[0].split("#", 1)[0] or "/"
    if not path.startswith("/"):
        path = "/" + path
    if "@" in path:
        return "/"
    return path[:255]


def claim_attribution(db: Session, user_id: UUID, payload: AttributionClaim) -> User:
    """Atomic first write of attribution. Later calls leave stored values unchanged."""
    values = {
        "first_utm_source": _clean_utm(payload.first_utm_source),
        "first_utm_medium": _clean_utm(payload.first_utm_medium),
        "first_utm_campaign": _clean_utm(payload.first_utm_campaign),
        "first_utm_content": _clean_utm(payload.first_utm_content),
        "first_utm_term": _clean_utm(payload.first_utm_term),
        "first_referrer": (payload.first_referrer or None) and payload.first_referrer[:500],
        "first_landing_path": _clean_path(payload.first_landing_path),
        "first_touch_at": payload.first_touch_at or datetime.now(timezone.utc),
        "activated_at": payload.activated_at,
        "first_visit_at": payload.first_visit_at,
        "activation_client_id": payload.activation_client_id,
    }
    if values["first_referrer"] and ("@" in values["first_referrer"] or values["first_referrer"].count(".") >= 2 and len(values["first_referrer"]) > 40):
        if "@" in values["first_referrer"]:
            values["first_referrer"] = None

    db.execute(
        update(User)
        .where(User.id == user_id, User.first_landing_path.is_(None))
        .values(**values)
    )
    db.commit()
    user = get_user_by_id(db, user_id)
    if user is None:
        raise ValueError("User not found after attribution claim")
    if user.activated_at is None and payload.activated_at is not None:
        db.execute(
            update(User)
            .where(User.id == user_id, User.activated_at.is_(None))
            .values(
                activated_at=payload.activated_at,
                first_visit_at=payload.first_visit_at or user.first_visit_at,
                activation_client_id=payload.activation_client_id or user.activation_client_id,
            )
        )
        db.commit()
        user = get_user_by_id(db, user_id)
        if user is None:
            raise ValueError("User not found after activation stitch")
    return user


def get_user_by_id(db: Session, user_id: UUID) -> Optional[User]:
    """Get user by ID."""
    return db.query(User).filter(User.id == user_id).first()


def get_user_by_firebase_uid(db: Session, firebase_uid: str) -> Optional[User]:
    """Get user by Firebase UID."""
    return db.query(User).filter(User.firebase_uid == firebase_uid).first()


def get_user_by_email(db: Session, email: str) -> Optional[User]:
    """Get user by email."""
    return db.query(User).filter(User.email == email).first()


def create_user(db: Session, user_data: UserCreate) -> User:
    """Create a new user."""
    user = User(**user_data.model_dump())
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def update_user(db: Session, user_id: UUID, user_data: UserUpdate) -> Optional[User]:
    """Update user profile."""
    user = get_user_by_id(db, user_id)
    if user:
        for key, value in user_data.model_dump(exclude_unset=True).items():
            setattr(user, key, value)
        db.commit()
        db.refresh(user)
    return user

