"""Skill evidence request and response schemas."""

from datetime import date, datetime
from typing import List, Literal, Optional

from pydantic import AwareDatetime, BaseModel, Field, field_validator

SkillKind = Literal[
    "execution-edges",
    "execution-corners",
    "parity-odd",
    "parity-even",
    "parity-practice",
]
MAX_BATCH = 20


class SkillEvidenceCreate(BaseModel):
    """One confirmation from a device."""

    id: str = Field(min_length=1, max_length=128, pattern=r"^[A-Za-z0-9_-]+$")
    kind: SkillKind
    confirmed: bool
    scramble: Optional[str] = Field(default=None, max_length=80, pattern=r"^[A-Za-z0-9' ]+$")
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


class SkillEvidenceBatch(BaseModel):
    version: Literal[1]
    evidence: List[SkillEvidenceCreate] = Field(max_length=MAX_BATCH)


class SkillEvidenceResponse(BaseModel):
    id: str
    kind: SkillKind
    confirmed: bool
    scramble: Optional[str]
    occurred_at: datetime
    time_zone: str
    is_time_zone_fallback: bool
    local_date: date


class SkillEvidenceResult(BaseModel):
    id: str
    status: Literal["stored", "duplicate", "conflict", "rejected"]
    evidence: Optional[SkillEvidenceResponse]


class SkillEvidenceBatchResponse(BaseModel):
    results: List[SkillEvidenceResult]


class SkillEvidenceListResponse(BaseModel):
    evidence: List[SkillEvidenceResponse]
