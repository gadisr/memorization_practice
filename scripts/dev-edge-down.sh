#!/bin/bash
# Stop memorization_practice and local edge-proxy
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
EDGE_PROXY_DIR="${EDGE_PROXY_DIR:-$(cd "${APP_DIR}/../edge-proxy" && pwd)}"

cd "${APP_DIR}"
docker compose -f docker-compose.yml down

if [ -d "${EDGE_PROXY_DIR}" ]; then
  cd "${EDGE_PROXY_DIR}"
  docker compose -f docker-compose.local.yml down
fi

echo "Stopped memorization_practice and local edge-proxy."
