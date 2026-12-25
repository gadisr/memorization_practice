#!/bin/bash
# Sync production PostgreSQL database into local Docker postgres container.
# Production uses Digital Ocean managed PostgreSQL (not the droplet's docker postgres).
# Usage: ./scripts/sync-prod-db.sh

set -euo pipefail

PROD_HOST=$(getent hosts blindfoldcubing.com | awk '{print $1}' | head -1)
DUMP_FILE="data/prod-dump.sql"
LOCAL_CONTAINER="bld_trainer_db"
LOCAL_DB="bld_trainer"
LOCAL_USER="bld_user"
REMOTE_PG_IMAGE="postgres:17-alpine"

if [ -z "${PROD_HOST}" ]; then
  echo "Failed to resolve blindfoldcubing.com"
  exit 1
fi

mkdir -p data

echo "Fetching production DATABASE_URL from backend container..."
REMOTE_DATABASE_URL=$(ssh "root@${PROD_HOST}" \
  "docker exec bld_trainer_api printenv DATABASE_URL")

if [ -z "${REMOTE_DATABASE_URL}" ]; then
  echo "Failed to read DATABASE_URL from production backend"
  exit 1
fi

echo "Dumping managed production database via ${PROD_HOST}..."
ssh "root@${PROD_HOST}" \
  "docker run --rm ${REMOTE_PG_IMAGE} pg_dump \"${REMOTE_DATABASE_URL}\" --clean --if-exists --no-owner --no-acl" \
  > "${DUMP_FILE}"

if [ ! -s "${DUMP_FILE}" ]; then
  echo "Dump file is empty — aborting"
  exit 1
fi

# pg_dump 17 emits directives/settings not supported by local postgres 15
sed -i '/^\\restrict /d; /^\\unrestrict /d; /^SET transaction_timeout /d' "${DUMP_FILE}"

echo "Dump saved to ${DUMP_FILE} ($(wc -c < "${DUMP_FILE}") bytes)"

if ! docker ps --format '{{.Names}}' | grep -q "^${LOCAL_CONTAINER}$"; then
  echo "Local container '${LOCAL_CONTAINER}' is not running."
  echo "Start it with: docker compose up -d postgres"
  exit 1
fi

echo "Restoring into local ${LOCAL_CONTAINER}..."
docker exec -i "${LOCAL_CONTAINER}" psql -U "${LOCAL_USER}" -d "${LOCAL_DB}" -v ON_ERROR_STOP=1 < "${DUMP_FILE}"

echo "Done — local database now has production data."
echo "Verify with:"
echo "  docker exec ${LOCAL_CONTAINER} psql -U ${LOCAL_USER} -d ${LOCAL_DB} -c \"SELECT COUNT(*) FROM sessions;\""
