"""Course progress request and response schemas."""

from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel, Field


class CourseProgressUpdate(BaseModel):
    """Progress sent by one device. The server merges it with the stored row."""

    course_version: int = 3
    started: bool = False
    completed_lessons: List[int] = Field(default_factory=list)
    last_visited_lesson: Optional[int] = None
    last_visited_at: Optional[datetime] = None


class CourseProgressResponse(BaseModel):
    """Merged course progress for the signed-in learner."""

    course_version: int
    started: bool
    completed_lessons: List[int]
    last_visited_lesson: Optional[int]
    last_visited_at: Optional[datetime]
