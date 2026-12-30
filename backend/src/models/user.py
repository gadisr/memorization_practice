"""User model definition."""

from sqlalchemy import Column, String, DateTime, Boolean
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func
import uuid

from ..core.database import Base


class User(Base):
    """User model for storing user information."""
    
    __tablename__ = "users"
    
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    firebase_uid = Column(String(128), unique=True, nullable=False, index=True)
    email = Column(String(255), unique=True, nullable=False, index=True)
    display_name = Column(String(255))
    profile_picture_url = Column(String)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())
    last_login = Column(DateTime(timezone=True))
    is_active = Column(Boolean, default=True)
    first_utm_source = Column(String(100))
    first_utm_medium = Column(String(100))
    first_utm_campaign = Column(String(100))
    first_utm_content = Column(String(100))
    first_utm_term = Column(String(100))
    first_referrer = Column(String(500))
    first_landing_path = Column(String(255))
    first_touch_at = Column(DateTime(timezone=True))
    activated_at = Column(DateTime(timezone=True))
    first_visit_at = Column(DateTime(timezone=True))
    activation_client_id = Column(String(128))
    coaching_enabled = Column(Boolean, nullable=False, default=True, server_default="true")
    email_verified = Column(Boolean, nullable=False, default=False, server_default="false")

