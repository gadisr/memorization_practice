"""User routes."""

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session
from typing import List, Optional
from datetime import date
from ...core.auth import get_current_user
from ...core.database import get_db
from ...models.user import User
from ...schemas.user import AttributionClaim, AttributionResponse, UserResponse, UserUpdate
from ...schemas.course_progress import CourseProgressResponse, CourseProgressUpdate
from ...schemas.practice_activity import (
    ActivityKind,
    PracticeActivityBatch,
    PracticeActivityBatchResponse,
    PracticeActivityResponse,
)
from ...schemas.sticker_review import StickerReviewBatch, StickerReviewBatchResponse, StickerReviewStateResponse
from ...schemas.solve_attempt import SolveAttemptBatch, SolveAttemptBatchResponse, SolveAttemptListResponse
from ...schemas.skill_evidence import SkillEvidenceBatch, SkillEvidenceBatchResponse, SkillEvidenceListResponse
from ...schemas.daily_plan import CoachingPreference, CoachingState, DailyPlanResponse, DailyPlanWrite
from ...schemas.tracing_result import TracingResultBatch, TracingResultBatchResponse, TracingResultListResponse
from ...schemas.weekly_practice import ChallengeResponse, ChallengeWrite, WeeklyPracticeResponse, WeeklyPracticeWrite
from ...schemas.drill_feedback import DrillFeedbackBatch, DrillFeedbackBatchResponse, DrillFeedbackListResponse
from ...repositories import (
    user_repository,
    course_progress_repository,
    practice_activity_repository,
    sticker_review_repository,
    solve_attempt_repository,
    skill_evidence_repository,
    daily_plan_repository,
    tracing_result_repository,
    weekly_practice_repository,
    drill_feedback_repository,
)
from ...services.coaching import coaching_enabled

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


@router.get("/me/practice-activities", response_model=List[PracticeActivityResponse])
async def get_practice_activities(
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    kind: Optional[ActivityKind] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[PracticeActivityResponse]:
    """Return the signed-in learner's dated practice, newest first."""
    return practice_activity_repository.get_activities(db, current_user.id, skip=skip, limit=limit, kind=kind)


@router.put("/me/practice-activities", response_model=PracticeActivityBatchResponse)
async def put_practice_activities(
    batch: PracticeActivityBatch,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PracticeActivityBatchResponse:
    """Store a device's activities. Sending the same ones again changes nothing."""
    results = practice_activity_repository.record_activities(db, current_user.id, batch.activities)
    return PracticeActivityBatchResponse(results=results)


@router.get("/me/sticker-reviews", response_model=StickerReviewStateResponse)
async def get_sticker_reviews(
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> StickerReviewStateResponse:
    """Return this learner's review events and the rebuilt sticker schedule."""
    return StickerReviewStateResponse(
        events=sticker_review_repository.get_events(db, current_user.id, skip=skip, limit=limit),
        records=sticker_review_repository.get_records(db, current_user.id),
    )


@router.put("/me/sticker-reviews", response_model=StickerReviewBatchResponse)
async def put_sticker_reviews(
    batch: StickerReviewBatch,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> StickerReviewBatchResponse:
    """Store a device's review events. Sending the same ones again changes nothing."""
    results = sticker_review_repository.record_events(db, current_user.id, batch.events)
    return StickerReviewBatchResponse(results=results)


@router.get("/me/solve-attempts", response_model=SolveAttemptListResponse)
async def get_solve_attempts(
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SolveAttemptListResponse:
    """Return this learner's live attempts and deletion markers."""
    return SolveAttemptListResponse(**solve_attempt_repository.list_attempts(
        db, current_user.id, skip=skip, limit=limit
    ))


@router.put("/me/solve-attempts", response_model=SolveAttemptBatchResponse)
async def put_solve_attempts(
    batch: SolveAttemptBatch,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SolveAttemptBatchResponse:
    """Store, edit or tombstone attempts. A stale version returns the server copy."""
    results = solve_attempt_repository.record_attempts(db, current_user.id, batch.attempts)
    return SolveAttemptBatchResponse(results=results)


@router.get("/me/skill-evidence", response_model=SkillEvidenceListResponse)
async def get_skill_evidence(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SkillEvidenceListResponse:
    """Return this learner's confirmed execution and parity evidence."""
    return SkillEvidenceListResponse(evidence=skill_evidence_repository.list_evidence(db, current_user.id))


@router.put("/me/skill-evidence", response_model=SkillEvidenceBatchResponse)
async def put_skill_evidence(
    batch: SkillEvidenceBatch,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SkillEvidenceBatchResponse:
    """Store skill confirmations. The first confirmation of each kind is kept."""
    results = skill_evidence_repository.record_evidence(db, current_user.id, batch.evidence)
    return SkillEvidenceBatchResponse(results=results)


@router.get("/me/daily-plans", response_model=DailyPlanResponse)
async def get_daily_plan(
    local_date: date = Query(...),
    budget: str = Query("standard"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DailyPlanResponse:
    """Return this learner's snapshotted plan for one local date."""
    return DailyPlanResponse(plan=daily_plan_repository.get_plan(db, current_user.id, local_date, budget))


@router.put("/me/daily-plans", response_model=DailyPlanResponse)
async def put_daily_plan(
    batch: DailyPlanWrite,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DailyPlanResponse:
    """Store the first snapshot for a date, then only advance step progress."""
    return DailyPlanResponse(plan=daily_plan_repository.save_plan(db, current_user.id, batch.plan))


@router.get("/me/tracing-results", response_model=TracingResultListResponse)
async def get_tracing_results(
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TracingResultListResponse:
    """Return this learner's graded tracing results."""
    return TracingResultListResponse(
        results=tracing_result_repository.list_results(db, current_user.id, skip=skip, limit=limit)
    )


@router.put("/me/tracing-results", response_model=TracingResultBatchResponse)
async def put_tracing_results(
    batch: TracingResultBatch,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TracingResultBatchResponse:
    """Store tracing results. Sending the same IDs again changes nothing."""
    results = tracing_result_repository.record_results(db, current_user.id, batch.results)
    return TracingResultBatchResponse(results=results)


@router.delete("/me/tracing-results/{result_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_tracing_result(
    result_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Discard one owned tracing result. Repeating it is safe."""
    outcome = tracing_result_repository.discard_result(db, current_user.id, result_id)
    if outcome == "forbidden":
        raise HTTPException(status_code=403, detail="Not authorized to delete this result")
    if outcome == "missing":
        raise HTTPException(status_code=404, detail="Result not found")


@router.get("/me/drill-feedback", response_model=DrillFeedbackListResponse)
async def get_drill_feedback(
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DrillFeedbackListResponse:
    """Return this learner's optional drill feedback."""
    payload = drill_feedback_repository.list_feedback(db, current_user.id, skip=skip, limit=limit)
    return DrillFeedbackListResponse(**payload)


@router.put("/me/drill-feedback", response_model=DrillFeedbackBatchResponse)
async def put_drill_feedback(
    batch: DrillFeedbackBatch,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DrillFeedbackBatchResponse:
    """Store optional feedback for a genuine owned result. The same version is a retry."""
    results = drill_feedback_repository.record_feedback(db, current_user.id, batch.items)
    return DrillFeedbackBatchResponse(results=results)


@router.get("/me/coaching", response_model=CoachingState)
async def get_coaching_preference(
    current_user: User = Depends(get_current_user),
) -> CoachingState:
    """The learner switch, gated by the server kill switch. Mail is ignored."""
    enabled = coaching_enabled() and bool(getattr(current_user, "coaching_enabled", True))
    return CoachingState(enabled=enabled, mail_independent=True)


@router.put("/me/coaching", response_model=CoachingState)
async def put_coaching_preference(
    preference: CoachingPreference,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CoachingState:
    """Turn coaching on or off for this account without changing mail consent."""
    current_user.coaching_enabled = preference.enabled
    db.add(current_user)
    db.commit()
    db.refresh(current_user)
    enabled = coaching_enabled() and bool(current_user.coaching_enabled)
    return CoachingState(enabled=enabled, mail_independent=True)


@router.get("/me/weekly-practice", response_model=WeeklyPracticeResponse)
async def get_weekly_practice(
    today: date = Query(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> WeeklyPracticeResponse:
    """Return this learner's weekly goal and historical snapshots."""
    return WeeklyPracticeResponse(**weekly_practice_repository.get_weekly(db, current_user.id, today))


@router.put("/me/weekly-practice", response_model=WeeklyPracticeResponse)
async def put_weekly_practice(
    payload: WeeklyPracticeWrite,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> WeeklyPracticeResponse:
    """Queue a weekly goal for next week and keep this week's snapshot."""
    return WeeklyPracticeResponse(
        **weekly_practice_repository.save_target(db, current_user.id, payload.today, payload.target)
    )


@router.get("/me/challenge", response_model=ChallengeResponse)
async def get_challenge(
    today: date = Query(...),
    challenge: Optional[str] = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ChallengeResponse:
    """Return the private challenge. A campaign flag may preselect the offer and cannot enroll."""
    return ChallengeResponse(
        **weekly_practice_repository.get_challenge(
            db, current_user.id, today, offer=challenge == "offer"
        )
    )


@router.put("/me/challenge", response_model=ChallengeResponse)
async def put_challenge(
    payload: ChallengeWrite,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ChallengeResponse:
    """Accept, edit, pause, resume or leave the private challenge."""
    return ChallengeResponse(
        **weekly_practice_repository.save_challenge(
            db, current_user.id, payload.action, payload.today, payload.end_date
        )
    )
