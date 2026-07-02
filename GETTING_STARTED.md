# Martinrea AP Platform — Local Setup Guide

Guide for someone new who receives this codebase and wants to run the **full website** locally.

## What you're running

| Piece | Port | Purpose |
|-------|------|---------|
| **Frontend** (Next.js) | http://localhost:3000 | Web UI — login, dashboard, invoices, match workbench, OCR |
| **Workflow** (NestJS) | http://localhost:3001 | Auth, invoices, approvals, OCR API |
| **Ingestion** (NestJS) | http://localhost:3002 | Email / SFTP / portal uploads |
| **Integrations** (NestJS) | http://localhost:3003 | Epicor mock, goods receipts, CFDI |
| **Postgres** | 5432 | Shared database |
| **Redis** | 6379 | OCR job queue (required for uploads) |
| **Mailpit** (optional) | http://localhost:8025 | Catches outbound emails in dev |

---

## Prerequisites

Install these before you start:

1. **Node.js 20+** (22.x recommended) — https://nodejs.org
2. **Docker Desktop** — https://www.docker.com/products/docker-desktop  
   Easiest way to run Postgres + Redis without manual installs.
3. **Git**

**Optional (for OCR on Mac when running backends outside Docker):**

```bash
brew install tesseract tesseract-lang poppler graphicsmagick ghostscript
```

The Docker workflow image already includes Tesseract if you run backends in Docker.

---

## Quick start (recommended)

### Step 1 — Clone and open the project

```bash
git clone <your-repo-url>
cd "MREAI ved"    # use your actual folder name
```

### Step 2 — Create environment files

**Do not rely on committed `.env` files** — they may contain machine-specific hosts, Keycloak, or secrets.

Copy the examples:

```bash
cp backend/workflow/.env.example backend/workflow/.env
cp backend/ingestion/.env.example backend/ingestion/.env
cp backend/integrations/.env.example backend/integrations/.env
cp frontend/.env.example frontend/.env
```

**Minimum edits for local dev (no Keycloak):**

**`backend/workflow/.env`**

```env
NODE_ENV=development
AUTH_PROVIDER=local
DB_HOST=localhost
DB_PORT=5432
DB_USERNAME=martinrea
DB_PASSWORD=martinrea_dev_pwd
DB_NAME=martinrea_ap
DATABASE_URL=postgresql://martinrea:martinrea_dev_pwd@localhost:5432/martinrea_ap?schema=ocr
REDIS_HOST=localhost
REDIS_PORT=6379
CORS_ORIGINS=http://localhost:3000
```

**`backend/ingestion/.env`**

```env
INGESTION_PROFILE=local
PORT=3002
INGESTION_AUTH_MODE=local
JWT_SECRET=change-me-in-prod-this-is-only-for-local-development
CORS_ORIGINS=http://localhost:3000
```

**`backend/integrations/.env`**

```env
NODE_ENV=development
PORT=3003
INTEGRATIONS_AUTH_MODE=jwt
JWT_SECRET=change-me-in-prod-this-is-only-for-local-development
DB_HOST=localhost
DB_PORT=5432
DB_NAME=martinrea_ap
DB_USER=martinrea
DB_PASS=martinrea_dev_pwd
CORS_ORIGINS=http://localhost:3000
```

**`frontend/.env`** — the example file is usually fine as-is (Next.js proxies `/api` to the backends).

### Step 3 — Start database + Redis + migrations

From the **repo root**:

```bash
docker compose --profile local up -d postgres redis flyway mailpit
```

Wait ~30 seconds for Postgres to be healthy and Flyway migrations to finish.

Verify:

```bash
docker compose --profile local ps
```

You should see `postgres` and `redis` running. `flyway` exits after migrating — that is normal.

### Step 4 — Install dependencies

From the **repo root**:

```bash
npm run install:all
```

This installs root, workflow, ingestion, integrations, and frontend.

### Step 5 — Build backends (first time)

```bash
npm run build:backend
```

### Step 6 — Seed demo data

```bash
# Users + approval rules
npm run seed

# POs, invoices, and related data (needed for /match workbench)
cd backend/workflow
npm run seed:purchase-orders
npm run seed:purchase-order-lines
npm run seed:invoices
npm run seed:invoice-line-items
cd ../..
```

Or seed everything at once:

```bash
cd backend/workflow && npm run seed:all
```

### Step 7 — Start the app

**Option A — one command (easiest)**

From repo root:

```bash
npm run dev
```

This starts all 3 backends + frontend.

**Option B — separate terminals**

```bash
# Terminal 1 — backends
npm run dev:backend

# Terminal 2 — frontend
npm run dev:frontend
```

### Step 8 — Open the website

| URL | What |
|-----|------|
| http://localhost:3000 | **Main app** — start here |
| http://localhost:3001/api/health | Workflow health check |
| http://localhost:3001/api/docs | Workflow Swagger |
| http://localhost:8025 | Mailpit (captured emails) |

### Step 9 — Log in

Use any seeded account (password is the same for all):

| Role | Email | Password |
|------|-------|----------|
| AP Clerk | `clerk@martinrea.dev` | `Password123!` |
| Plant Manager | `pm@martinrea.dev` | `Password123!` |
| Finance Director | `fd@martinrea.dev` | `Password123!` |

### Step 10 — Populate the dashboard (first visit)

1. Sign in as **Finance Director** (`fd@martinrea.dev`).
2. On the **Dashboard**, click **"Seed demo invoices"** if the list is empty.
3. Explore:
   - `/invoices` — invoice list
   - `/match` — 2-way match workbench
   - `/ocr` — OCR validation (needs OCR-processed invoices)

---

## Alternative: run backends in Docker

If you prefer Docker for the three NestJS services, set Docker hostnames in `.env`:

```env
DB_HOST=postgres
REDIS_HOST=redis
```

Then from repo root:

```bash
docker compose --profile local up --build
```

Run only the frontend locally:

```bash
cd frontend && npm install && npm run dev
```

Open http://localhost:3000.

---

## Architecture (simple view)

```
Browser (localhost:3000)
    │
    ├─ /api/*              → workflow (:3001)  — auth, invoices, OCR
    ├─ /api/ingestion/*    → ingestion (:3002)
    └─ /api/integrations/* → integrations (:3003)

Postgres (localhost:5432) ← all services
Redis (localhost:6379)    ← OCR upload queue
```

---

## Common issues

### Login failed / 401 errors

- Workflow must be running on port **3001**.
- Use `AUTH_PROVIDER=local` in `backend/workflow/.env`.
- Run `npm run seed` so demo users exist.

### Cannot connect to database

- Start infra: `docker compose --profile local up -d postgres redis flyway`
- Check `DB_HOST=localhost`, `DB_PORT=5432`, user `martinrea`, password `martinrea_dev_pwd`.

### OCR uploads stuck at RECEIVED

- **Redis must be running** (`docker compose --profile local up -d redis`).
- Tesseract must be available (Docker image or `brew install tesseract` on Mac).

### /match shows no PO data

- Run PO + invoice seeds (`seed:purchase-orders`, `seed:invoices`, etc.).
- Invoice must be in `PENDING_MATCH` status.

### Port already in use

```bash
# macOS / Linux
lsof -i :3001
lsof -i :3000
```

Stop the other process or change `PORT` in the relevant `.env`.

### sharp / native module errors on Mac

Use Docker for the workflow service, or reinstall:

```bash
cd backend/workflow && npm rebuild sharp
```

---

## Useful commands

```bash
# Install everything
npm run install:all

# Start infra only
docker compose --profile local up -d postgres redis flyway mailpit

# Start full dev stack
npm run dev

# Seed users + rules
npm run seed

# Run backend tests
cd backend/workflow && npm test

# Stop Docker infra
docker compose --profile local down
```

---

## What to share vs. what NOT to share

When sending the code to someone new:

| Share | Do not share |
|-------|----------------|
| Source code | Real `.env` files with passwords |
| `.env.example` files | Gmail app passwords, Keycloak secrets, OCI PAR URLs |
| This guide | Production database credentials |

Tell them to **copy `.env.example` → `.env`** and use the local defaults above.

---

## More documentation

- [INTEGRATION.md](INTEGRATION.md) — how the three backends connect
- [frontend/README.md](frontend/README.md) — frontend details
- [backend/workflow/README.md](backend/workflow/README.md) — workflow service + smoke tests
