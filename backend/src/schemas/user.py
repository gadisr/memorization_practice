"""User schemas for validation."""

from pydantic import BaseModel, EmailStr
from datetime import datetime
from uuid import UUID
from typing import Optional


class UserCreate(BaseModel):
    """Schema for creating a new user."""
    
    firebase_uid: str
    email: EmailStr
    display_name: Optional[str] = None
    profile_picture_url: Optional[str] = None


class AttributionClaim(BaseModel):
    """First-touch and activation stitch payload. Allowlisted campaign fields only."""

    first_utm_source: Optional[str] = None
    first_utm_medium: Optional[str] = None
    first_utm_campaign: Optional[str] = None
    first_utm_content: Optional[str] = None
    first_utm_term: Optional[str] = None
    first_referrer: Optional[str] = None
    first_landing_path: str
    first_touch_at: Optional[datetime] = None
    activated_at: Optional[datetime] = None
    first_visit_at: Optional[datetime] = None
    activation_client_id: Optional[str] = None


class AttributionResponse(BaseModel):
    """Stored first-touch fields."""

    first_utm_source: Optional[str]
    first_utm_medium: Optional[str]
    first_utm_campaign: Optional[str]
    first_utm_content: Optional[str]
    first_utm_term: Optional[str]
    first_referrer: Optional[str]
    first_landing_path: Optional[str]
    first_touch_at: Optional[datetime]
    activated_at: Optional[datetime]
    first_visit_at: Optional[datetime]
    activation_client_id: Optional[str]

    class Config:
        from_attributes = True


class UserUpdate(BaseModel):
    """Schema for updating user profile."""
    
    display_name: Optional[str] = None
    profile_picture_url: Optional[str] = None


class UserResponse(BaseModel):
    """Schema for user response."""
    
    id: UUID
    firebase_uid: str
    email: str
    display_name: Optional[str]
    profile_picture_url: Optional[str]
    created_at: datetime
    last_login: Optional[datetime]
    
    class Config:
        from_attributes = True

