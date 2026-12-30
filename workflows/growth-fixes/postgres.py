"""From backend via Poetry. Only the ephemeral container provisioned here is targeted."""
import os
import re
import secrets
import subprocess
import sys
import time
import uuid
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect, text

IMAGE = "postgres:15-alpine"
TABLE = "measurement_events"
FIELDS = {"entry_source": 16, "attempt_id": 128, "variant": 32}


def docker(*args):
    return subprocess.run(["docker", *args], stdout=subprocess.PIPE, text=True,
                          check=True, timeout=90).stdout.strip()


def check(ok, message):
    if not ok:
        raise RuntimeError(message)


def exercise(url, dbname):
    os.environ["DATABASE_URL"] = url
    cfg = Config("alembic.ini")
    cfg.set_main_option("sqlalchemy.url", url)
    db = create_engine(url)
    def migrate(revision, down=False):
        (command.downgrade if down else command.upgrade)(cfg, revision)
        with db.connect() as conn:
            check(conn.scalar(text("select version_num from alembic_version")) == revision, "wrong revision")
        columns = {c["name"]: c for c in inspect(db).get_columns(TABLE)}
        for key, length in FIELDS.items():
            if revision == "017":
                check(key not in columns, key + " survived downgrade")
            else:
                check(columns[key]["nullable"] and columns[key]["type"].length == length, key)
        return set(columns)

    def rows():
        with db.connect() as conn:
            return conn.execute(text("select id,event_id,learner_key,kind,version,occurred_at,local_date from measurement_events order by event_id")).all()

    def insert(name):
        with db.begin() as conn:
            conn.execute(text("""insert into measurement_events
                (id,event_id,version,kind,learner_key,occurred_at,time_zone,is_time_zone_fallback,local_date,source_category)
                values (:id,:name,1,'visit','fixture',now(),'UTC',false,current_date,'guest')"""),
                         {"id": str(uuid.uuid4()), "name": name})

    try:
        with db.connect() as conn:
            check(conn.scalar(text("select current_database()")) == dbname, "unexpected database")
            check(not inspect(conn).get_table_names(), "expected empty database")
        old = migrate("017")
        insert("legacy")
        before = rows()
        check(migrate("018") == old | set(FIELDS), "unexpected schema change")
        check(rows() == before and len(before) == 1, "legacy data changed")
        insert("current")
        with db.begin() as conn:
            check(tuple(conn.execute(text("select entry_source, attempt_id, variant from measurement_events where event_id='legacy'")).one()) == (None,)*3, "legacy defaults")
            conn.execute(text("update measurement_events set entry_source='home',attempt_id='sample',variant='treatment',kind='drill_start' where event_id='current'"))
            check(tuple(conn.execute(text("select entry_source, attempt_id, variant from measurement_events where event_id='current'")).one()) == ("home","sample","treatment"), "018 values")
        saved = rows()
        check(migrate("017", True) == old and rows() == saved, "downgrade damaged existing columns")
        check(migrate("018") == old | set(FIELDS) and rows() == saved, "re-upgrade damaged rows")
        with db.connect() as conn:
            check(conn.scalar(text("select count(*) from measurement_events where entry_source is null and attempt_id is null and variant is null")) == 2, "expected new fields to reset")
        print("PostgreSQL 15: fresh -> 017 -> 018 -> 017 -> 018 passed. Downgrade loses the three 018 fields.")
    finally:
        db.dispose()


def main():
    check(Path("alembic.ini").is_file(), "Run in backend")
    for key in ("DATABASE_URL", "TEST_DATABASE_URL", "DOCKER_HOST", "DOCKER_CONTEXT"):
        os.environ.pop(key, None)
    endpoint = docker("context", "inspect", "--format", "{{.Endpoints.docker.Host}}")
    check(endpoint.startswith("unix:///"), "Local Docker socket required")
    os.environ["DOCKER_HOST"] = endpoint
    docker("image", "inspect", IMAGE, "--format", "{{.Id}}")
    if sys.argv[1:] == ["--check"]:
        print("Local Docker and PostgreSQL image available")
        return
    check(not sys.argv[1:], "Unknown argument")
    name = "gf_" + uuid.uuid4().hex
    os.environ["POSTGRES_PASSWORD"] = secrets.token_hex(24)
    cid = docker("run", "--pull=never", "--detach", "--rm", "--name", name,
                 "--publish", "127.0.0.1::5432", "--tmpfs", "/var/lib/postgresql/data",
                 "-e", "POSTGRES_PASSWORD", "-e", "POSTGRES_DB=" + name, IMAGE)
    check(re.fullmatch("[0-9a-f]{64}", cid), "No container ID")
    try:
        addr = docker("port", cid, "5432/tcp")
        check(re.fullmatch(r"127\.0\.0\.1:[0-9]+", addr), "unexpected mapping")
        for _ in range(60):
            try:
                docker("exec", cid, "pg_isready", "-h", "127.0.0.1", "-U", "postgres", "-d", name)
                break
            except subprocess.CalledProcessError:
                time.sleep(1)
        else:
            raise RuntimeError("PostgreSQL startup timeout")
        exercise("postgresql+psycopg2://postgres:" + os.environ.pop("POSTGRES_PASSWORD") + "@" + addr + "/" + name, name)
    finally:
        docker("rm", "-f", cid)


if __name__ == "__main__":
    main()
