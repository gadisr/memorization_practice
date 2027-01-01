#!/usr/bin/env bash
# Run in the dedicated server clone, with the target commit as argument.
set -euo pipefail
rev=${1:?provide a full staging commit SHA}
[[ $rev =~ ^[0-9a-f]{40}$ ]] || exit 2
config=/etc/bld-staging
[[ -f "$config/staging.env" && -f "$config/firebase.json" && -f "$config/web.json" ]]
exec 9>"$config/deploy.lock"
flock -n 9 || { echo 'Another staging deploy is running'; exit 1; }
git merge-base --is-ancestor "$rev" origin/develop || exit 3
archive=$(mktemp -d)
trap 'rm -rf -- "$archive"' EXIT
git archive "$rev" | tar -x -C "$archive"
cd "$archive"
touch .stage-archive
project=$(sed -n 's/^STAGE_FIREBASE_PROJECT=//p' "$config/staging.env")
[[ "$project" =~ ^[a-z][a-z0-9-]+$ ]] || exit 4
site_password=$(sed -n 's/^STAGE_SITE_PASSWORD=//p' "$config/staging.env")
[[ -n "$site_password" && "$site_password" != CHANGE_ME ]] || { echo 'Set STAGE_SITE_PASSWORD in staging.env'; exit 5; }
python3 ops/staging/prepare.py "$config/web.json" "$project"
unset STAGE_DATABASE_URL STAGE_DB_NETWORK STAGE_FIREBASE_PROJECT COMPOSE_FILE COMPOSE_PROJECT_NAME
export STAGE_REV="$rev"
compose() {
  docker compose --project-name bld-staging --env-file "$config/staging.env" -f docker-compose.staging.yml "$@"
}
compose config --quiet
compose build bld-stage-api bld-stage-web
compose run --rm --no-deps bld-stage-api python staging.py check
compose run --rm --no-deps bld-stage-api python staging.py migrate
compose up -d --no-deps --wait --wait-timeout 120 bld-stage-api bld-stage-web
compose exec -T bld-stage-api python staging.py check
compose ps
printf '%s\n' "$rev" > "$config/current-revision"
