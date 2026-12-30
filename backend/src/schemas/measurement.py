"""Measurement event request and response schemas."""

from datetime import datetime
from typing import List, Literal, Optional

from pydantic import AwareDatetime, BaseModel, Field, field_validator, model_validator

EventKind = Literal[
    "visit",
    "graded_practice",
    "correction",
    "lesson",
    "solve",
    "opt_out",
    "plan_exposure",
    "plan_started",
    "plan_finished",
    "journal",
    "first_attempt",
    "recovery",
    "corrected_success",
    "drill_select",
    "drill_setup",
    "drill_start",
    "first_action",
    "first_answer",
    "drill_cancel",
    "drill_retry",
    "home_exposure",
]
SourceCategory = Literal["guest", "account"]
DrillOutcome = Literal["graded", "saved", "discarded"]
EntrySource = Literal["home", "daily", "lesson", "guide", "catalog", "share", "unknown"]
HomeVariant = Literal["control", "treatment"]

DETAILS_BY_KIND = {
    "visit": set(),
    "graded_practice": {"drill_type", "outcome"},
    "correction": {"drill_type"},
    "lesson": {"lesson"},
    "solve": set(),
    "opt_out": set(),
    "plan_exposure": set(),
    "plan_started": set(),
    "plan_finished": set(),
    "journal": set(),
    "first_attempt": set(),
    "recovery": set(),
    "corrected_success": set(),
    "drill_select": {"drill_type"},
    "drill_setup": {"drill_type"},
    "drill_start": {"drill_type"},
    "first_action": {"drill_type"},
    "first_answer": {"drill_type"},
    "drill_cancel": {"drill_type"},
    "drill_retry": {"drill_type"},
    "home_exposure": set(),
}
ENTRY_SOURCE_KINDS = {
    "visit",
    "graded_practice",
    "drill_select",
    "drill_setup",
    "drill_start",
    "first_action",
    "first_answer",
    "drill_cancel",
    "drill_retry",
    "home_exposure",
}
ATTEMPT_KINDS = {
    "graded_practice",
    "drill_start",
    "first_action",
    "first_answer",
    "drill_cancel",
    "drill_retry",
}
MAX_BATCH = 50
LEARNER_KEY = r"^[A-Za-z0-9_-]{8,64}$"


class MeasurementEventCreate(BaseModel):
    """One event from a device. Unknown fields such as email or answers are dropped."""

    event_id: str = Field(min_length=1, max_length=128, pattern=r"^[A-Za-z0-9_-]+$")
    kind: EventKind
    learner_key: str = Field(min_length=8, max_length=64, pattern=LEARNER_KEY)
    occurred_at: AwareDatetime
    time_zone: Optional[str] = Field(default=None, max_length=255)
    is_time_zone_fallback: bool = False
    source_category: SourceCategory
    activity_id: Optional[str] = Field(default=None, max_length=128, pattern=r"^[A-Za-z0-9_-]+$")
    drill_type: Optional[str] = Field(default=None, max_length=50, pattern=r"^[A-Z_]+$")
    outcome: Optional[DrillOutcome] = None
    lesson: Optional[int] = Field(default=None, ge=1, le=10)
    plan_id: Optional[str] = Field(default=None, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")
    entry_source: Optional[EntrySource] = None
    attempt_id: Optional[str] = Field(default=None, max_length=128, pattern=r"^[A-Za-z0-9_-]+$")
    variant: Optional[HomeVariant] = None

    @field_validator("occurred_at")
    @classmethod
    def check_year(cls, value: datetime) -> datetime:
        if not 2000 <= value.year < 2100:
            raise ValueError("occurred_at is outside the supported years")
        return value

    @model_validator(mode="after")
    def check_details(self) -> "MeasurementEventCreate":
        given = {name for name in ("drill_type", "outcome", "lesson") if getattr(self, name) is not None}
        required = DETAILS_BY_KIND[self.kind]
        if given != required:
            raise ValueError(f"A {self.kind} event needs exactly: {', '.join(sorted(required)) or 'no extra details'}")
        if self.entry_source is not None and self.kind not in ENTRY_SOURCE_KINDS:
            raise ValueError(f"A {self.kind} event cannot carry an entry source")
        if self.attempt_id is not None and self.kind not in ATTEMPT_KINDS:
            raise ValueError(f"A {self.kind} event cannot carry an attempt id")
        if self.kind == "home_exposure" and self.variant is None:
            raise ValueError("A home_exposure event needs a variant")
        if self.variant is not None and self.kind != "home_exposure":
            raise ValueError(f"A {self.kind} event cannot carry a home variant")
        return self


class MeasurementEventBatch(BaseModel):
    """Events waiting on one device."""

    version: Literal[1]
    events: List[MeasurementEventCreate] = Field(max_length=MAX_BATCH)


class MeasurementEventResult(BaseModel):
    """What happened to one submitted event."""

    event_id: str
    status: Literal["stored", "duplicate", "conflict", "rejected"]


class MeasurementEventBatchResponse(BaseModel):
    """One result per submitted event, in order."""

    results: List[MeasurementEventResult]


class GuestBindRequest(BaseModel):
    """Confirmed import of one guest key onto the signed-in account."""

    guest_key: str = Field(min_length=8, max_length=64, pattern=LEARNER_KEY)
    activity_ids: List[str] = Field(default_factory=list, max_length=100)


class OptOutRequest(BaseModel):
    """Stop measuring one guest key and keep the practice path available."""

    learner_key: str = Field(min_length=8, max_length=64, pattern=LEARNER_KEY)
