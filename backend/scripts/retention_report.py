"""Internal retention aggregate. Not a public learner report.

Usage (from backend/ with DATABASE_URL set):

    python -m scripts.retention_report --as-of 2026-12-28 --cohort-from 2026-12-21 --cohort-to 2026-12-27

The JSON includes the existing first-week, D1, D7 and habit metrics plus an additive
`growth` section (version 1) with the ordered funnel, weekly two-day completers and
drill-return rates. There is no public report route.
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from src.core.database import SessionLocal  # noqa: E402
from src.services.retention_report import build_retention_report, cleanup_measurement_events  # noqa: E402


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Print retention aggregates as JSON.")
    parser.add_argument("--as-of", required=True, type=date.fromisoformat)
    parser.add_argument("--cohort-from", required=True, type=date.fromisoformat)
    parser.add_argument("--cohort-to", required=True, type=date.fromisoformat)
    parser.add_argument("--cleanup", action="store_true", help="Delete events older than the retention window, then report.")
    parser.add_argument("--retain-days", type=int, default=400)
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    db = SessionLocal()
    try:
        if args.cleanup:
            cleanup_measurement_events(db, as_of=args.as_of, retain_days=args.retain_days)
        payload = build_retention_report(
            db, as_of=args.as_of, cohort_from=args.cohort_from, cohort_to=args.cohort_to
        )
        json.dump(payload, sys.stdout, indent=2)
        sys.stdout.write("\n")
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
