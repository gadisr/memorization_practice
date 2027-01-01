#!/usr/bin/env python3
"""Check the staging password gate without touching a live server."""

from __future__ import annotations

import os
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from http.cookiejar import CookieJar
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))

import site_gate  # noqa: E402


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def request(url: str, data: bytes | None = None, opener=None, method: str | None = None):
    req = urllib.request.Request(url, data=data, method=method)
    if data is not None:
        req.add_header("Content-Type", "application/x-www-form-urlencoded")
    try:
        handle = opener.open(req) if opener else urllib.request.urlopen(req)
        with handle as response:
            return response.status, response.headers, response.read()
    except urllib.error.HTTPError as error:
        return error.code, error.headers, error.read()


def wait_for(url: str) -> None:
    for _ in range(50):
        try:
            urllib.request.urlopen(url, timeout=0.2)
            return
        except Exception:
            time.sleep(0.1)
    raise SystemExit(f"Server did not start: {url}")


def test_helpers() -> None:
    os.environ["STAGE_SITE_PASSWORD"] = "correct-horse"
    assert site_gate.gate_enabled()
    assert site_gate.password_matches("correct-horse")
    assert not site_gate.password_matches("wrong")
    token = site_gate.access_token()
    assert site_gate.cookie_matches(f"{site_gate.COOKIE}={token}")
    assert not site_gate.cookie_matches(f"{site_gate.COOKIE}=nope")
    assert site_gate.safe_next_path("/intro.html") == "/intro.html"
    assert site_gate.safe_next_path("https://evil.example/") == "/"
    assert site_gate.safe_next_path("//evil.example") == "/"
    assert site_gate.wants_html("text/html", "/drill")
    assert not site_gate.wants_html("*/*", "/styles.css")
    page = site_gate.gate_page("/intro.html").decode()
    assert "password" in page and "/intro.html" in page
    os.environ.pop("STAGE_SITE_PASSWORD", None)
    assert not site_gate.gate_enabled()


def test_frontend_gate() -> None:
    port = free_port()
    env = os.environ.copy()
    env["PORT"] = str(port)
    env["STAGE_SITE_PASSWORD"] = "correct-horse"
    env["API_BASE_URL"] = "/api/v1"
    server = subprocess.Popen(
        [sys.executable, "serve.py"],
        cwd=ROOT,
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    base = f"http://127.0.0.1:{port}"
    try:
        wait_for(f"{base}/__stage_health")
        status, _, body = request(f"{base}/")
        assert status == 401, status
        assert b"Enter staging" in body
        status, _, body = request(f"{base}/intro.html")
        assert status == 401 and b"Enter staging" in body
        status, _, body = request(f"{base}/styles.css")
        assert status == 401 and body == b"Staging password required"
        status, _, body = request(f"{base}/__stage_health")
        assert status == 200 and b'window.API_BASE_URL = "/api/v1"' in body

        status, _, body = request(
            f"{base}{site_gate.FORM_PATH}",
            data=b"password=wrong&next=/intro.html",
        )
        assert status == 401 and b"not correct" in body

        jar = CookieJar()
        opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
        status, headers, _ = request(
            f"{base}{site_gate.FORM_PATH}",
            data=b"password=correct-horse&next=/intro.html",
            opener=opener,
        )
        assert status == 200, status
        assert any(cookie.name == site_gate.COOKIE for cookie in jar)
        status, _, body = request(f"{base}/intro.html", opener=opener)
        assert status == 200, status
        assert b"Enter staging" not in body
        status, _, body = request(f"{base}/styles.css", opener=opener)
        assert status == 200, status
    finally:
        server.terminate()
        server.wait(timeout=5)


def test_frontend_open_without_password() -> None:
    port = free_port()
    env = os.environ.copy()
    env.pop("STAGE_SITE_PASSWORD", None)
    env["PORT"] = str(port)
    server = subprocess.Popen(
        [sys.executable, "serve.py"],
        cwd=ROOT,
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        wait_for(f"http://127.0.0.1:{port}/")
        status, _, body = request(f"http://127.0.0.1:{port}/")
        assert status == 200, status
        assert b"Enter staging" not in body
    finally:
        server.terminate()
        server.wait(timeout=5)


def test_api_gate() -> None:
    try:
        from fastapi import FastAPI
        from fastapi.testclient import TestClient
    except ImportError:
        print("Skipping API gate test; FastAPI is not installed")
        return

    os.environ["STAGE_SITE_PASSWORD"] = "correct-horse"
    app = FastAPI()

    @app.get("/health")
    def health():
        return {"status": "healthy"}

    @app.get("/api/v1/ping")
    def ping():
        return {"ok": True}

    site_gate.install_api_gate(app)
    client = TestClient(app)
    assert client.get("/health").status_code == 200
    assert client.get("/api/v1/ping").status_code == 401
    client.cookies.set(site_gate.COOKIE, site_gate.access_token())
    assert client.get("/api/v1/ping").status_code == 200
    os.environ.pop("STAGE_SITE_PASSWORD", None)


if __name__ == "__main__":
    test_helpers()
    test_frontend_gate()
    test_frontend_open_without_password()
    test_api_gate()
    print("Staging site gate tests passed")
