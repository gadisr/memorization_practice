"""Tracing result request and response schemas."""

from datetime import date, datetime
from typing import List, Literal, Optional

from pydantic import AwareDatetime, BaseModel, Field, field_validator

MAX_BATCH = 100


class TracingResultCreate(BaseModel):
    id: str = Field(min_length=1, max_length=128, pattern=r"^[A-Za-z0-9_-]+$")
    drill_type: Literal["EDGE_TRACING_DRILL", "CORNER_TRACING_DRILL"]
    scramble: str = Field(min_length=1, max_length=80, pattern=r"^[A-Za-z0-9' ]+$")
    is_correct: bool
    is_correction: bool = False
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


class TracingResultBatch(BaseModel):
    version: Literal[1]
    results: List[TracingResultCreate] = Field(max_length=MAX_BATCH)


class TracingResultResponse(BaseModel):
    id: str
    drill_type: str
    scramble: str
    is_correct: bool
    is_correction: bool
    occurred_at: datetime
    time_zone: str
    is_time_zone_fallback: bool
    local_date: date


class TracingResultItem(BaseModel):
    id: str
    status: Literal["stored", "duplicate", "conflict", "rejected"]
    result: Optional[TracingResultResponse]


class TracingResultBatchResponse(BaseModel):
    results: List[TracingResultItem]


class TracingResultListResponse(BaseModel):
    results: List[TracingResultResponse]
