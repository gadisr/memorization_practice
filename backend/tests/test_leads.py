"""LC-1: consent, duplicates, mailer no-op, CSV excludes unsubscribed."""

import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from uuid import uuid4

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from src.api.routes import leads as leads_routes
from src.repositories.lead_repository import format_leads_csv
from src.schemas.lead import LeadCreate
from src.services.mailer import NoOpMailer


def test_invalid_email_is_rejected():
    with pytest.raises(ValidationError):
        LeadCreate(email="not-an-email", consent=True)


def test_email_is_lowercased():
    payload = LeadCreate(email="Alex@Example.COM", consent=True)
    assert payload.email == "alex@example.com"


def test_consent_required_on_submit():
    payload = LeadCreate(email="learner@example.com", consent=False)
    request = MagicMock()
    db = MagicMock()

    with pytest.raises(HTTPException) as exc:
        asyncio.run(leads_routes.create_lead(payload, request, db))
    assert exc.value.status_code == 400
    assert "Consent" in str(exc.value.detail)


def test_duplicate_email_does_not_send_second_email():
    payload = LeadCreate(
        email="learner@example.com",
        consent=True,
        first_utm_source="reddit",
        first_utm_campaign="launch-2027-01",
        source_page="/intro.html",
    )
    request = MagicMock()
    db = MagicMock()
    existing = SimpleNamespace(email="learner@example.com", unsubscribe_token="tok")
    mailer = MagicMock()

    with (
        patch.object(leads_routes, "check_rate_limit"),
        patch.object(leads_routes.lead_repository, "create_lead", return_value=(existing, False)),
        patch.object(leads_routes, "get_mailer", return_value=mailer),
    ):
        result = asyncio.run(leads_routes.create_lead(payload, request, db))

    assert result.ok is True
    assert result.email_sent is False
    mailer.send_lead_welcome.assert_not_called()


def test_new_lead_mailer_failure_returns_email_sent_false():
    payload = LeadCreate(email="new@example.com", consent=True)
    request = MagicMock()
    db = MagicMock()
    lead = SimpleNamespace(email="new@example.com", unsubscribe_token="tok")
    mailer = MagicMock()
    mailer.send_lead_welcome.side_effect = RuntimeError("provider down")

    with (
        patch.object(leads_routes, "check_rate_limit"),
        patch.object(leads_routes.lead_repository, "create_lead", return_value=(lead, True)),
        patch.object(leads_routes, "get_mailer", return_value=mailer),
    ):
        result = asyncio.run(leads_routes.create_lead(payload, request, db))

    assert result.ok is True
    assert result.email_sent is False


def test_noop_mailer_does_not_claim_send():
    assert NoOpMailer().send_lead_welcome("a@b.com", "https://example.com/unsub") is False


def test_csv_export_excludes_unsubscribed():
    subscribed = SimpleNamespace(
        email="keep@example.com",
        experience_level="beginner",
        source_page="/",
        first_utm_source="reddit",
        first_utm_medium="social",
        first_utm_campaign="launch-2027-01",
        first_landing_path="/intro.html",
        created_at=datetime(2026, 12, 26, tzinfo=timezone.utc),
        consent_version="lc1-v1",
        unsubscribed_at=None,
        id=uuid4(),
    )
    unsubscribed = SimpleNamespace(
        email="gone@example.com",
        experience_level=None,
        source_page="/",
        first_utm_source=None,
        first_utm_medium=None,
        first_utm_campaign=None,
        first_landing_path="/",
        created_at=datetime(2026, 12, 26, tzinfo=timezone.utc),
        consent_version="lc1-v1",
        unsubscribed_at=datetime(2026, 12, 27, tzinfo=timezone.utc),
        id=uuid4(),
    )
    csv_text = format_leads_csv([subscribed, unsubscribed])
    assert "keep@example.com" in csv_text
    assert "gone@example.com" not in csv_text
    assert "unsubscribed" not in csv_text.lower() or "gone@" not in csv_text
