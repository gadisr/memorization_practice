"""Public lead capture, unsubscribe, and admin CSV export."""

import logging
import secrets
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from fastapi.responses import JSONResponse, PlainTextResponse
from sqlalchemy.orm import Session

from ...core.config import settings
from ...core.database import get_db
from ...core.rate_limit import check_rate_limit
from ...repositories import lead_repository, mail_repository
from ...schemas.lead import LeadCreate, LeadSubmitResponse, UnsubscribeRequest
from ...services.mailer import get_mailer

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/leads", tags=["leads"])

SUCCESS = LeadSubmitResponse()


def _unsubscribe_url(token: str) -> str:
    return f"https://blindfoldcubing.com/unsubscribe.html?token={token}"


@router.post("", response_model=LeadSubmitResponse)
async def create_lead(
    payload: LeadCreate,
    request: Request,
    db: Session = Depends(get_db),
) -> LeadSubmitResponse:
    """Store a consented lead. Duplicate emails return the same success payload."""
    check_rate_limit(request, key_prefix="leads")
    if not payload.consent:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Consent is required. Check the box to email the plan and occasional tips.",
        )

    lead, created = lead_repository.create_lead(db, payload)
    email_sent = False
    if created:
        try:
            email_sent = get_mailer().send_lead_welcome(
                lead.email,
                _unsubscribe_url(lead.unsubscribe_token),
            )
        except Exception:
            logger.exception("Lead welcome email failed")
            email_sent = False
    return LeadSubmitResponse(ok=True, email_sent=email_sent)


@router.get("/unsubscribe")
async def unsubscribe_get(
    token: str = Query(..., min_length=8, max_length=128),
    db: Session = Depends(get_db),
):
    """Honor an unsubscribe link (GET, as used in emails)."""
    lead = lead_repository.unsubscribe_lead(db, token)
    if lead is None:
        row = mail_repository.unsubscribe_token(db, token)
        if row is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invalid unsubscribe link.")
        return JSONResponse({"ok": True, "unsubscribed": True})
    mail_repository.unsubscribe_email(db, lead.email)
    return JSONResponse({"ok": True, "unsubscribed": True})


@router.post("/unsubscribe")
async def unsubscribe_post(
    body: UnsubscribeRequest,
    db: Session = Depends(get_db),
):
    """Honor an unsubscribe form post."""
    lead = lead_repository.unsubscribe_lead(db, body.token)
    if lead is None:
        row = mail_repository.unsubscribe_token(db, body.token)
        if row is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invalid unsubscribe link.")
        return {"ok": True, "unsubscribed": True}
    mail_repository.unsubscribe_email(db, lead.email)
    return {"ok": True, "unsubscribed": True}


@router.get("/export")
async def export_leads_csv(
    x_admin_token: Optional[str] = Header(default=None, alias="X-Admin-Token"),
    db: Session = Depends(get_db),
) -> PlainTextResponse:
    """Admin CSV of subscribed leads only (unsubscribed rows excluded)."""
    expected = getattr(settings, "LEADS_EXPORT_TOKEN", None)
    if not expected:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Lead export is not configured.",
        )
    if not x_admin_token or not secrets.compare_digest(x_admin_token, expected):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid admin token.")

    rows = lead_repository.list_subscribed_leads(db)
    return PlainTextResponse(lead_repository.format_leads_csv(rows), media_type="text/csv")
