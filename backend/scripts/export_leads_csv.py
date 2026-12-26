"""Admin CSV export of subscribed leads (excludes unsubscribed_at).

Usage (from backend/ with DATABASE_URL set):

    python -m scripts.export_leads_csv > leads.csv
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from src.core.database import SessionLocal  # noqa: E402
from src.repositories import lead_repository  # noqa: E402


def write_subscribed_leads_csv(out=sys.stdout) -> int:
    """Write subscribed leads to CSV. Returns the row count."""
    db = SessionLocal()
    try:
        leads = lead_repository.list_subscribed_leads(db)
        out.write(lead_repository.format_leads_csv(leads))
        return len(leads)
    finally:
        db.close()


if __name__ == "__main__":
    write_subscribed_leads_csv()
