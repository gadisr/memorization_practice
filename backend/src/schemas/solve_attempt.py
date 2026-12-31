"""Attempt journal request and response schemas. Mirrors src/storage/attempt-journal-local.ts."""

import math
from datetime import date, datetime
from typing import List, Literal, Optional

from pydantic import AwareDatetime, BaseModel, Field, field_validator

AttemptMode = Literal["guided", "independent", "eyes-open"]
AttemptOutcome = Literal["solved", "almost-solved", "unsuccessful", "stopped-memo", "stopped-execution"]
AttemptSymptom = Literal[
    "lost-memo",
    "lost-trace",
    "flipped-or-twisted",
    "parity-swap",
    "cube-scrambled",
    "unsure",
]
RecoveryStatus = Literal["open", "try-now", "saved-for-tomorrow", "resolved"]
MAX_BATCH = 100
MAX_SECONDS = 86400
MAX_COMMENT = 500


class SolveAttemptCreate(BaseModel):
    """One attempt from a device. Unknown fields such as scramble text are dropped."""

    id: str = Field(min_length=1, max_length=128, pattern=r"^[A-Za-z0-9_-]+$")
    mode: AttemptMode
    outcome: AttemptOutcome
    symptom: Optional[AttemptSymptom] = None
    recovery_status: Optional[RecoveryStatus] = None
    deleted: bool = False
    version: int = Field(default=1, ge=1, le=10_000)
    base_version: Optional[int] = Field(default=None, ge=1, le=10_000)
    occurred_at: AwareDatetime
    time_zone: Optional[str] = Field(default=None, max_length=255)
    is_time_zone_fallback: bool = False
    guest_key: Optional[str] = Field(default=None, min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")
    memo_seconds: Optional[float] = None
    execution_seconds: Optional[float] = None
    comment: Optional[str] = Field(default=None, max_length=MAX_COMMENT)

    @field_validator("occurred_at")
    @classmethod
    def check_year(cls, value: datetime) -> datetime:
        if not 2000 <= value.year < 2100:
            raise ValueError("occurred_at is outside the supported years")
        return value

    @field_validator("memo_seconds", "execution_seconds")
    @classmethod
    def check_duration(cls, value: Optional[float]) -> Optional[float]:
        if value is None:
            return None
        if not math.isfinite(value) or value < 0 or value > MAX_SECONDS:
            raise ValueError("duration must be a finite number of seconds from 0 to 86400")
        return value

    @field_validator("comment")
    @classmethod
    def check_comment(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        text = value.strip()
        if len(text) > MAX_COMMENT:
            raise ValueError("comment is too long")
        return text or None


class SolveAttemptBatch(BaseModel):
    """Attempts waiting on one device."""

    version: Literal[1]
    attempts: List[SolveAttemptCreate] = Field(max_length=MAX_BATCH)


class RecoveryLink(BaseModel):
    href: str
    label: str


class RecoveryOffer(BaseModel):
    symptom: str
    hypothesis: str
    next_action: str
    links: List[RecoveryLink]
    mode: Optional[str] = None


class SolveAttemptResponse(BaseModel):
    """A stored attempt. id is the client's stable attempt ID."""

    id: str
    version: int
    mode: AttemptMode
    outcome: AttemptOutcome
    symptom: Optional[AttemptSymptom]
    recovery_status: Optional[RecoveryStatus]
    deleted: bool
    occurred_at: datetime
    time_zone: str
    is_time_zone_fallback: bool
    local_date: date
    memo_seconds: Optional[float] = None
    execution_seconds: Optional[float] = None
    comment: Optional[str] = None
    recovery: Optional[RecoveryOffer] = None


class SolveAttemptResult(BaseModel):
    """What happened to one submitted attempt."""

    id: str
    status: Literal["stored", "duplicate", "conflict", "rejected"]
    attempt: Optional[SolveAttemptResponse]


class SolveAttemptBatchResponse(BaseModel):
    results: List[SolveAttemptResult]


class SolveAttemptListResponse(BaseModel):
    attempts: List[SolveAttemptResponse]
    tombstones: List[SolveAttemptResponse]
