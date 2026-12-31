"""Practice activity request and response schemas. Mirrors src/storage/practice-activity-local.ts."""

from datetime import date, datetime
from typing import List, Literal, Optional

from pydantic import AwareDatetime, BaseModel, Field, field_validator, model_validator

ActivityKind = Literal["drill", "correction", "lesson", "solve"]
DrillOutcome = Literal["graded", "saved", "discarded"]
SolveSource = Literal["lesson-9", "lesson-10", "journal"]

# The details each kind must carry. Every other detail must be absent.
DETAILS_BY_KIND = {
    "drill": {"drill_type", "outcome"},
    "correction": {"drill_type"},
    "lesson": {"lesson"},
    "solve": {"source"},
}
MAX_BATCH = 100


class PracticeActivityCreate(BaseModel):
    """One activity from a device. Unknown fields, such as answers, are dropped."""

    id: str = Field(min_length=1, max_length=128, pattern=r"^[A-Za-z0-9_-]+$")
    kind: ActivityKind
    occurred_at: AwareDatetime
    time_zone: Optional[str] = Field(default=None, max_length=255)
    is_time_zone_fallback: bool = False
    drill_type: Optional[str] = Field(default=None, max_length=50, pattern=r"^[A-Z_]+$")
    outcome: Optional[DrillOutcome] = None
    lesson: Optional[int] = Field(default=None, ge=1, le=10)
    source: Optional[SolveSource] = None
    withdrawn: bool = False
    guest_key: Optional[str] = Field(default=None, min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")

    @field_validator("occurred_at")
    @classmethod
    def check_year(cls, value: datetime) -> datetime:
        if not 2000 <= value.year < 2100:
            raise ValueError("occurred_at is outside the supported years")
        return value

    @model_validator(mode="after")
    def check_details(self) -> "PracticeActivityCreate":
        given = {name for name in ("drill_type", "outcome", "lesson", "source") if getattr(self, name) is not None}
        if self.withdrawn and self.kind != "solve":
            raise ValueError("Only a solve can be withdrawn")
        if given != DETAILS_BY_KIND[self.kind]:
            raise ValueError(f"A {self.kind} activity needs exactly: {', '.join(sorted(DETAILS_BY_KIND[self.kind]))}")
        return self


class PracticeActivityBatch(BaseModel):
    """Activities waiting on one device."""

    version: Literal[1]
    activities: List[PracticeActivityCreate] = Field(max_length=MAX_BATCH)


class PracticeActivityResponse(BaseModel):
    """A stored activity. id is the client's stable activity ID."""

    id: str
    version: int
    kind: ActivityKind
    occurred_at: datetime
    time_zone: str
    is_time_zone_fallback: bool
    local_date: date
    drill_type: Optional[str]
    outcome: Optional[DrillOutcome]
    lesson: Optional[int]
    source: Optional[str]
    withdrawn: bool = False


class PracticeActivityResult(BaseModel):
    """What happened to one submitted activity.

    conflict: the ID exists with other content, which is unchanged and returned.
    rejected: this guest activity already belongs to another account.
    """

    id: str
    status: Literal["stored", "duplicate", "conflict", "rejected"]
    activity: Optional[PracticeActivityResponse]


class PracticeActivityBatchResponse(BaseModel):
    """One result per submitted activity, in order."""

    results: List[PracticeActivityResult]
