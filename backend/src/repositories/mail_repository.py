"""Subscription, suppression and preference persistence keyed by normalized address."""

from __future__ import annotations

import secrets
from datetime import datetime, timezone
from typing import Optional
from uuid import UUID

from sqlalchemy.orm import Session

from ..models.lead import Lead
from ..models.mail_subscription import MailSubscription
from ..models.user import User
from ..schemas.mail_preference import ALLOWED_SOURCES, MAIL_CONSENT_VERSION
from ..services.local_dates import is_known_time_zone


def normalize_email(email: str) -> str:
    return (email or "").strip().lower()


def new_unsubscribe_token() -> str:
    return secrets.token_urlsafe(32)[:64]


def get_subscription(db: Session, email: str) -> Optional[MailSubscription]:
    return db.query(MailSubscription).filter(MailSubscription.email == normalize_email(email)).first()


def get_subscription_by_token(db: Session, token: str) -> Optional[MailSubscription]:
    if not token:
        return None
    return db.query(MailSubscription).filter(MailSubscription.unsubscribe_token == token).first()


def users_for_email(db: Session, email: str) -> list[User]:
    return db.query(User).filter(User.email == normalize_email(email)).all()


def lead_for_email(db: Session, email: str) -> Optional[Lead]:
    return db.query(Lead).filter(Lead.email == normalize_email(email)).first()


def ensure_subscription(db: Session, email: str) -> MailSubscription:
    """Return the address record, creating a disabled one when needed."""
    normalized = normalize_email(email)
    existing = get_subscription(db, normalized)
    if existing is not None:
        return existing
    lead = lead_for_email(db, normalized)
    row = MailSubscription(
        email=normalized,
        unsubscribe_token=lead.unsubscribe_token if lead is not None else new_unsubscribe_token(),
        scope_welcome=False,
        scope_reminder=False,
        scope_recap=False,
        ambiguous=len(users_for_email(db, normalized)) > 1,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def preference_state(db: Session, user: User) -> dict:
    """Identity does not grant permission. Missing rows stay off."""
    email = normalize_email(user.email)
    lead = lead_for_email(db, email)
    row = get_subscription(db, email)
    unsubscribed = bool(
        (row is not None and row.unsubscribed_at is not None)
        or (lead is not None and lead.unsubscribed_at is not None)
    )
    if row is None:
        return {
            "email": email,
            "welcome": False,
            "reminder": False,
            "recap": False,
            "unsubscribed": unsubscribed,
            "consent_version": None,
            "consent_source": None,
            "consent_at": None,
            "email_verified": bool(getattr(user, "email_verified", False)),
        }
    return {
        "email": email,
        "welcome": bool(row.scope_welcome) and not unsubscribed,
        "reminder": bool(row.scope_reminder) and not unsubscribed,
        "recap": bool(row.scope_recap) and not unsubscribed,
        "unsubscribed": unsubscribed,
        "consent_version": row.consent_version,
        "consent_source": row.consent_source,
        "consent_at": row.consent_at,
        "email_verified": bool(getattr(user, "email_verified", False)),
    }


def save_preferences(
    db: Session,
    user: User,
    *,
    welcome: bool,
    reminder: bool,
    recap: bool,
    source: str,
    time_zone: Optional[str],
    now: Optional[datetime] = None,
) -> dict:
    """Record scoped consent for the current address. Never reverse an unsubscribe."""
    instant = now or datetime.now(timezone.utc)
    email = normalize_email(user.email)
    row = ensure_subscription(db, email)
    lead = lead_for_email(db, email)
    already_unsubscribed = row.unsubscribed_at is not None or (lead is not None and lead.unsubscribed_at is not None)
    if already_unsubscribed:
        row.unsubscribed_at = row.unsubscribed_at or (lead.unsubscribed_at if lead is not None else instant)
        row.scope_welcome = False
        row.scope_reminder = False
        row.scope_recap = False
        db.commit()
        db.refresh(row)
        return preference_state(db, user)

    chosen_source = source if source in ALLOWED_SOURCES else "settings"
    zone = time_zone if is_known_time_zone(time_zone) else (row.time_zone or "UTC")
    enabling = welcome or reminder or recap
    row.scope_welcome = bool(welcome)
    row.scope_reminder = bool(reminder)
    row.scope_recap = bool(recap)
    row.time_zone = zone
    row.ambiguous = len(users_for_email(db, email)) > 1
    if enabling:
        row.consent_version = MAIL_CONSENT_VERSION
        row.consent_at = instant
        row.consent_source = chosen_source
    db.commit()
    db.refresh(row)
    return preference_state(db, user)


def unsubscribe_email(db: Session, email: str, now: Optional[datetime] = None) -> MailSubscription:
    """Suppress the address for sequence and lead mail. Idempotent."""
    instant = now or datetime.now(timezone.utc)
    normalized = normalize_email(email)
    row = ensure_subscription(db, normalized)
    if row.unsubscribed_at is None:
        row.unsubscribed_at = instant
    row.scope_welcome = False
    row.scope_reminder = False
    row.scope_recap = False
    lead = lead_for_email(db, normalized)
    if lead is not None and lead.unsubscribed_at is None:
        lead.unsubscribed_at = instant
    db.commit()
    db.refresh(row)
    return row


def unsubscribe_token(db: Session, token: str, now: Optional[datetime] = None) -> Optional[MailSubscription]:
    """Honor a lead token or a sequence token."""
    from .lead_repository import get_lead_by_unsubscribe_token

    instant = now or datetime.now(timezone.utc)
    lead = get_lead_by_unsubscribe_token(db, token)
    if lead is not None:
        if lead.unsubscribed_at is None:
            lead.unsubscribed_at = instant
            db.commit()
        return unsubscribe_email(db, lead.email, instant)
    row = get_subscription_by_token(db, token)
    if row is None:
        return None
    return unsubscribe_email(db, row.email, instant)


def lock_subscription(db: Session, email: str) -> Optional[MailSubscription]:
    query = db.query(MailSubscription).filter(MailSubscription.email == normalize_email(email))
    bind = db.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        query = query.with_for_update()
    return query.first()
