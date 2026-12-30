"""Optional drill feedback request and response schemas."""

from datetime import date, datetime
from typing import List, Literal, Optional

from pydantic import AwareDatetime, BaseModel, Field, field_validator, model_validator

SourceKind = Literal["session", "notation", "tracing"]
MAX_BATCH = 100
MAX_TAGS = 4
MAX_NOTE = 500

TAGS_BY_DRILL = {
    "EDGE_NOTATION_DRILL": {"sticker-side", "letter-recall", "orientation", "other"},
    "CORNER_NOTATION_DRILL": {"sticker-side", "letter-recall", "orientation", "other"},
    "EDGE_TRACING_DRILL": {"cycle-break", "buffer", "orientation", "lost-trace", "other"},
    "CORNER_TRACING_DRILL": {"cycle-break", "buffer", "orientation", "lost-trace", "other"},
    "FLASH_PAIRS": {"image-recall", "story-link", "lost-memo", "concentration", "other"},
    "EDGE_MEMORIZATION": {"image-recall", "story-link", "lost-memo", "concentration", "other"},
    "CORNER_MEMORIZATION": {"image-recall", "story-link", "lost-memo", "concentration", "other"},
    "ALGORITHM_DRILL": {"finger-tricks", "algorithm", "orientation", "other"},
    "LETTER_EXECUTION": {"setup", "algorithm", "undo", "orientation", "other"},
    "BLIND_SEQUENCE": {"setup", "algorithm", "undo", "orientation", "other"},
}
KIND_BY_DRILL = {
    "EDGE_NOTATION_DRILL": "notation",
    "CORNER_NOTATION_DRILL": "notation",
    "EDGE_TRACING_DRILL": "tracing",
    "CORNER_TRACING_DRILL": "tracing",
    "FLASH_PAIRS": "session",
    "EDGE_MEMORIZATION": "session",
    "CORNER_MEMORIZATION": "session",
    "ALGORITHM_DRILL": "session",
    "LETTER_EXECUTION": "session",
    "BLIND_SEQUENCE": "session",
}


class DrillFeedbackCreate(BaseModel):
    """One optional reflection from a device. Unknown fields are dropped."""

    source_kind: SourceKind
    source_id: str = Field(min_length=1, max_length=128, pattern=r"^[A-Za-z0-9_-]+$")
    drill_type: str = Field(min_length=1, max_length=50, pattern=r"^[A-Z_]+$")
    tags: List[str] = Field(default_factory=list, max_length=MAX_TAGS)
    note: str = Field(default="", max_length=MAX_NOTE)
    deleted: bool = False
    version: int = Field(default=1, ge=1, le=10_000)
    base_version: Optional[int] = Field(default=None, ge=1, le=10_000)
    occurred_at: AwareDatetime
    time_zone: Optional[str] = Field(default=None, max_length=255)
    is_time_zone_fallback: bool = False
    guest_key: Optional[str] = Field(default=None, min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")

    @field_validator("occurred_at")
    @classmethod
    def check_year(cls, value: datetime) -> datetime:
        if not 2000 <= value.year < 2100:
            raise ValueError("occurred_at is outside the supported years")
        return value

    @field_validator("note")
    @classmethod
    def trim_note(cls, value: str) -> str:
        return value.strip()

    @model_validator(mode="after")
    def check_tags(self) -> "DrillFeedbackCreate":
        allowed = TAGS_BY_DRILL.get(self.drill_type)
        expected_kind = KIND_BY_DRILL.get(self.drill_type)
        if not allowed or expected_kind != self.source_kind:
            raise ValueError("Feedback must name a graded drill and its source kind")
        if len(self.tags) != len(set(self.tags)):
            raise ValueError("Each reason can be chosen once")
        if any(tag not in allowed for tag in self.tags):
            raise ValueError("That reason does not belong to this drill")
        return self


class DrillFeedbackBatch(BaseModel):
    version: Literal[1]
    items: List[DrillFeedbackCreate] = Field(max_length=MAX_BATCH)


class DrillFeedbackResponse(BaseModel):
    source_kind: str
    source_id: str
    drill_type: str
    tags: List[str]
    note: str
    deleted: bool
    version: int
    occurred_at: datetime
    time_zone: str
    is_time_zone_fallback: bool
    local_date: date


class DrillFeedbackListResponse(BaseModel):
    items: List[DrillFeedbackResponse]
    tombstones: List[DrillFeedbackResponse]


class DrillFeedbackWriteResult(BaseModel):
    source_kind: str
    source_id: str
    status: str
    item: Optional[DrillFeedbackResponse] = None


class DrillFeedbackBatchResponse(BaseModel):
    results: List[DrillFeedbackWriteResult]
