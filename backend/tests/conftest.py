"""Put the backend package on sys.path for pytest."""

import os
import sys
from pathlib import Path

os.environ.setdefault(
    "DATABASE_URL",
    "postgresql+psycopg2://bld_user:bld_password@localhost:5432/bld_trainer",
)
os.environ.setdefault("FIREBASE_PROJECT_ID", "test")

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
