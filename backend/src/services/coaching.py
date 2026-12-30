"""Coaching availability. Independent of mail keys and of outbound delivery."""

from ..core.config import settings


def coaching_enabled() -> bool:
    """The reversible server switch. Mail credentials never turn coaching on or off."""
    return bool(getattr(settings, "COACHING_ENABLED", True))
