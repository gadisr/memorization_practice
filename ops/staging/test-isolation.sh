#!/usr/bin/env bash
# Run from the repo root. Only talks to a disposable PostgreSQL instance.
set -euo pipefail
tmp=$(mktemp -d)
id="bld-stage-test-$(basename "$tmp" | tr A-Z a-z)"
cleanup() {
  docker rm -f "$id" >/dev/null 2>&1 || true
  docker network rm "$id" >/dev/null 2>&1 || true
  docker image rm "$id" >/dev/null 2>&1 || true
  rm -rf -- "$tmp"
}
docker network create --internal "$id" >/dev/null
trap cleanup EXIT
docker build -f ops/staging/api.Dockerfile -t "$id" .
docker run -d --rm --network "$id" --name "$id" -e POSTGRES_PASSWORD=test postgres:15-alpine >/dev/null
sql() { docker exec -i "$id" psql -v ON_ERROR_STOP=1 -U postgres -d postgres -At "$@"; }
for i in {1..60}; do
  if docker exec "$id" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  sleep 1
done
sql <<'SQL'
CREATE TABLE public.users(marker int);
INSERT INTO public.users VALUES (73);
CREATE TABLE public.alembic_version(version_num varchar(32));
INSERT INTO public.alembic_version VALUES ('production_sentinel');
SQL
sed "s/^\\\\password bld_staging$/ALTER ROLE bld_staging PASSWORD 'test';/" ops/staging/bootstrap.sql | sql
echo '{"project_id":"test-staging"}' > "$tmp/firebase.json"
run() {
  docker run --rm --network "$id" -v "$tmp:/test:ro" \
    -e FIREBASE_PROJECT_ID=test-staging -e FIREBASE_CREDENTIALS_PATH=/test/firebase.json \
    -e "DATABASE_URL=postgresql://bld_staging:test@$id/postgres" \
    -e "PGOPTIONS=-c search_path=$1" "$id" python staging.py "$2"
}
run bld_staging check
if run public check; then echo 'Accepted public search path'; exit 1; fi
sql -c 'GRANT SELECT ON public.users TO bld_staging'
if run bld_staging check; then echo 'Accepted production table access'; exit 1; fi
sql -c 'REVOKE SELECT ON public.users FROM bld_staging'
run bld_staging migrate
run bld_staging migrate
[[ $(sql -c 'SELECT marker FROM public.users') == 73 ]]
[[ $(sql -c 'SELECT version_num FROM public.alembic_version') == production_sentinel ]]
[[ $(sql -c 'SELECT count(*) FROM bld_staging.alembic_version') == 1 ]]
[[ $(sql -c 'SELECT count(*) FROM bld_staging.users') == 0 ]]
[[ $(sql -c 'SELECT count(*) FROM bld_staging.lesson_feedback') == 0 ]]
echo 'Staging isolation smoke test passed'
