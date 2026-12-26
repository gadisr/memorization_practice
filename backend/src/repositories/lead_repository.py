"""Lead persistence."""

import csv
import io
import secrets
from datetime import datetime, timezone
from typing import List, Optional

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..models.lead import Lead
from ..repositories.user_repository import _clean_path, _clean_utm
from ..schemas.lead import CONSENT_VERSION, LeadCreate


def _new_unsubscribe_token() -> str:
    return secrets.token_urlsafe(32)[:64]


def get_lead_by_email(db: Session, email: str) -> Optional[Lead]:
    """Look up a lead by lowercased email."""
    return db.query(Lead).filter(Lead.email == email.lower()).first()


def get_lead_by_unsubscribe_token(db: Session, token: str) -> Optional[Lead]:
    """Look up a lead by unsubscribe token."""
    if not token:
        return None
    return db.query(Lead).filter(Lead.unsubscribe_token == token).first()


def create_lead(db: Session, payload: LeadCreate) -> tuple[Lead, bool]:
    """Insert a lead. Returns (lead, created). Duplicate email is idempotent."""
    email = payload.email.lower()
    existing = get_lead_by_email(db, email)
    if existing is not None:
        return existing, False

    lead = Lead(
        email=email,
        experience_level=payload.experience_level,
        consent_at=datetime.now(timezone.utc),
        consent_version=payload.consent_version or CONSENT_VERSION,
        source_page=_clean_path(payload.source_page or "/"),
        first_utm_source=_clean_utm(payload.first_utm_source),
        first_utm_medium=_clean_utm(payload.first_utm_medium),
        first_utm_campaign=_clean_utm(payload.first_utm_campaign),
        first_landing_path=_clean_path(payload.first_landing_path or payload.source_page or "/"),
        unsubscribe_token=_new_unsubscribe_token(),
    )
    db.add(lead)
    try:
        db.commit()
        db.refresh(lead)
        return lead, True
    except IntegrityError:
        db.rollback()
        existing = get_lead_by_email(db, email)
        if existing is None:
            raise
        return existing, False


def unsubscribe_lead(db: Session, token: str) -> Optional[Lead]:
    """Set unsubscribed_at if the token matches. Idempotent."""
    lead = get_lead_by_unsubscribe_token(db, token)
    if lead is None:
        return None
    if lead.unsubscribed_at is None:
        lead.unsubscribed_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(lead)
    return lead


def list_subscribed_leads(db: Session) -> List[Lead]:
    """Leads that have not unsubscribed. For CSV export."""
    return (
        db.query(Lead)
        .filter(Lead.unsubscribed_at.is_(None))
        .order_by(Lead.created_at.asc())
        .all()
    )


CSV_HEADERS = [
    "email",
    "experience_level",
    "source_page",
    "first_utm_source",
    "first_utm_medium",
    "first_utm_campaign",
    "first_landing_path",
    "created_at",
    "consent_version",
]


def format_leads_csv(leads: List[Lead]) -> str:
    """CSV text for subscribed leads. Caller must already exclude unsubscribed rows."""
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(CSV_HEADERS)
    for lead in leads:
        if getattr(lead, "unsubscribed_at", None) is not None:
            continue
        writer.writerow(
            [
                lead.email,
                lead.experience_level or "",
                lead.source_page or "",
                lead.first_utm_source or "",
                lead.first_utm_medium or "",
                lead.first_utm_campaign or "",
                lead.first_landing_path or "",
                lead.created_at.isoformat() if lead.created_at else "",
                lead.consent_version,
            ]
        )
    return buffer.getvalue()
