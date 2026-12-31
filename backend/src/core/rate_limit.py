"""Simple in-process rate limiter for public endpoints."""

import time
from collections import defaultdict, deque
from typing import Deque, DefaultDict

from fastapi import HTTPException, Request, status

_hits: DefaultDict[str, Deque[float]] = defaultdict(deque)


def check_rate_limit(
    request: Request,
    *,
    key_prefix: str,
    max_hits: int = 10,
    window_seconds: int = 3600,
    actor: str | None = None,
) -> None:
    """Reject when this client exceeds max_hits in the window."""
    client = request.client.host if request.client else "unknown"
    key = f"{key_prefix}:{actor if actor is not None else client}"
    now = time.monotonic()
    bucket = _hits[key]
    cutoff = now - window_seconds
    while bucket and bucket[0] < cutoff:
        bucket.popleft()
    if len(bucket) >= max_hits:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many requests. Try again later.",
        )
    bucket.append(now)


def reset_rate_limits() -> None:
    """Clear buckets (tests)."""
    _hits.clear()
