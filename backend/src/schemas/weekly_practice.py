"""Weekly practice and private challenge payloads."""

from datetime import date
from typing import Dict, Literal, Optional

from pydantic import BaseModel, Field

ChallengeAction = Literal["accept", "edit", "pause", "resume", "cancel"]
ChallengeStatus = Literal["none", "offered", "active", "paused", "lapsed", "cancelled"]


class WeeklyPracticeWrite(BaseModel):
    version: Literal[1]
    today: date
    target: int = Field(ge=1, le=7)


class WeeklyPracticeResponse(BaseModel):
    current_target: int
    pending_target: Optional[int] = None
    pending_from_week: Optional[date] = None
    snapshots: Dict[str, int]


class ChallengeWrite(BaseModel):
    version: Literal[1]
    action: ChallengeAction
    today: date
    end_date: Optional[date] = None


class ChallengeResponse(BaseModel):
    status: ChallengeStatus
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    paused_on: Optional[date] = None
    preselect_offer: bool = False
