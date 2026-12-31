"""Alembic 018 chain, schema contract and local upgrade rollback without PostgreSQL."""

from pathlib import Path
from uuid import uuid4

from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, inspect, text

from src.models.measurement_event import MeasurementEvent

HEAD = "018"
PARENT = "017"
PRIOR_STAMP = "007"
JOURNEY_FIELDS = {"entry_source": 16, "attempt_id": 128, "variant": 32}
LEGACY_COLUMNS = (
    "id",
    "event_id",
    "version",
    "kind",
    "learner_key",
    "user_id",
    "occurred_at",
    "time_zone",
    "is_time_zone_fallback",
    "local_date",
    "source_category",
    "activity_id",
    "drill_type",
    "lesson",
    "plan_id",
    "outcome",
    "received_at",
)
PRIOR_SQLITE_SCHEMA = (
    "CREATE TABLE users (id CHAR(36) PRIMARY KEY, firebase_uid TEXT NOT NULL, email TEXT NOT NULL)",
    "CREATE TABLE course_progress (user_id CHAR(36) PRIMARY KEY, course_version INTEGER, started BOOLEAN,"
    " completed_lessons TEXT, last_visited_lesson INTEGER, last_visited_at TIMESTAMP)",
    "CREATE TABLE leads (id CHAR(36) PRIMARY KEY, email TEXT NOT NULL, consent_at TIMESTAMP,"
    " consent_version TEXT, unsubscribe_token TEXT)",
    "CREATE TABLE sessions (id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL, session_date TIMESTAMP,"
    " drill_type TEXT, pair_count INTEGER, pairs TEXT, timings TEXT, average_time NUMERIC,"
    " recall_accuracy NUMERIC, notes TEXT)",
    "CREATE TABLE notation_sessions (id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL,"
    " session_date TIMESTAMP, drill_type TEXT, attempts TEXT, total_pieces INTEGER,"
    " correct_count INTEGER, accuracy NUMERIC, average_time NUMERIC, notes TEXT)",
)


def _alembic_config(url: str) -> Config:
    backend_root = Path(__file__).resolve().parents[1]
    config = Config(str(backend_root / "alembic.ini"))
    config.set_main_option("script_location", str(backend_root / "alembic"))
    config.set_main_option("sqlalchemy.url", url)
    return config


def _sqlite_from_007(tmp_path, monkeypatch, name: str):
    url = f"sqlite:///{tmp_path / name}"
    monkeypatch.setenv("DATABASE_URL", url)
    engine = create_engine(url)
    with engine.begin() as connection:
        for statement in PRIOR_SQLITE_SCHEMA:
            connection.execute(text(statement))
    config = _alembic_config(url)
    command.stamp(config, PRIOR_STAMP)
    return engine, config


def _column_map(engine):
    return {column["name"]: column for column in inspect(engine).get_columns("measurement_events")}


def _legacy_rows(engine):
    columns = ", ".join(LEGACY_COLUMNS)
    with engine.connect() as connection:
        return connection.execute(
            text(f"SELECT {columns} FROM measurement_events ORDER BY event_id")
        ).all()


def _insert_legacy(engine, event_id: str) -> None:
    with engine.begin() as connection:
        connection.execute(
            text(
                """
                INSERT INTO measurement_events (
                    id, event_id, version, kind, learner_key, occurred_at, time_zone,
                    is_time_zone_fallback, local_date, source_category
                ) VALUES (
                    :id, :event_id, 1, 'visit', 'fixture01', '2026-12-21 12:00:00', 'UTC',
                    0, '2026-12-21', 'guest'
                )
                """
            ),
            {"id": str(uuid4()), "event_id": event_id},
        )


def _assert_journey_contract(columns) -> None:
    for name, length in JOURNEY_FIELDS.items():
        column = columns[name]
        assert column["nullable"] is True
        assert getattr(column["type"], "length", None) == length


def test_revision_018_remains_in_linear_chain_after_017():
    script = ScriptDirectory.from_config(_alembic_config("sqlite://"))
    assert script.get_current_head() == "019"
    assert list(script.get_heads()) == ["019"]
    assert script.get_revision("019").down_revision == HEAD
    revision = script.get_revision(HEAD)
    assert revision.down_revision == PARENT
    assert script.get_revision(PARENT).down_revision == "016"
    seen = []
    current = HEAD
    while current is not None:
        seen.append(current)
        down = script.get_revision(current).down_revision
        current = down if isinstance(down, str) or down is None else None
        if isinstance(down, tuple):
            raise AssertionError("published history must stay linear")
    assert seen[0] == HEAD
    assert PARENT in seen
    assert seen[-1] == "001"


def test_orm_matches_the_three_nullable_journey_fields():
    columns = MeasurementEvent.__table__.c
    for name, length in JOURNEY_FIELDS.items():
        column = columns[name]
        assert column.nullable is True
        assert column.type.length == length
    for name in LEGACY_COLUMNS:
        assert name in columns


def test_sqlite_017_to_018_preserves_rows_and_rolls_back(tmp_path, monkeypatch):
    engine, config = _sqlite_from_007(tmp_path, monkeypatch, "journey-018.db")
    command.upgrade(config, PARENT)
    before_columns = _column_map(engine)
    for name in JOURNEY_FIELDS:
        assert name not in before_columns
    _insert_legacy(engine, "legacy-visit")
    before_rows = _legacy_rows(engine)
    assert len(before_rows) == 1

    command.upgrade(config, HEAD)
    after_columns = _column_map(engine)
    assert set(after_columns) == set(before_columns) | set(JOURNEY_FIELDS)
    _assert_journey_contract(after_columns)
    assert _legacy_rows(engine) == before_rows
    with engine.connect() as connection:
        legacy = connection.execute(
            text(
                "SELECT entry_source, attempt_id, variant FROM measurement_events"
                " WHERE event_id = 'legacy-visit'"
            )
        ).one()
        assert tuple(legacy) == (None, None, None)
        version = connection.execute(text("SELECT version_num FROM alembic_version")).scalar()
        assert version == HEAD

    with engine.begin() as connection:
        connection.execute(
            text(
                """
                INSERT INTO measurement_events (
                    id, event_id, version, kind, learner_key, occurred_at, time_zone,
                    is_time_zone_fallback, local_date, source_category,
                    entry_source, attempt_id, variant
                ) VALUES (
                    :id, 'current-start', 1, 'drill_start', 'fixture01',
                    '2026-12-21 12:05:00', 'UTC', 0, '2026-12-21', 'guest',
                    'home', 'sample', 'treatment'
                )
                """
            ),
            {"id": str(uuid4())},
        )
        stored = connection.execute(
            text(
                "SELECT entry_source, attempt_id, variant FROM measurement_events"
                " WHERE event_id = 'current-start'"
            )
        ).one()
        assert tuple(stored) == ("home", "sample", "treatment")

    saved_rows = _legacy_rows(engine)
    command.downgrade(config, PARENT)
    down_columns = _column_map(engine)
    for name in JOURNEY_FIELDS:
        assert name not in down_columns
    assert set(down_columns) == set(before_columns)
    assert _legacy_rows(engine) == saved_rows
    with engine.connect() as connection:
        assert connection.execute(text("SELECT version_num FROM alembic_version")).scalar() == PARENT

    command.upgrade(config, HEAD)
    restored = _column_map(engine)
    assert set(restored) == set(before_columns) | set(JOURNEY_FIELDS)
    _assert_journey_contract(restored)
    assert _legacy_rows(engine) == saved_rows
    with engine.connect() as connection:
        reset = connection.execute(
            text(
                "SELECT event_id, entry_source, attempt_id, variant"
                " FROM measurement_events ORDER BY event_id"
            )
        ).all()
        assert [tuple(row) for row in reset] == [
            ("current-start", None, None, None),
            ("legacy-visit", None, None, None),
        ]
    engine.dispose()
