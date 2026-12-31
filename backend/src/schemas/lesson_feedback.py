"""Validation and lesson revision registry. Keep aligned with the frontend registry."""
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

LESSONS = {
    "how-it-works": ("How a blind solve works", 1),
    "letters": ("Letters", 1),
    "tracing-edges": ("Tracing edges", 1),
    "tracing-corners": ("Tracing corners", 1),
    "memorization": ("Memorization", 1),
    "executing-edges": ("Executing edges", 1),
    "executing-corners": ("Executing corners", 1),
    "parity": ("Parity", 1),
    "first-blind-solve": ("Your first blind solve", 1),
    "practice-troubleshooting": ("Practice and troubleshooting", 1),
}
Reason = Literal["confusing", "examples", "explanation", "visuals", "pace", "technical", "other"]


class FeedbackWrite(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    version: int = Field(gt=0)
    expected_revision: int = Field(ge=0)
    rating: int | None = Field(default=None, ge=1, le=5)
    comment: str | None = Field(default=None, max_length=300)
    reasons: list[Reason] = Field(default_factory=list, max_length=7)

    @field_validator("comment", mode="before")
    @classmethod
    def clean_comment(cls, value):
        if isinstance(value, str):
            value = value.replace("\r\n", "\n").replace("\r", "\n").strip()
            if any(ord(char) < 32 and char not in "\n\t" or 0xD800 <= ord(char) <= 0xDFFF for char in value):
                raise ValueError("Invalid comment characters")
            return value or None
        return value

    @model_validator(mode="after")
    def check_content(self):
        if self.rating is None and self.comment is None:
            raise ValueError("Rating or comment required")
        if len(set(self.reasons)) != len(self.reasons) or self.reasons and (self.rating is None or self.rating > 3):
            raise ValueError("Invalid reasons")
        return self
