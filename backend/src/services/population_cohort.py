"""Rules a future community statistic must meet. No route uses or exposes these values.

A cohort holds one value per learner, the median of their sessions in one drill configuration
over 28 days, and exists only with at least 30 distinct learners.
"""

from dataclasses import dataclass
from datetime import datetime, timedelta
from statistics import median
from typing import Dict, Iterable, List, Optional, Sequence, Tuple

MIN_COHORT_LEARNERS = 30
COHORT_WINDOW_DAYS = 28


@dataclass(frozen=True)
class CohortConfiguration:
    """Sessions are comparable only when all three match."""

    drill_type: str
    size: int
    mode: str


@dataclass(frozen=True)
class CohortSample:
    """One session's accuracy or time."""

    learner_id: str
    configuration: CohortConfiguration
    value: float
    occurred_at: datetime


def build_cohort(
    samples: Iterable[CohortSample], *, configuration: CohortConfiguration, as_of: datetime
) -> Optional[Tuple[float, ...]]:
    """Return one sorted value per learner, or None when too few learners qualify."""
    window_start = as_of - timedelta(days=COHORT_WINDOW_DAYS)
    values_by_learner: Dict[str, List[float]] = {}
    for sample in samples:
        if sample.configuration == configuration and window_start <= sample.occurred_at <= as_of:
            values_by_learner.setdefault(sample.learner_id, []).append(float(sample.value))
    if len(values_by_learner) < MIN_COHORT_LEARNERS:
        return None
    return tuple(sorted(median(values) for values in values_by_learner.values()))


def quantile(sorted_values: Sequence[float], share: float) -> float:
    """Interpolated quantile of ascending values. The fastest 10% of times end at share 0.10."""
    position = (len(sorted_values) - 1) * share
    lower = int(position)
    upper = min(lower + 1, len(sorted_values) - 1)
    return sorted_values[lower] + (position - lower) * (sorted_values[upper] - sorted_values[lower])


def share_at_or_better(values: Sequence[float], value: float, *, lower_is_better: bool) -> float:
    """Share of learners at least as good as this value. Tied learners all count, so ties never flatter."""
    is_as_good = (lambda other: other <= value) if lower_is_better else (lambda other: other >= value)
    return sum(1 for other in values if is_as_good(other)) / len(values)
