#!/bin/bash
# Start memorization_practice with edge-proxy (matches production routing)
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
EDGE_PROXY_DIR="${EDGE_PROXY_DIR:-$(cd "${APP_DIR}/../edge-proxy" && pwd)}"

if [ ! -d "${EDGE_PROXY_DIR}" ]; then
  echo "edge-proxy not found at ${EDGE_PROXY_DIR}"
  echo "Set EDGE_PROXY_DIR to your edge-proxy checkout path."
  exit 1
fi

if ! docker network inspect edge >/dev/null 2>&1; then
  echo "Creating Docker network 'edge'..."
  docker network create edge
fi

echo "Starting edge-proxy..."
"${EDGE_PROXY_DIR}/scripts/local-up.sh"

echo "Starting memorization_practice (postgres, backend, frontend on edge network)..."
cd "${APP_DIR}"
# Use base compose only — docker-compose.override.yml adds a conflicting nginx on :80
docker compose -f docker-compose.yml up -d --build postgres backend frontend

echo ""
echo "Local stack ready:"
echo "  App:     http://localhost"
echo "  Health:  http://localhost/health"
echo "  API:     http://localhost/api/v1"
echo ""
echo "Logs:"
echo "  docker compose -f docker-compose.yml logs -f backend frontend"
echo "  docker logs -f edge-nginx"
