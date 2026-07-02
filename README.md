# Martinrea AP Platform (MREAI)

Accounts Payable automation: invoice ingestion, OCR, 2-way matching, approvals, and integrations.

## New here?

**Start with [GETTING_STARTED.md](GETTING_STARTED.md)** — step-by-step instructions to run the full website locally (Docker + Node.js).

Quick version:

```bash
cp backend/workflow/.env.example backend/workflow/.env
cp backend/ingestion/.env.example backend/ingestion/.env
cp backend/integrations/.env.example backend/integrations/.env
cp frontend/.env.example frontend/.env
# Edit .env files for local dev (see GETTING_STARTED.md)

docker compose --profile local up -d postgres redis flyway mailpit
npm run install:all
npm run build:backend
npm run seed
cd backend/workflow && npm run seed:all && cd ../..
npm run dev
```

Open http://localhost:3000 and sign in as `clerk@martinrea.dev` / `Password123!`.

## Repo layout

| Path | Service |
|------|---------|
| `frontend/` | Next.js web app (port 3000) |
| `backend/workflow/` | Workflow + OCR API (port 3001) |
| `backend/ingestion/` | Document ingestion (port 3002) |
| `backend/integrations/` | Epicor / CFDI integrations (port 3003) |
| `db/migrations/` | Flyway SQL migrations |
| `test-invoices/` | OCR grading and test PDFs |

## Docs

- [GETTING_STARTED.md](GETTING_STARTED.md) — local setup for new developers
- [INTEGRATION.md](INTEGRATION.md) — backend integration architecture
