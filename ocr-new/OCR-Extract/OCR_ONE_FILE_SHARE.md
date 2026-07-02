# OCR One-File Share Guide

Use this single file as the handoff guide for your friend.

Important truth: one file alone cannot contain your entire app code. Your friend still needs your project zip/repo. This file gives all steps so OCR works exactly like your laptop.

## 1) What to share

Share:
- the full project folder `MREAI` (zip or git)
- this file: `OCR_ONE_FILE_SHARE.md`

Do not share real secret `.env` values from production.

## 2) Fastest way (recommended): Docker backend + local frontend

From project root:

```bash
cd /path/to/MREAI
docker compose --profile local up --build -d postgres redis flyway workflow-service
```

Then frontend:

```bash
cd frontend
npm install
npm run dev
```

Open:
- `http://localhost:3000`

This route uses `frontend/next.config.ts` proxy to call backend on `http://localhost:3001`.

## 3) Backend env required (minimum)

Create `backend/workflow/.env` (or copy from `.env.example`) and ensure these values:

```env
PORT=3001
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
REDIS_PASSWORD=

UPLOAD_DIR=./uploads
MAX_FILE_SIZE_MB=10
OCR_LANGUAGE=eng+spa
OCR_MAX_RETRIES=3
CONFIDENCE_THRESHOLD=80

OCI_AUTOINGEST_ENABLED=false
SP_AUTOINGEST_ENABLED=false
OCR_WORKFLOW_BRIDGE_ENABLED=true
OCR_WORKFLOW_BRIDGE_CRON=*/5 * * * * *
```

## 4) If not using Docker for backend (Mac native)

Install system deps:

```bash
brew install tesseract tesseract-lang poppler graphicsmagick ghostscript
```

Run backend:

```bash
cd backend/workflow
npm install
npm run build
npm run start:dev
```

Run frontend:

```bash
cd frontend
npm install
npm run dev
```

## 5) OCR feature files included in this project

Backend OCR core:
- `backend/workflow/src/ocr-app/ocr/ocr.service.ts`
- `backend/workflow/src/ocr-app/ocr/extractor.service.ts`
- `backend/workflow/src/ocr-app/invoices/*`
- `backend/workflow/src/ocr-app/queue/queue.module.ts`
- `backend/workflow/src/ocr-app/documents/documents.controller.ts`
- `backend/workflow/src/bridge/ocr-workflow-bridge.service.ts`
- `backend/workflow/prisma/schema.prisma`

Frontend OCR UI:
- `frontend/src/views/OcrValidationPage.tsx`
- `frontend/src/components/invoices/UploadInvoiceModal.tsx`
- `frontend/src/components/invoices/DocumentViewer.tsx`
- `frontend/src/lib/object-storage.ts`
- `frontend/src/lib/upload-tracker.ts`
- `frontend/src/lib/api.ts` (OCR API section)

## 6) Verify it works

Upload an invoice on OCR Validation page.

Expected:
- row appears immediately as processing
- turns into queue item in a few seconds
- Spanish fields should parse (PO, date, currency, subtotal/tax/total)
- line items should be extracted and code/description split in UI

Optional grading:

```bash
cd backend/workflow && npm run build
cd /path/to/MREAI
node test-invoices/ocr-dump.js spanish
node test-invoices/grade-cache.js spanish
```

## 7) Troubleshooting

- If upload works but queue is delayed: check `OCR_WORKFLOW_BRIDGE_ENABLED=true` and cron `*/5 * * * * *`
- If OCR fails on scanned PDFs: install `graphicsmagick` + `ghostscript`
- If backend says tesseract missing: install `tesseract` / use Docker
- If UI cannot reach backend: ensure `API_PROXY_TARGET` defaults to `http://localhost:3001` in `frontend/next.config.ts`
- If old invoice still shows wrong fields: re-upload (old extracted records are not auto-reprocessed)

## 8) Exactly where this file is

`/Users/vedantshrivastava/Documents/office/MREAI/OCR_ONE_FILE_SHARE.md`

