"""Stats routes for user and population statistics."""

from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from ...core.auth import get_current_user
from ...core.database import get_db
from ...models.user import User
from ...schemas.stats import UserStatsResponse, PopulationStatsResponse
from ...repositories import stats_repository

router = APIRouter(prefix="/stats", tags=["stats"])


@router.get("", response_model=UserStatsResponse)
async def get_user_stats(
    timezone: Optional[str] = Query(None, description="IANA zone for streak dates. UTC if missing or unknown."),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
) -> UserStatsResponse:
    """Get user-specific statistics."""
    stats = stats_repository.get_user_stats(db, current_user.id, time_zone=timezone)
    return UserStatsResponse(**stats)


@router.get("/population", response_model=PopulationStatsResponse)
async def get_population_stats(
    db: Session = Depends(get_db)
) -> PopulationStatsResponse:
    """Get the public count of saved sessions. Comparisons with other learners are unavailable."""
    return PopulationStatsResponse(**stats_repository.get_population_stats(db))

