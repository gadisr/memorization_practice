"""Mail preference payloads."""

from datetime import datetime
from typing import Optional

from pydantic import BaseModel, Field


MAIL_CONSENT_VERSION = "mail-v1"
ALLOWED_SOURCES = {"registration", "settings", "google", "offer", "login"}


class MailPreferenceWrite(BaseModel):
    """Explicit scoped opt-in. Unchecked boxes stay off."""

    welcome: bool = False
    reminder: bool = False
    recap: bool = False
    source: str = "settings"
    time_zone: Optional[str] = None
    consent_version: str = MAIL_CONSENT_VERSION


class MailPreferenceState(BaseModel):
    """Current permission for the signed-in address."""

    email: str
    welcome: bool = False
    reminder: bool = False
    recap: bool = False
    unsubscribed: bool = False
    consent_version: Optional[str] = None
    consent_source: Optional[str] = None
    consent_at: Optional[datetime] = None
    email_verified: bool = False


class MailUnsubscribeRequest(BaseModel):
    """Token from a sequence or lead unsubscribe link."""

    token: str = Field(min_length=8, max_length=128)
