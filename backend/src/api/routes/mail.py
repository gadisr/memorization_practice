"""Scoped mail preferences and token unsubscribe. Delivery stays elsewhere and off by default."""

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from ...core.auth import get_current_user
from ...core.database import get_db
from ...models.user import User
from ...repositories import mail_repository
from ...schemas.mail_preference import MailPreferenceState, MailPreferenceWrite, MailUnsubscribeRequest

router = APIRouter(tags=["mail"])


@router.get("/users/me/mail-preferences", response_model=MailPreferenceState)
async def get_mail_preferences(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MailPreferenceState:
    """Return scoped preferences for the current address. Defaults stay off."""
    return MailPreferenceState(**mail_repository.preference_state(db, current_user))


@router.put("/users/me/mail-preferences", response_model=MailPreferenceState)
async def put_mail_preferences(
    payload: MailPreferenceWrite,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MailPreferenceState:
    """Record an explicit opt-in. Login and account creation never grant permission."""
    return MailPreferenceState(
        **mail_repository.save_preferences(
            db,
            current_user,
            welcome=payload.welcome,
            reminder=payload.reminder,
            recap=payload.recap,
            source=payload.source,
            time_zone=payload.time_zone,
        )
    )


@router.post("/users/me/mail-preferences/unsubscribe", response_model=MailPreferenceState)
async def unsubscribe_current_user(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MailPreferenceState:
    """In-app unsubscribe for the signed-in address."""
    mail_repository.unsubscribe_email(db, current_user.email)
    return MailPreferenceState(**mail_repository.preference_state(db, current_user))


@router.get("/mail/unsubscribe")
async def unsubscribe_mail_get(
    token: str = Query(..., min_length=8, max_length=128),
    db: Session = Depends(get_db),
):
    """Honor a sequence or lead token."""
    row = mail_repository.unsubscribe_token(db, token)
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invalid unsubscribe link.")
    return {"ok": True, "unsubscribed": True}


@router.post("/mail/unsubscribe")
async def unsubscribe_mail_post(
    body: MailUnsubscribeRequest,
    db: Session = Depends(get_db),
):
    """One-click unsubscribe."""
    row = mail_repository.unsubscribe_token(db, body.token)
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invalid unsubscribe link.")
    return {"ok": True, "unsubscribed": True}
