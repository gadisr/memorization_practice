---
name: local-ops
description: |
  Run and debug memorization_practice locally: start the Docker stack with edge-proxy,
  rebuild frontend/backend, use serve.py for lightweight frontend dev, query local Postgres,
  sync prod DB, and troubleshoot common localhost issues. Use when working on localhost,
  local Docker, dev-edge-up, npm run build, serve.py, or local rebuilds.
---

# Local Operations

Local stack for **memorization_practice** (BlindfoldCubing):

| Component | Details |
|-----------|---------|
| App URL (full stack) | `http://localhost` via edge-proxy |
| Health | `http://localhost/health` |
| API | `http://localhost/api/v1` |
| Frontend container | `bld_trainer_frontend` (port 3000 internal) |
| Backend container | `bld_trainer_api` (port 8000 internal, `--reload`) |
| Postgres container | `bld_trainer_db` (host port `5432`) |
| Edge proxy | `edge-nginx` from sibling repo `../edge-proxy` |
| Firebase project | `cube-trainer-ce95a` (same as prod) |

## Connection constants

```bash
LOCAL_APP_URL="http://localhost"
LOCAL_API_BASE_URL="http://localhost/api/v1"
LOCAL_DATABASE_URL="postgresql://bld_user:bld_password@localhost:5432/bld_trainer"
EDGE_PROXY_DIR="${EDGE_PROXY_DIR:-../edge-proxy}"
```

---

## 1. Start the local stack (full stack, Mode A)

Recommended — matches production routing via edge-proxy.

```bash
./scripts/dev-edge-up.sh
```

This script:
1. Creates the external Docker network `edge` if missing
2. Starts edge-proxy from `../edge-proxy` (override with `EDGE_PROXY_DIR`)
3. Starts `postgres`, `backend`, and `frontend` via base `docker-compose.yml` only

**Do not** use `docker-compose.override.yml` nginx — it conflicts with edge-proxy on port 80.

Open **http://localhost** after startup.

### Stop the stack

```bash
./scripts/dev-edge-down.sh
```

### Manual start (if you prefer)

```bash
# Terminal 1 — edge-proxy
cd ../edge-proxy
docker network create edge 2>/dev/null || true
docker compose -f docker-compose.local.yml up -d

# Terminal 2 — app (base compose only; skip override nginx)
cd ../memorization_practice
docker compose -f docker-compose.yml up -d --build postgres backend frontend
```

Set `EDGE_PROXY_DIR` if edge-proxy is not at `../edge-proxy`.

---

## 2. Frontend-only dev (Mode B)

For fast UI iteration without the full Docker stack:

```bash
npm run build          # compile src/ → dist/
PORT=3333 python3 serve.py
```

Open **http://localhost:3333/public/**

Notes:
- Default `serve.py` port is `3000` (env `PORT`); prefer `3333` if port 3000 is taken
- Port `8000` is typically the backend — avoid using it for serve.py when backend is running
- `API_BASE_URL` defaults to `http://localhost:8000/api/v1` in `serve.py`
- Mode B does not route `/api/v1` — use Mode A for authenticated API calls

---

## 3. Rebuild and restart

Frontend image **bakes in** `public/` and compiled `dist/` — no volume mount. Backend **is** volume-mounted (`./backend:/app`) and hot-reloads; frontend always needs `--build`.

```bash
# Rebuild frontend only (after public/ or src/ changes)
npm run build
docker compose -f docker-compose.yml up -d --build frontend

# Rebuild frontend + backend
docker compose -f docker-compose.yml up -d --build frontend backend

# Service status
docker compose -f docker-compose.yml ps

# Follow logs
docker compose -f docker-compose.yml logs -f backend frontend
docker logs -f edge-nginx
```

After frontend changes in Docker, hard-refresh the browser (`Ctrl+Shift+R`).

---

## 4. Query local PostgreSQL

Connection string:

```
postgresql://bld_user:bld_password@localhost:5432/bld_trainer
```

### Interactive psql

```bash
docker exec -it bld_trainer_db psql -U bld_user -d bld_trainer
```

### Run migrations

Local compose overrides backend CMD without alembic — run migrations manually:

```bash
docker exec bld_trainer_api alembic upgrade head
```

### Useful read-only queries

```sql
SELECT COUNT(*) FROM users;
SELECT drill_type, COUNT(*) FROM sessions GROUP BY drill_type;
SELECT id, email, created_at FROM users ORDER BY created_at DESC LIMIT 10;
```

### Sync production data locally

Use `scripts/sync-prod-db.sh` to pull prod data into local `bld_trainer_db`. Requires SSH access to production — see the `remote-ops` skill for prod connection details.

```bash
./scripts/sync-prod-db.sh
```

**Safety:** Prefer `SELECT` unless the user explicitly asks for writes.

---

## 5. Common local commands

```bash
# Health check
curl -s http://localhost/health | jq .

# API health (via edge-proxy)
curl -s http://localhost/api/v1/health 2>/dev/null || curl -s http://localhost/health

# Backend logs (last 100 lines)
docker logs bld_trainer_api --tail 100

# Frontend logs
docker logs bld_trainer_frontend --tail 50

# Restart a single service without rebuild
docker compose -f docker-compose.yml restart backend
```

---

## Workflow decision tree

```
User asks about localhost / local dev
├── Need full app + API routing?     → dev-edge-up.sh (Mode A)
├── Frontend-only UI change?         → npm run build + serve.py (Mode B)
├── Changed public/ or src/?         → npm run build + docker rebuild frontend
├── Need backend logs / API debug?   → docker logs bld_trainer_api
├── Need local DB data?              → psql into bld_trainer_db
└── Need prod-like data locally?      → sync-prod-db.sh (see remote-ops)
```

For production debugging, use the `remote-ops` skill instead.

---

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| Port 80 already in use | Stop override nginx or other service; run `dev-edge-down.sh` |
| Frontend changes not visible | Rebuild: `docker compose -f docker-compose.yml up -d --build frontend`; hard-refresh browser |
| API 404/CORS on localhost | Use edge-proxy stack (Mode A), not bare serve.py, for `/api/v1` |
| Desktop nav hidden on md+ | `public/styles.css` `.hidden { display:none !important }` overrides Tailwind `hidden md:flex` — use `.nav-desktop` pattern, not bare `hidden` on nav |
| Module/import errors with serve.py | Run `npm run build` first; open `/public/` not `file://` |
| Backend schema errors | Run `docker exec bld_trainer_api alembic upgrade head` |
| edge-proxy not found | Set `EDGE_PROXY_DIR` to your edge-proxy checkout path |
| Postgres connection refused | Start postgres: `docker compose -f docker-compose.yml up -d postgres` |
