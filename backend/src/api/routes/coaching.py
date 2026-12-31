"""Public coaching switch. Independent of mail delivery."""

from fastapi import APIRouter

from ...schemas.daily_plan import CoachingState
from ...services.coaching import coaching_enabled

router = APIRouter(tags=["coaching"])


@router.get("/coaching", response_model=CoachingState)
async def get_public_coaching() -> CoachingState:
    """Whether coaching surfaces are available. Mail keys are ignored."""
    return CoachingState(enabled=coaching_enabled(), mail_independent=True)
