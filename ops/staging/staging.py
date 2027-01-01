"""Staging-only entrypoint. Check the effective database connection before any DDL."""
import json
import os
import sys
from pathlib import Path

import uvicorn
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from site_gate import gate_enabled, install_api_gate
from src.main import app

ROLE = "bld_staging"
CHECK = """
SELECT current_user = 'bld_staging' AND session_user = 'bld_staging'
 AND current_schemas(false) = ARRAY['bld_staging']::name[]
 AND current_setting('search_path') = 'bld_staging'
 AND pg_get_userbyid(nspowner) = current_user
 AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
 AND NOT has_database_privilege(current_database(), 'CREATE')
 AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member = r.oid)
 AND NOT EXISTS (
   SELECT FROM pg_namespace n WHERE n.nspname <> 'bld_staging'
     AND has_schema_privilege(n.oid, 'CREATE'))
 AND NOT EXISTS (
   SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname NOT IN ('bld_staging','information_schema')
     AND n.nspname !~ '^pg_' AND (
        (c.relkind IN ('r','p','v','m','f') AND
          (has_table_privilege(c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
           OR has_any_column_privilege(c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')))
        OR (c.relkind = 'S' AND has_sequence_privilege(c.oid, 'USAGE,SELECT,UPDATE'))))
FROM pg_namespace CROSS JOIN pg_roles r
WHERE nspname = 'bld_staging' AND rolname = current_user
"""


def validate_url(value):
    url = make_url(value)
    if (url.drivername not in ('postgresql', 'postgresql+psycopg2')
            or url.username != ROLE or not url.host or not url.database or not url.password
            or set(url.query) - {'sslmode', 'sslrootcert', 'connect_timeout'}):
        raise SystemExit('Require a direct staging-role PostgreSQL URL without session overrides')
    return url


def main(action):
    url = validate_url(os.environ['DATABASE_URL'])
    project = os.environ['FIREBASE_PROJECT_ID']
    if not project or project == 'cube-trainer-ce95a' or json.loads(
            Path(os.environ['FIREBASE_CREDENTIALS_PATH']).read_text()).get('project_id') != project:
        raise SystemExit('Require a matching non-production Firebase service account')
    engine = create_engine(url, connect_args={'connect_timeout': 10})
    with engine.connect() as conn:
        if conn.scalar(text(CHECK)) is not True:
            raise SystemExit('Unsafe staging permissions or search path. No migrations or startup allowed.')
        if action == 'serve':
            if not conn.scalar(text("SELECT to_regclass('bld_staging.alembic_version') IS NOT NULL AND to_regclass('bld_staging.users') IS NOT NULL")):
                raise SystemExit('Missing staging tables')
    engine.dispose()
    if action == 'migrate':
        os.execvp('alembic', ['alembic', 'upgrade', 'head'])
    elif action == 'serve':
        password = os.environ.get('STAGE_SITE_PASSWORD', '').strip()
        if not gate_enabled() or password == 'CHANGE_ME':
            raise SystemExit('STAGE_SITE_PASSWORD is required to serve staging')
        install_api_gate(app)
        uvicorn.run(app, host='0.0.0.0', port=8000)
    elif action != 'check':
        raise SystemExit('Expected check, migrate or serve')
    print('Staging database isolation checks passed')


if __name__ == '__main__':
    main(sys.argv[1])
