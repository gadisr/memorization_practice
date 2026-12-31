"""Authentication middleware and dependencies."""

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session
from .firebase import verify_firebase_token
from .database import get_db
from ..models.user import User
from typing import Optional
from datetime import datetime

security = HTTPBearer()
optional_security = HTTPBearer(auto_error=False)


async def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: Session = Depends(get_db)
) -> User:
    """Extract and validate Firebase token, return current user."""
    try:
        # Verify Firebase token
        token = credentials.credentials
        decoded_token = await verify_firebase_token(token)
        firebase_uid = decoded_token['uid']
        
        # Get or create user
        user = db.query(User).filter(User.firebase_uid == firebase_uid).first()
        
        token_email = (decoded_token.get("email") or "").strip().lower() or None
        verified = bool(decoded_token.get("email_verified"))

        if not user:
            # Create new user from Firebase claims. An account still grants no mail permission.
            user = User(
                firebase_uid=firebase_uid,
                email=token_email,
                display_name=decoded_token.get('name'),
                profile_picture_url=decoded_token.get('picture'),
                email_verified=verified,
            )
            db.add(user)
            db.commit()
            db.refresh(user)
        else:
            # Keep identity current. Consent stays on the previous address.
            if token_email and user.email != token_email:
                taken = db.query(User).filter(User.email == token_email, User.id != user.id).first()
                if taken is None:
                    user.email = token_email
            user.email_verified = verified
        
        # Update last login
        user.last_login = datetime.utcnow()
        db.commit()
        
        if not user.is_active:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="User account is inactive"
            )
        
        return user
    except HTTPException:
        # Re-raise HTTP exceptions (like 403)
        raise
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(e),
            headers={"WWW-Authenticate": "Bearer"},
        )


async def get_optional_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(optional_security),
    db: Session = Depends(get_db)
) -> Optional[User]:
    """Return the signed-in user when a token is present. Guests stay anonymous."""
    if credentials is None:
        return None
    return await get_current_user(credentials, db)

