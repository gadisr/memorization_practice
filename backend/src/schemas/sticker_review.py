"""Sticker review request and response schemas. Mirrors src/services/review-reducer.ts."""

from datetime import date, datetime
from typing import List, Literal, Optional

from pydantic import AwareDatetime, BaseModel, Field, field_validator

StickerKind = Literal["edge", "corner"]
MAX_BATCH = 100


class StickerReviewEventCreate(BaseModel):
    """One answered sticker from a device."""

    id: str = Field(min_length=1, max_length=128, pattern=r"^[A-Za-z0-9_-]+$")
    scheme: str = Field(min_length=1, max_length=32, pattern=r"^[A-Za-z0-9_-]+$")
    kind: StickerKind
    piece_id: str = Field(min_length=1, max_length=64, pattern=r"^[a-z|]+$")
    asked_side: str = Field(min_length=1, max_length=16, pattern=r"^[a-z]+$")
    letter: str = Field(min_length=1, max_length=4)
    user_answer: str = Field(min_length=1, max_length=4)
    is_correct: bool
    is_correction: bool
    is_timed: bool
    time_seconds: Optional[float] = Field(default=None, ge=0, le=3600)
    occurred_at: AwareDatetime
    time_zone: Optional[str] = Field(default=None, max_length=255)
    is_time_zone_fallback: bool = False
    session_id: str = Field(min_length=1, max_length=128, pattern=r"^[A-Za-z0-9_-]+$")
    guest_key: Optional[str] = Field(default=None, min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")

    @field_validator("occurred_at")
    @classmethod
    def check_year(cls, value: datetime) -> datetime:
        if not 2000 <= value.year < 2100:
            raise ValueError("occurred_at is outside the supported years")
        return value


class StickerReviewBatch(BaseModel):
    """Review events waiting on one device."""

    version: Literal[1]
    events: List[StickerReviewEventCreate] = Field(max_length=MAX_BATCH)


class StickerReviewEventResponse(BaseModel):
    """A stored review event."""

    id: str
    scheme: str
    kind: StickerKind
    piece_id: str
    asked_side: str
    letter: str
    user_answer: str
    is_correct: bool
    is_correction: bool
    is_timed: bool
    time_seconds: Optional[float]
    occurred_at: datetime
    time_zone: str
    is_time_zone_fallback: bool
    local_date: date
    session_id: str


class StickerReviewRecordResponse(BaseModel):
    """The rebuilt schedule for one oriented sticker."""

    key: str
    scheme: str
    kind: StickerKind
    piece_id: str
    asked_side: str
    letter: str
    next_due_date: Optional[date]
    last_reviewed_at: Optional[datetime]
    comfortable_streak: int
    last_miss_at: Optional[datetime]
    last_processed_attempt_id: Optional[str]
    last_comfortable_date: Optional[date]


class StickerReviewResult(BaseModel):
    """What happened to one submitted event."""

    id: str
    status: Literal["stored", "duplicate", "conflict", "rejected"]
    event: Optional[StickerReviewEventResponse]


class StickerReviewBatchResponse(BaseModel):
    """One result per submitted event, in order."""

    results: List[StickerReviewResult]


class StickerReviewStateResponse(BaseModel):
    """Paged events plus the rebuilt records for this learner."""

    events: List[StickerReviewEventResponse]
    records: List[StickerReviewRecordResponse]
