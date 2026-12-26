"""Lead request and response schemas."""

from datetime import datetime
from typing import Optional
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field, field_validator


EXPERIENCE_LEVELS = {"beginner", "some_bld", "experienced"}
CONSENT_VERSION = "lc1-v1"


class LeadCreate(BaseModel):
    """Public lead capture payload."""

    email: EmailStr
    consent: bool
    experience_level: Optional[str] = None
    source_page: Optional[str] = None
    first_utm_source: Optional[str] = None
    first_utm_medium: Optional[str] = None
    first_utm_campaign: Optional[str] = None
    first_landing_path: Optional[str] = None
    consent_version: str = CONSENT_VERSION

    @field_validator("email")
    @classmethod
    def lowercase_email(cls, value: str) -> str:
        return value.strip().lower()

    @field_validator("experience_level")
    @classmethod
    def check_experience(cls, value: Optional[str]) -> Optional[str]:
        if value is None or value == "":
            return None
        if value not in EXPERIENCE_LEVELS:
            raise ValueError("Invalid experience level")
        return value


class LeadSubmitResponse(BaseModel):
    """Same success payload for new and duplicate emails."""

    ok: bool = True
    email_sent: bool = False
    speffz_sheet_url: str = "/guides/speffz-notation.html"


class UnsubscribeRequest(BaseModel):
    """Token from the unsubscribe link."""

    token: str = Field(min_length=8, max_length=128)


class LeadExportRow(BaseModel):
    """CSV row for subscribed leads only."""

    id: UUID
    email: str
    experience_level: Optional[str]
    source_page: Optional[str]
    first_utm_source: Optional[str]
    first_utm_medium: Optional[str]
    first_utm_campaign: Optional[str]
    first_landing_path: Optional[str]
    created_at: datetime
    consent_version: str
