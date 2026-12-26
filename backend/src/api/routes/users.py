"""User routes."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from typing import List
from ...core.auth import get_current_user
from ...core.database import get_db
from ...models.user import User
from ...schemas.user import AttributionClaim, AttributionResponse, UserResponse, UserUpdate
from ...schemas.course_progress import CourseProgressResponse, CourseProgressUpdate
from ...repositories import user_repository, course_progress_repository

router = APIRouter(prefix="/users", tags=["users"])


@router.get("/me", response_model=UserResponse)
async def get_current_user_profile(
    current_user: User = Depends(get_current_user)
) -> UserResponse:
    """Get current authenticated user profile."""
    return current_user


@router.put("/me", response_model=UserResponse)
async def update_current_user_profile(
    user_update: UserUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
) -> UserResponse:
    """Update current user profile."""
    updated_user = user_repository.update_user(db, current_user.id, user_update)
    return updated_user


@router.put("/me/attribution", response_model=AttributionResponse)
async def put_current_user_attribution(
    claim: AttributionClaim,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
) -> AttributionResponse:
    """Write first-touch attribution once. Empty existing accounts are not backfilled by a second payload overwriting values."""
    updated = user_repository.claim_attribution(db, current_user.id, claim)
    return updated


@router.get("/me/course-progress", response_model=CourseProgressResponse)
async def get_course_progress(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CourseProgressResponse:
    """Return the signed-in learner's course progress."""
    progress = course_progress_repository.get_course_progress(db, current_user.id)
    return CourseProgressResponse(**progress)


@router.put("/me/course-progress", response_model=CourseProgressResponse)
async def put_course_progress(
    progress_update: CourseProgressUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CourseProgressResponse:
    """Merge one device's course progress into the account."""
    progress = course_progress_repository.merge_and_save_course_progress(
        db, current_user.id, progress_update.model_dump()
    )
    return CourseProgressResponse(**progress)

