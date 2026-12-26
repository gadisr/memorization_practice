"""ResendMailer outbound headers and HTTP error logging."""

import io
import logging
import urllib.error
import urllib.request
from unittest.mock import MagicMock, patch

from src.services.mailer import MAILER_USER_AGENT, ResendMailer, _post_json


def _ok_response() -> MagicMock:
    response = MagicMock()
    response.status = 200
    response.__enter__.return_value = response
    response.__exit__.return_value = False
    return response


def test_resend_mailer_sends_explicit_user_agent_and_accept():
    captured: dict[str, urllib.request.Request] = {}

    def fake_urlopen(request, timeout=None):
        captured["request"] = request
        return _ok_response()

    mailer = ResendMailer("re_test_key", "hello@blindfoldcubing.com")
    with patch("src.services.mailer.urllib.request.urlopen", side_effect=fake_urlopen):
        sent = mailer.send_lead_welcome("learner@example.com", "https://example.com/unsub")

    assert sent is True
    request = captured["request"]
    user_agent = request.get_header("User-agent")
    assert user_agent == MAILER_USER_AGENT
    assert user_agent is not None
    assert not user_agent.startswith("Python-urllib")
    assert request.get_header("Accept") == "application/json"
    assert request.get_header("Content-type") == "application/json"
    assert request.get_header("Authorization") == "Bearer re_test_key"


def test_post_json_overrides_default_urllib_user_agent():
    captured: dict[str, urllib.request.Request] = {}

    def fake_urlopen(request, timeout=None):
        captured["request"] = request
        return _ok_response()

    with patch("src.services.mailer.urllib.request.urlopen", side_effect=fake_urlopen):
        assert _post_json("https://api.resend.com/emails", {"ok": True}, {}) is True

    user_agent = captured["request"].get_header("User-agent")
    assert user_agent == "BlindfoldCubing-Mailer/1.0"
    assert "Python-urllib" not in user_agent


def test_post_json_logs_http_error_body_without_api_key(caplog):
    api_key = "re_super_secret_key"
    error = urllib.error.HTTPError(
        "https://api.resend.com/emails",
        403,
        "Forbidden",
        hdrs=None,
        fp=io.BytesIO(b"error code: 1010"),
    )

    with (
        patch("src.services.mailer.urllib.request.urlopen", side_effect=error),
        caplog.at_level(logging.ERROR, logger="src.services.mailer"),
    ):
        sent = _post_json(
            "https://api.resend.com/emails",
            {"ok": True},
            {"Authorization": f"Bearer {api_key}"},
        )

    assert sent is False
    log_text = caplog.text
    assert "403" in log_text
    assert "error code: 1010" in log_text
    assert api_key not in log_text
    assert "Bearer re_" not in log_text
