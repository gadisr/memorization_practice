"""Upgrade, downgrade and re-upgrade the retention migrations over existing data."""

import os
from pathlib import Path
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.exc import IntegrityError

ACTIVITY_REVISION = "008"
PRIOR_HEAD = "007"
FOLLOWUP_PRIOR_HEAD = "014"
HEAD = "019"
SESSION_TABLES = ("sessions", "notation_sessions")
CHAIN = ("008", "009", "010", "011", "012", "013", "014", "015", "016", "017", "018", "019")
HEAD_TABLES = (
    "practice_activities",
    "measurement_events",
    "measurement_guest_bindings",
    "measurement_opt_outs",
    "sticker_review_events",
    "solve_attempts",
    "skill_evidence",
    "daily_plans",
    "tracing_results",
    "weekly_practice",
    "personal_challenges",
    "mail_subscriptions",
    "mail_deliveries",
    "drill_feedback",
    "lesson_feedback",
)

# The columns this migration touches, as revision 007 left them. SQLite cannot run revision 001.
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


def _insert(connection, table: str, **values) -> None:
    columns, parameters = ", ".join(values), ", ".join(f":{name}" for name in values)
    connection.execute(text(f"INSERT INTO {table} ({columns}) VALUES ({parameters})"), values)


def _seed_prior_data(engine, user_id: str) -> None:
    """One learner with two sessions of each kind, undated lessons and a lead."""
    with engine.begin() as connection:
        _insert(connection, "users", id=user_id, firebase_uid=user_id, email=f"{user_id}@example.com")
        _insert(
            connection, "course_progress", user_id=user_id, course_version=3, started=True,
            completed_lessons="[1, 2, 9]", last_visited_lesson=9, last_visited_at="2026-06-01 12:00:00+00:00",
        )
        _insert(
            connection, "leads", id=str(uuid4()), email=f"lead-{user_id}@example.com",
            consent_at="2026-06-01 12:00:00+00:00", consent_version="lc1-v1", unsubscribe_token=uuid4().hex,
        )
        for _ in range(2):
            shared = {"user_id": user_id, "session_date": "2026-06-01 12:00:00+00:00", "average_time": 2}
            _insert(
                connection, "sessions", id=str(uuid4()), drill_type="FLASH_PAIRS", pair_count=8,
                pairs="[]", timings="[2]", recall_accuracy=75, notes="legacy pair note", **shared,
            )
            _insert(
                connection, "notation_sessions", id=str(uuid4()), drill_type="EDGE_NOTATION_DRILL",
                attempts="[]", total_pieces=24, correct_count=18, accuracy=75, notes="legacy letter note", **shared,
            )


def _prior_data(engine, user_id: str) -> dict:
    """The seeded values, read by columns that exist on both sides of the migration."""
    queries = {
        "sessions": "SELECT id, session_date, recall_accuracy, notes FROM sessions WHERE user_id = :id ORDER BY id",
        "notation": "SELECT id, session_date, accuracy, notes FROM notation_sessions WHERE user_id = :id ORDER BY id",
        "course": "SELECT completed_lessons, last_visited_at FROM course_progress WHERE user_id = :id",
        "leads": "SELECT consent_at, unsubscribe_token FROM leads WHERE email = 'lead-' || :id || '@example.com'",
    }
    with engine.connect() as connection:
        return {
            name: [tuple(map(str, row)) for row in connection.execute(text(query), {"id": user_id})]
            for name, query in queries.items()
        }


def _insert_activity(connection, user_id: str, activity_id: str, guest_key=None) -> None:
    _insert(
        connection, "practice_activities", id=str(uuid4()), user_id=user_id, activity_id=activity_id,
        version=1, kind="solve", occurred_at="2026-06-02 12:00:00+00:00", time_zone="UTC",
        is_time_zone_fallback=False, local_date="2026-06-02", source="lesson-9", guest_key=guest_key,
    )


def _assert_upgraded(engine, user_id: str, before: dict) -> None:
    assert _prior_data(engine, user_id) == before
    tables = set(inspect(engine).get_table_names())
    for table in HEAD_TABLES:
        assert table in tables
    columns = {table: {column["name"] for column in inspect(engine).get_columns(table)} for table in SESSION_TABLES}
    for table in SESSION_TABLES:
        assert "client_session_id" in columns[table]
        assert "discarded_at" in columns[table]
    user_columns = {column["name"] for column in inspect(engine).get_columns("users")}
    assert "coaching_enabled" in user_columns
    assert "email_verified" in user_columns
    assert "withdrawn" in {column["name"] for column in inspect(engine).get_columns("practice_activities")}
    attempt_columns = {column["name"] for column in inspect(engine).get_columns("solve_attempts")}
    assert {"memo_seconds", "execution_seconds", "comment"} <= attempt_columns
    measurement_columns = {column["name"] for column in inspect(engine).get_columns("measurement_events")}
    assert {"entry_source", "attempt_id", "variant"} <= measurement_columns
    with engine.connect() as connection:
        # Existing lessons and sessions are not given an invented date or ID
        assert connection.execute(text("SELECT COUNT(*) FROM practice_activities")).scalar() == 0
        assert connection.execute(text("SELECT COUNT(*) FROM measurement_events")).scalar() == 0
        assert connection.execute(text("SELECT COUNT(*) FROM sticker_review_events")).scalar() == 0
        assert connection.execute(text("SELECT COUNT(*) FROM solve_attempts")).scalar() == 0
        assert connection.execute(text("SELECT COUNT(*) FROM daily_plans")).scalar() == 0
        assert connection.execute(text("SELECT COUNT(*) FROM weekly_practice")).scalar() == 0
        assert connection.execute(text("SELECT COUNT(*) FROM mail_subscriptions")).scalar() == 0
        assert connection.execute(text("SELECT COUNT(*) FROM drill_feedback")).scalar() == 0
        for table in SESSION_TABLES:
            ids = connection.execute(text(f"SELECT client_session_id FROM {table} WHERE user_id = :id"), {"id": user_id})
            assert ids.scalars().all() == [None, None]
        coaching = connection.execute(text("SELECT coaching_enabled FROM users WHERE id = :id"), {"id": user_id}).scalar()
        verified = connection.execute(text("SELECT email_verified FROM users WHERE id = :id"), {"id": user_id}).scalar()
        assert coaching in (True, 1)
        assert verified in (False, 0)

    with engine.begin() as connection:
        _insert_activity(connection, user_id, "solve-1", guest_key="guest-a")
        _insert_activity(connection, user_id, "solve-2")
    for activity_id, guest_key in (("solve-1", None), ("solve-1", "guest-a")):
        with pytest.raises(IntegrityError), engine.begin() as connection:
            _insert_activity(connection, user_id, activity_id, guest_key=guest_key)


def _assert_downgraded(engine, user_id: str, before: dict) -> None:
    tables = set(inspect(engine).get_table_names())
    for table in HEAD_TABLES:
        assert table not in tables
    for table in SESSION_TABLES:
        assert "client_session_id" not in {column["name"] for column in inspect(engine).get_columns(table)}
    user_columns = {column["name"] for column in inspect(engine).get_columns("users")}
    assert "coaching_enabled" not in user_columns
    assert "email_verified" not in user_columns
    assert "leads" in tables
    assert _prior_data(engine, user_id) == before


def _round_trip(config: Config, engine, user_id: str) -> None:
    """Start at the prior head with data. Finish at head."""
    _seed_prior_data(engine, user_id)
    before = _prior_data(engine, user_id)
    assert [len(before[name]) for name in ("sessions", "notation", "course", "leads")] == [2, 2, 1, 1]

    command.upgrade(config, "head")
    _assert_upgraded(engine, user_id, before)

    command.downgrade(config, PRIOR_HEAD)
    _assert_downgraded(engine, user_id, before)

    command.upgrade(config, "head")
    _assert_upgraded(engine, user_id, before)


def _seed_followup_prior_rows(engine, user_id: str) -> dict[str, str]:
    """Keep 014-era notes, attempts, measurements, goals and the learner row."""
    attempt_id = str(uuid4())
    event_id = str(uuid4())
    weekly_id = str(uuid4())
    with engine.begin() as connection:
        _insert(
            connection, "solve_attempts", id=str(uuid4()), user_id=user_id, attempt_id=attempt_id,
            version=1, mode="independent", outcome="unsuccessful", symptom="lost-memo",
            recovery_status="open", deleted=False, occurred_at="2026-06-03 12:00:00+00:00",
            time_zone="UTC", is_time_zone_fallback=False, local_date="2026-06-03",
        )
        _insert(
            connection, "measurement_events", id=str(uuid4()), event_id=event_id, version=1,
            kind="drill", learner_key=f"learner-{user_id}", user_id=user_id,
            occurred_at="2026-06-03 12:00:00+00:00", time_zone="UTC", is_time_zone_fallback=False,
            local_date="2026-06-03", source_category="guest", activity_id="drill-1",
            drill_type="EDGE_NOTATION_DRILL", outcome="saved",
        )
        _insert(
            connection, "weekly_practice", id=weekly_id, user_id=user_id, current_target=5,
            pending_target=None, pending_from_week=None, snapshots='{"2026-06-01": 5}',
        )
    return {"attempt_id": attempt_id, "event_id": event_id, "weekly_id": weekly_id}


def _followup_prior_snapshot(engine, user_id: str, ids: dict[str, str]) -> dict:
    queries = {
        "notes": "SELECT notes FROM sessions WHERE user_id = :id ORDER BY notes",
        "notation_notes": "SELECT notes FROM notation_sessions WHERE user_id = :id ORDER BY notes",
        "attempt": "SELECT attempt_id, outcome, symptom, local_date FROM solve_attempts WHERE user_id = :id",
        "measurement": "SELECT event_id, kind, local_date FROM measurement_events WHERE user_id = :id",
        "goal": "SELECT current_target, snapshots FROM weekly_practice WHERE user_id = :id",
        "user": "SELECT email FROM users WHERE id = :id",
    }
    with engine.connect() as connection:
        snapshot = {
            name: [tuple(map(str, row)) for row in connection.execute(text(query), {"id": user_id})]
            for name, query in queries.items()
        }
    assert snapshot["attempt"] == [(ids["attempt_id"], "unsuccessful", "lost-memo", "2026-06-03")]
    assert snapshot["measurement"][0][0] == ids["event_id"]
    return snapshot


def _assert_followup_upgraded(engine, user_id: str, before: dict, ids: dict[str, str]) -> None:
    assert _followup_prior_snapshot(engine, user_id, ids) == before
    tables = set(inspect(engine).get_table_names())
    assert "drill_feedback" in tables
    attempt_columns = {column["name"] for column in inspect(engine).get_columns("solve_attempts")}
    assert {"memo_seconds", "execution_seconds", "comment"} <= attempt_columns
    with engine.connect() as connection:
        row = connection.execute(
            text("SELECT memo_seconds, execution_seconds, comment FROM solve_attempts WHERE attempt_id = :id"),
            {"id": ids["attempt_id"]},
        ).one()
        assert tuple(row) == (None, None, None)
        assert connection.execute(text("SELECT COUNT(*) FROM drill_feedback")).scalar() == 0


def _assert_followup_downgraded(engine, user_id: str, before: dict, ids: dict[str, str]) -> None:
    tables = set(inspect(engine).get_table_names())
    assert "drill_feedback" not in tables
    assert "mail_subscriptions" in tables
    assert "solve_attempts" in tables
    attempt_columns = {column["name"] for column in inspect(engine).get_columns("solve_attempts")}
    assert "memo_seconds" not in attempt_columns
    assert "execution_seconds" not in attempt_columns
    assert "comment" not in attempt_columns
    assert _followup_prior_snapshot(engine, user_id, ids) == before


def _followup_round_trip(config: Config, engine, user_id: str) -> None:
    """Start at the original 014 boundary with existing retention data."""
    command.upgrade(config, FOLLOWUP_PRIOR_HEAD)
    tables = set(inspect(engine).get_table_names())
    assert "mail_subscriptions" in tables
    assert "drill_feedback" not in tables
    attempt_columns = {column["name"] for column in inspect(engine).get_columns("solve_attempts")}
    assert "memo_seconds" not in attempt_columns

    ids = _seed_followup_prior_rows(engine, user_id)
    before = _followup_prior_snapshot(engine, user_id, ids)

    command.upgrade(config, "head")
    _assert_followup_upgraded(engine, user_id, before, ids)

    command.downgrade(config, FOLLOWUP_PRIOR_HEAD)
    _assert_followup_downgraded(engine, user_id, before, ids)

    command.upgrade(config, "head")
    _assert_followup_upgraded(engine, user_id, before, ids)


def _sqlite_file(tmp_path, monkeypatch, name: str):
    url = f"sqlite:///{tmp_path / name}"
    monkeypatch.setenv("DATABASE_URL", url)
    engine = create_engine(url)
    with engine.begin() as connection:
        for statement in PRIOR_SQLITE_SCHEMA:
            connection.execute(text(statement))
    config = _alembic_config(url)
    command.stamp(config, PRIOR_HEAD)
    return url, engine, config


def test_the_migration_follows_the_leads_revision():
    script = ScriptDirectory.from_config(_alembic_config("sqlite://"))
    assert script.get_revision(ACTIVITY_REVISION).down_revision == PRIOR_HEAD
    assert script.get_current_head() == HEAD
    previous = PRIOR_HEAD
    for revision in CHAIN:
        assert script.get_revision(revision).down_revision == previous
        previous = revision
    assert len(script.get_heads()) == 1


def test_the_round_trip_keeps_data_in_a_local_file(tmp_path, monkeypatch):
    """Runs the real migration code without PostgreSQL."""
    url = f"sqlite:///{tmp_path / 'retention.db'}"
    monkeypatch.setenv("DATABASE_URL", url)
    engine = create_engine(url)
    with engine.begin() as connection:
        for statement in PRIOR_SQLITE_SCHEMA:
            connection.execute(text(statement))
    config = _alembic_config(url)
    command.stamp(config, PRIOR_HEAD)
    _round_trip(config, engine, str(uuid4()))
    engine.dispose()


def test_a_fresh_local_file_reaches_head(tmp_path, monkeypatch):
    """A new database can travel the full chain even when it starts from the 007 stamp."""
    url = f"sqlite:///{tmp_path / 'fresh.db'}"
    monkeypatch.setenv("DATABASE_URL", url)
    engine = create_engine(url)
    with engine.begin() as connection:
        for statement in PRIOR_SQLITE_SCHEMA:
            connection.execute(text(statement))
    config = _alembic_config(url)
    command.stamp(config, PRIOR_HEAD)
    command.upgrade(config, "head")
    tables = set(inspect(engine).get_table_names())
    for table in HEAD_TABLES:
        assert table in tables
    command.downgrade(config, PRIOR_HEAD)
    command.upgrade(config, "head")
    for table in HEAD_TABLES:
        assert table in set(inspect(engine).get_table_names())
    engine.dispose()


def test_a_fresh_local_file_upgrades_from_014(tmp_path, monkeypatch):
    """A new copy can stop at the original 014 head, then travel the follow-up revisions."""
    _, engine, config = _sqlite_file(tmp_path, monkeypatch, "fresh-014.db")
    command.upgrade(config, FOLLOWUP_PRIOR_HEAD)
    tables = set(inspect(engine).get_table_names())
    assert "weekly_practice" in tables
    assert "mail_subscriptions" in tables
    assert "drill_feedback" not in tables
    command.upgrade(config, "head")
    for table in HEAD_TABLES:
        assert table in set(inspect(engine).get_table_names())
    command.downgrade(config, FOLLOWUP_PRIOR_HEAD)
    assert "drill_feedback" not in set(inspect(engine).get_table_names())
    command.upgrade(config, "head")
    assert "drill_feedback" in set(inspect(engine).get_table_names())
    engine.dispose()


def test_an_upgraded_local_copy_from_014_keeps_prior_rows(tmp_path, monkeypatch):
    """Existing 014 notes, attempts, measurements, goals and users survive 015–016."""
    _, engine, config = _sqlite_file(tmp_path, monkeypatch, "upgraded-014.db")
    user_id = str(uuid4())
    _seed_prior_data(engine, user_id)
    _followup_round_trip(config, engine, user_id)
    engine.dispose()


@pytest.mark.skipif(not os.environ.get("TEST_DATABASE_URL"), reason="TEST_DATABASE_URL not set")
def test_the_round_trip_keeps_data_in_postgres(monkeypatch):
    url = os.environ["TEST_DATABASE_URL"]
    monkeypatch.setenv("DATABASE_URL", url)
    engine = create_engine(url)
    config = _alembic_config(url)
    user_id = str(uuid4())
    command.upgrade(config, "head")
    command.downgrade(config, "base")
    command.upgrade(config, PRIOR_HEAD)
    try:
        _round_trip(config, engine, user_id)
    finally:
        command.upgrade(config, "head")
        with engine.begin() as connection:
            connection.execute(text("DELETE FROM users WHERE id = :id"), {"id": user_id})
            connection.execute(text("DELETE FROM leads WHERE email = :email"), {"email": f"lead-{user_id}@example.com"})
        engine.dispose()


@pytest.mark.skipif(not os.environ.get("TEST_DATABASE_URL"), reason="TEST_DATABASE_URL not set")
def test_a_fresh_postgres_database_reaches_head(monkeypatch):
    url = os.environ["TEST_DATABASE_URL"]
    monkeypatch.setenv("DATABASE_URL", url)
    engine = create_engine(url)
    config = _alembic_config(url)
    command.downgrade(config, "base")
    command.upgrade(config, "head")
    tables = set(inspect(engine).get_table_names())
    assert "users" in tables
    assert "leads" in tables
    for table in HEAD_TABLES:
        assert table in tables
    command.downgrade(config, PRIOR_HEAD)
    for table in HEAD_TABLES:
        assert table not in set(inspect(engine).get_table_names())
    assert "leads" in set(inspect(engine).get_table_names())
    command.upgrade(config, "head")
    engine.dispose()


@pytest.mark.skipif(not os.environ.get("TEST_DATABASE_URL"), reason="TEST_DATABASE_URL not set")
def test_a_fresh_postgres_database_upgrades_from_014(monkeypatch):
    url = os.environ["TEST_DATABASE_URL"]
    monkeypatch.setenv("DATABASE_URL", url)
    engine = create_engine(url)
    config = _alembic_config(url)
    command.downgrade(config, "base")
    command.upgrade(config, FOLLOWUP_PRIOR_HEAD)
    tables = set(inspect(engine).get_table_names())
    assert "weekly_practice" in tables
    assert "mail_subscriptions" in tables
    assert "drill_feedback" not in tables
    command.upgrade(config, "head")
    for table in HEAD_TABLES:
        assert table in set(inspect(engine).get_table_names())
    command.downgrade(config, FOLLOWUP_PRIOR_HEAD)
    assert "drill_feedback" not in set(inspect(engine).get_table_names())
    command.upgrade(config, "head")
    engine.dispose()


@pytest.mark.skipif(not os.environ.get("TEST_DATABASE_URL"), reason="TEST_DATABASE_URL not set")
def test_an_upgraded_postgres_copy_from_014_keeps_prior_rows(monkeypatch):
    url = os.environ["TEST_DATABASE_URL"]
    monkeypatch.setenv("DATABASE_URL", url)
    engine = create_engine(url)
    config = _alembic_config(url)
    user_id = str(uuid4())
    command.upgrade(config, "head")
    command.downgrade(config, "base")
    command.upgrade(config, PRIOR_HEAD)
    try:
        _seed_prior_data(engine, user_id)
        _followup_round_trip(config, engine, user_id)
    finally:
        command.upgrade(config, "head")
        with engine.begin() as connection:
            connection.execute(text("DELETE FROM users WHERE id = :id"), {"id": user_id})
            connection.execute(text("DELETE FROM leads WHERE email = :email"), {"email": f"lead-{user_id}@example.com"})
        engine.dispose()
