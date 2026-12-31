"""Upgrade/downgrade the leads migration on a disposable database."""

import os
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, inspect, text

LEADS_REVISION = "007"
LEADS_PARENT = "006"


def _alembic_config(url: str) -> Config:
    backend_root = Path(__file__).resolve().parents[1]
    config = Config(str(backend_root / "alembic.ini"))
    config.set_main_option("script_location", str(backend_root / "alembic"))
    config.set_main_option("sqlalchemy.url", url)
    return config


@pytest.mark.skipif(not os.environ.get("TEST_DATABASE_URL"), reason="TEST_DATABASE_URL not set")
def test_alembic_upgrade_head_creates_leads():
    url = os.environ["TEST_DATABASE_URL"]
    engine = create_engine(url)
    config = _alembic_config(url)
    command.upgrade(config, "head")
    tables = set(inspect(engine).get_table_names())
    assert "leads" in tables
    columns = {col["name"] for col in inspect(engine).get_columns("leads")}
    assert "email" in columns
    assert "consent_at" in columns
    assert "unsubscribe_token" in columns
    assert "unsubscribed_at" in columns
    leads_migration = ScriptDirectory.from_config(config).get_revision(LEADS_REVISION)
    assert leads_migration.down_revision == LEADS_PARENT
    command.downgrade(config, LEADS_REVISION)
    assert "leads" in set(inspect(engine).get_table_names())
    command.downgrade(config, LEADS_PARENT)
    tables = set(inspect(engine).get_table_names())
    assert "leads" not in tables
    command.upgrade(config, "head")
    with engine.connect() as conn:
        conn.execute(text("SELECT email FROM leads"))
