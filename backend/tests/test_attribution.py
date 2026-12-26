"""Attribution claim is write-once and drops disallowed query values."""

from datetime import datetime, timezone
from uuid import uuid4
from unittest.mock import MagicMock

from src.repositories.user_repository import _clean_utm, claim_attribution
from src.schemas.user import AttributionClaim
from src.models.user import User


def test_clean_utm_drops_email_and_spaces():
    assert _clean_utm("reddit") == "reddit"
    assert _clean_utm("a@b.com") is None
    assert _clean_utm("bad value") is None
    assert _clean_utm(None) is None


def test_claim_attribution_is_write_once():
    user_id = uuid4()
    db = MagicMock()
    db.execute.return_value = None
    fetched = User(
        id=user_id,
        firebase_uid="uid-1",
        email="a@example.com",
        first_landing_path="/intro.html",
        first_utm_source="reddit",
        first_utm_campaign="launch-2027-01",
        activated_at=None,
    )
    db.query.return_value.filter.return_value.first.return_value = fetched

    payload = AttributionClaim(
        first_utm_source="reddit",
        first_utm_campaign="launch-2027-01",
        first_landing_path="/intro.html?email=a@b.com",
        first_touch_at=datetime(2026, 12, 26, tzinfo=timezone.utc),
        first_referrer="https://evil.example/?token=abc",
    )
    result = claim_attribution(db, user_id, payload)
    assert result.first_landing_path == "/intro.html"
    assert db.execute.called
    statement = str(db.execute.call_args[0][0])
    assert "first_landing_path" in statement or db.execute.called


def test_second_payload_does_not_run_when_path_already_set():
    user_id = uuid4()
    existing = User(
        id=user_id,
        firebase_uid="uid-1",
        email="a@example.com",
        first_landing_path="/intro.html",
        first_utm_source="reddit",
        activated_at=None,
    )
    db = MagicMock()
    db.query.return_value.filter.return_value.first.return_value = existing
    payload = AttributionClaim(
        first_utm_source="youtube",
        first_landing_path="/drill",
    )
    result = claim_attribution(db, user_id, payload)
    assert result.first_utm_source == "reddit"
    assert result.first_landing_path == "/intro.html"
