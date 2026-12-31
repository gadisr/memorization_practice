"""Guest and account measurement ingest. There is no public learner report."""

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from ...core.auth import get_current_user, get_optional_user
from ...core.database import get_db
from ...core.rate_limit import check_rate_limit
from ...models.user import User
from ...repositories import measurement_repository
from ...schemas.measurement import (
    GuestBindRequest,
    MeasurementEventBatch,
    MeasurementEventBatchResponse,
    OptOutRequest,
)

router = APIRouter(prefix="/measurement", tags=["measurement"])


@router.post("/events", response_model=MeasurementEventBatchResponse)
async def post_measurement_events(
    batch: MeasurementEventBatch,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
) -> MeasurementEventBatchResponse:
    """Store permitted measurement events. Guests do not need an account."""
    check_rate_limit(request, key_prefix="measurement", max_hits=30, window_seconds=3600)
    results = measurement_repository.record_events(
        db, batch.events, user_id=current_user.id if current_user else None
    )
    return MeasurementEventBatchResponse(results=results)


@router.post("/guest-bind")
async def bind_guest_measurement(
    body: GuestBindRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Bind a guest key after a confirmed import. Another account cannot take it."""
    status_name = measurement_repository.bind_guest(db, current_user.id, body.guest_key)
    if status_name == "conflict":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This guest history already belongs to another account.")
    return {"ok": True, "status": status_name}


@router.post("/opt-out")
async def opt_out_measurement(
    body: OptOutRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> dict:
    """Stop later events for this guest key. Local practice stays available."""
    check_rate_limit(request, key_prefix="measurement-opt-out", max_hits=10, window_seconds=3600)
    measurement_repository.record_opt_out(db, body.learner_key)
    return {"ok": True}
