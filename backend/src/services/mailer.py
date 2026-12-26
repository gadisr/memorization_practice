"""Thin mailer interface. No-op unless a provider API key is configured."""

import json
import logging
import urllib.error
import urllib.request
from typing import Protocol

logger = logging.getLogger(__name__)

SPEFFZ_SHEET_URL = "https://blindfoldcubing.com/guides/speffz-notation.html"
MAILER_USER_AGENT = "BlindfoldCubing-Mailer/1.0"
_HTTP_ERROR_BODY_LIMIT = 500


class Mailer(Protocol):
    """Send transactional lead email. Return True when the provider accepted it."""

    def send_lead_welcome(self, email: str, unsubscribe_url: str) -> bool:
        """Email the Speffz sheet link and 7-day plan."""
        ...


class NoOpMailer:
    """Default when no provider env var is set. Does not claim mail was sent."""

    def send_lead_welcome(self, email: str, unsubscribe_url: str) -> bool:
        logger.info("Mailer not configured; skipping welcome email")
        return False


class ResendMailer:
    """Resend HTTP API adapter (https://api.resend.com/emails)."""

    def __init__(self, api_key: str, from_address: str) -> None:
        self.api_key = api_key
        self.from_address = from_address

    def send_lead_welcome(self, email: str, unsubscribe_url: str) -> bool:
        body = {
            "from": self.from_address,
            "to": [email],
            "subject": "Your Speffz sheet and 7-day path to a first blind solve",
            "html": _welcome_html(unsubscribe_url),
        }
        return _post_json(
            "https://api.resend.com/emails",
            body,
            {"Authorization": f"Bearer {self.api_key}"},
        )


class BrevoMailer:
    """Brevo (Sendinblue) HTTP API adapter."""

    def __init__(self, api_key: str, from_address: str, from_name: str = "BlindfoldCubing") -> None:
        self.api_key = api_key
        self.from_address = from_address
        self.from_name = from_name

    def send_lead_welcome(self, email: str, unsubscribe_url: str) -> bool:
        body = {
            "sender": {"email": self.from_address, "name": self.from_name},
            "to": [{"email": email}],
            "subject": "Your Speffz sheet and 7-day path to a first blind solve",
            "htmlContent": _welcome_html(unsubscribe_url),
        }
        return _post_json(
            "https://api.brevo.com/v3/smtp/email",
            body,
            {"api-key": self.api_key},
        )


def _welcome_html(unsubscribe_url: str) -> str:
    return (
        "<p>Here is your printable Speffz sheet and a 7-day path to a first blind solve.</p>"
        f"<p><a href=\"{SPEFFZ_SHEET_URL}\">Print the Speffz sheet</a></p>"
        "<p>The full 7-day plan is also on the confirmation page so you can start now.</p>"
        f"<p><a href=\"{unsubscribe_url}\">Unsubscribe</a></p>"
    )


def _redact_secrets(text: str, headers: dict[str, str]) -> str:
    """Strip provider credentials from log snippets if they appear in a response."""
    secrets: list[str] = []
    for key, value in headers.items():
        if not value:
            continue
        if key.lower() in {"authorization", "api-key"}:
            secrets.append(value)
            if value.lower().startswith("bearer "):
                token = value.split(" ", 1)[1]
                if token:
                    secrets.append(token)
    for secret in secrets:
        text = text.replace(secret, "[redacted]")
    return text


def _http_error_body_snippet(exc: urllib.error.HTTPError, headers: dict[str, str]) -> str:
    try:
        raw = exc.read()
    except OSError:
        raw = b""
    snippet = raw.decode("utf-8", errors="replace")[:_HTTP_ERROR_BODY_LIMIT]
    return _redact_secrets(snippet, headers)


def _post_json(url: str, body: dict, headers: dict[str, str]) -> bool:
    request = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Accept": "application/json",
            **headers,
            "User-Agent": MAILER_USER_AGENT,
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            return 200 <= response.status < 300
    except urllib.error.HTTPError as exc:
        snippet = _http_error_body_snippet(exc, headers)
        logger.error(
            "Lead welcome email failed: HTTP %s %s body=%s",
            exc.code,
            exc.reason,
            snippet,
        )
        return False
    except urllib.error.URLError as exc:
        logger.error("Lead welcome email failed: %s", exc)
        return False


def get_mailer() -> Mailer:
    """Pick Resend, then Brevo, else no-op."""
    from ..core.config import settings

    from_address = settings.MAIL_FROM or "hello@blindfoldcubing.com"
    if settings.RESEND_API_KEY:
        return ResendMailer(settings.RESEND_API_KEY, from_address)
    if settings.BREVO_API_KEY:
        return BrevoMailer(settings.BREVO_API_KEY, from_address)
    return NoOpMailer()
