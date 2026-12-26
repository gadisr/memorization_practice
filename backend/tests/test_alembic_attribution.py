"""Upgrade and downgrade attribution migration on a disposable database."""

import os
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect, text


def _alembic_config(url: str) -> Config:
    backend_root = Path(__file__).resolve().parents[1]
    config = Config(str(backend_root / "alembic.ini"))
    config.set_main_option("script_location", str(backend_root / "alembic"))
    config.set_main_option("sqlalchemy.url", url)
    return config


@pytest.mark.skipif(not os.environ.get("TEST_DATABASE_URL"), reason="TEST_DATABASE_URL not set")
def test_alembic_upgrade_head_and_downgrade_attribution():
    url = os.environ["TEST_DATABASE_URL"]
    engine = create_engine(url)
    config = _alembic_config(url)
    command.upgrade(config, "head")
    columns = {col["name"] for col in inspect(engine).get_columns("users")}
    assert "first_utm_source" in columns
    assert "first_landing_path" in columns
    assert "activated_at" in columns
    command.downgrade(config, "005")
    columns = {col["name"] for col in inspect(engine).get_columns("users")}
    assert "first_utm_source" not in columns
    command.upgrade(config, "head")
    with engine.connect() as conn:
        conn.execute(text("SELECT first_landing_path FROM users"))
