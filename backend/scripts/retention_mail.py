"""Synthetic dry-run for the optional mail sequence. Never sends.

Usage (from backend/):

    python -m scripts.retention_mail --dry-run --as-of 2026-06-14T22:00:00Z --synthetic
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from src.services.mail_templates import render_recap, render_reminder, render_welcome  # noqa: E402
from src.services.mailer import FakeMailer, sequence_enabled  # noqa: E402


SYNTHETIC = [
    {
        "email": "synthetic-welcome@example.test",
        "kind": "welcome",
        "token": "synthetic-welcome-token",
    },
    {
        "email": "synthetic-reminder@example.test",
        "kind": "reminder",
        "token": "synthetic-reminder-token",
    },
    {
        "email": "synthetic-recap@example.test",
        "kind": "recap",
        "token": "synthetic-recap-token",
    },
]


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Print a synthetic mail-sequence dry run.")
    parser.add_argument("--dry-run", action="store_true", default=True, help="Required. Live send is not supported.")
    parser.add_argument("--as-of", required=True, help="UTC instant, e.g. 2026-06-14T22:00:00Z")
    parser.add_argument("--synthetic", action="store_true", help="Use built-in synthetic recipients only.")
    return parser.parse_args(argv)


def _render(row: dict) -> dict:
    if row["kind"] == "welcome":
        rendered = render_welcome(token=row["token"], next_lesson=None, personalize=False)
    elif row["kind"] == "reminder":
        rendered = render_reminder(token=row["token"], due_count=0, due_label=None)
    else:
        rendered = render_recap(token=row["token"], learning_days=3, comparable_gain=None)
    return {
        "email": row["email"],
        "kind": row["kind"],
        "subject": rendered["subject"],
        "html": rendered["html"],
        "headers": rendered["headers"],
    }


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    if not args.synthetic:
        print("Refusing to inspect real addresses. Pass --synthetic.", file=sys.stderr)
        return 2
    as_of = datetime.fromisoformat(args.as_of.replace("Z", "+00:00"))
    if as_of.tzinfo is None:
        as_of = as_of.replace(tzinfo=timezone.utc)
    mailer = FakeMailer()
    payload = {
        "dry_run": True,
        "as_of": as_of.isoformat(),
        "sequence_enabled": sequence_enabled(),
        "provider": "fake",
        "sent": mailer.sent,
        "messages": [_render(row) for row in SYNTHETIC],
    }
    json.dump(payload, sys.stdout, indent=2)
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
