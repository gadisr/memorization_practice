"""Cookie gate for the staging site. Inactive unless STAGE_SITE_PASSWORD is set."""

from __future__ import annotations

import hashlib
import hmac
import html
import os
import time
from http.cookies import SimpleCookie
from urllib.parse import parse_qs

COOKIE = "bld_stage_access"
FORM_PATH = "/__stage_gate"
MAX_AGE = 60 * 60 * 24 * 30
TOKEN_MESSAGE = b"staging-site-access"
MAX_FAILURES = 8
FAILURE_WINDOW_SECONDS = 15 * 60
_failures: dict[str, list[float]] = {}


def configured_password() -> str:
    """Return the staging site password, or empty when the gate is off."""
    return (os.environ.get("STAGE_SITE_PASSWORD") or "").strip()


def gate_enabled() -> bool:
    """True when staging pages and API calls must present the access cookie."""
    return bool(configured_password())


def access_token(password: str | None = None) -> str:
    """Derive the cookie value from the configured password."""
    secret = (password if password is not None else configured_password()).encode()
    return hmac.new(secret, TOKEN_MESSAGE, hashlib.sha256).hexdigest()


def cookie_matches(cookie_header: str | None, password: str | None = None) -> bool:
    """Return True when the request cookie matches the current password."""
    if not cookie_header or not (password if password is not None else configured_password()):
        return False
    jar = SimpleCookie()
    try:
        jar.load(cookie_header)
    except Exception:
        return False
    morsel = jar.get(COOKIE)
    if morsel is None:
        return False
    try:
        return hmac.compare_digest(morsel.value, access_token(password))
    except (TypeError, ValueError):
        return False


def password_matches(candidate: str, password: str | None = None) -> bool:
    """Constant-time comparison of a submitted password."""
    expected = password if password is not None else configured_password()
    if not expected:
        return False
    return hmac.compare_digest(candidate.encode(), expected.encode())


def safe_next_path(value: str | None) -> str:
    """Keep redirects on this origin and away from the gate form itself."""
    if not value:
        return "/"
    path = value.strip()
    if (
        not path.startswith("/")
        or path.startswith("//")
        or "\\" in path
        or path.startswith(FORM_PATH)
        or "://" in path
    ):
        return "/"
    return path


def cookie_header(secure: bool, password: str | None = None) -> str:
    """Build the Set-Cookie header for a successful password entry."""
    parts = [
        f"{COOKIE}={access_token(password)}",
        "Path=/",
        "HttpOnly",
        "SameSite=Lax",
        f"Max-Age={MAX_AGE}",
    ]
    if secure:
        parts.append("Secure")
    return "; ".join(parts)


def request_is_secure(headers, fallback: bool = False) -> bool:
    """Honor the proxy HTTPS flag used by the staging edge."""
    forwarded = ""
    if headers is not None:
        forwarded = headers.get("X-Forwarded-Proto") or headers.get("x-forwarded-proto") or ""
    if forwarded:
        return forwarded.split(",", 1)[0].strip().lower() == "https"
    return fallback


def too_many_failures(client: str, now: float | None = None) -> bool:
    """Return True when this client has exhausted recent password attempts."""
    stamp = time.time() if now is None else now
    recent = [seen for seen in _failures.get(client, []) if stamp - seen < FAILURE_WINDOW_SECONDS]
    _failures[client] = recent
    return len(recent) >= MAX_FAILURES


def record_failure(client: str, now: float | None = None) -> None:
    """Remember a failed password attempt for simple rate limiting."""
    stamp = time.time() if now is None else now
    recent = [seen for seen in _failures.get(client, []) if stamp - seen < FAILURE_WINDOW_SECONDS]
    recent.append(stamp)
    _failures[client] = recent


def clear_failures(client: str) -> None:
    """Drop the failure window after a successful password entry."""
    _failures.pop(client, None)


def read_form_password(body: bytes) -> tuple[str, str]:
    """Parse the password form body into password and next path."""
    fields = parse_qs(body.decode("utf-8", "replace"), keep_blank_values=True)
    password = (fields.get("password") or [""])[0]
    next_path = safe_next_path((fields.get("next") or ["/"])[0])
    return password, next_path


def wants_html(accept: str | None, path: str) -> bool:
    """Show the password page for navigations; other assets get a 401."""
    lowered = (path or "/").split("?", 1)[0].lower()
    if lowered.endswith((".html", "/")) or lowered in {"", "/"}:
        return True
    if "." not in lowered.rsplit("/", 1)[-1]:
        return True
    accept_header = (accept or "").lower()
    return "text/html" in accept_header


def gate_page(next_path: str, error: str = "") -> bytes:
    """Self-contained password form that does not load gated CSS or scripts."""
    safe_next = html.escape(safe_next_path(next_path), quote=True)
    message = f'<p class="error">{html.escape(error)}</p>' if error else ""
    page = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow, noarchive">
  <title>Staging password — BlindfoldCubing</title>
  <style>
    :root {{ color-scheme: dark; }}
    body {{
      margin: 0; min-height: 100vh; display: grid; place-items: center;
      background: #101622; color: #e5e7eb;
      font: 16px/1.5 system-ui, sans-serif;
    }}
    main {{
      width: min(24rem, calc(100% - 2rem));
      padding: 1.5rem; border: 1px solid rgb(255 255 255 / 12%);
      border-radius: 12px; background: #161d2b;
    }}
    h1 {{ margin: 0 0 0.5rem; font-size: 1.25rem; }}
    p {{ margin: 0 0 1rem; color: #cbd5e1; }}
    label {{ display: block; margin-bottom: 0.4rem; font-weight: 600; }}
    input {{
      box-sizing: border-box; width: 100%; min-height: 44px;
      padding: 0.6rem 0.75rem; border-radius: 8px;
      border: 1px solid rgb(255 255 255 / 18%);
      background: #0f1724; color: #f8fafc; font: inherit;
    }}
    button {{
      margin-top: 1rem; width: 100%; min-height: 44px; border: 0;
      border-radius: 8px; background: #155bea; color: white;
      font: 600 16px/1 system-ui, sans-serif; cursor: pointer;
    }}
    .error {{ color: #fca5a5; }}
  </style>
</head>
<body>
  <main>
    <h1>Staging site</h1>
    <p>This develop preview is password protected. Enter the staging password to continue.</p>
    {message}
    <form method="post" action="{FORM_PATH}">
      <input type="hidden" name="next" value="{safe_next}">
      <label for="password">Password</label>
      <input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
      <button type="submit">Enter staging</button>
    </form>
  </main>
</body>
</html>
"""
    return page.encode("utf-8")


def login_redirect(next_path: str) -> str:
    """Location header back to the originally requested page."""
    return safe_next_path(next_path)


def install_api_gate(app) -> None:
    """Reject staging API calls that do not carry the access cookie."""
    if not gate_enabled():
        return

    @app.middleware("http")
    async def staging_site_gate(request, call_next):
        if request.url.path == "/health":
            return await call_next(request)
        if cookie_matches(request.headers.get("cookie")):
            return await call_next(request)
        # FastAPI is not installed in the frontend image, so import it only for the API gate.
        from fastapi.responses import JSONResponse

        return JSONResponse({"detail": "Staging password required"}, status_code=401)
