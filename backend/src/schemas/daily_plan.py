"""Daily plan request and response schemas."""

from datetime import date
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, Field

PlanBudget = Literal["standard", "short"]
StepStatus = Literal["pending", "completed", "skipped"]


class DailyPlanStep(BaseModel):
    id: str = Field(min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")
    kind: str = Field(min_length=1, max_length=32)
    label: str = Field(min_length=1, max_length=160)
    minutes: int = Field(ge=1, le=30)
    href: str = Field(min_length=1, max_length=200)
    reason: Optional[str] = Field(default=None, max_length=240)
    drill_type: Optional[str] = Field(default=None, max_length=50)
    count: Optional[int] = Field(default=None, ge=1, le=50)
    status: StepStatus = "pending"
    activity_id: Optional[str] = Field(default=None, max_length=128)


class DailyPlanPayload(BaseModel):
    plan_id: str = Field(min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")
    local_date: date
    time_zone: str = Field(default="UTC", max_length=64)
    version: int = Field(default=1, ge=1, le=10)
    budget: PlanBudget = "standard"
    minutes: int = Field(ge=1, le=30)
    reason: str = Field(min_length=1, max_length=240)
    steps: List[DailyPlanStep] = Field(max_length=4)
    skipped_all: bool = False


class DailyPlanWrite(BaseModel):
    version: Literal[1]
    plan: DailyPlanPayload


class DailyPlanResponse(BaseModel):
    plan: Optional[Dict[str, Any]]


class CoachingPreference(BaseModel):
    enabled: bool


class CoachingState(BaseModel):
    enabled: bool
    mail_independent: bool = True
