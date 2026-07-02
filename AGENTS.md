## Learned User Preferences

- Prioritize working line-item extraction and reliable Tesseract OCR over architectural rewrites.
- Merge `ocr-new/OCR-Extract` fixes into the main monorepo; do not replace the full platform with the slim OCR slice.
- Use native Tesseract via safe `spawn` with `shell: false`; do not use `node-tesseract-ocr` (critical command-injection CVE).
- Prefer native Tesseract over `tesseract.js` WASM for production OCR quality, speed, and layout-aware line items.
- Do not edit plan files under `.cursor/plans/` when implementing merge or OCR work.

## Learned Workspace Facts

- MREAI is the Martinrea AP platform: `backend/workflow` (OCR + workflow), `backend/ingestion`, `backend/integrations`, and `frontend`.
- OCR lives in `backend/workflow/src/ocr-app` (NestJS module at `/api/ocr/*`); the frontend OCR UI is at `/ocr`.
- `ocr-new/OCR-Extract` is a portable OCR slice with key fixes: `tokens` wiring, grading tooling, and improved OCR validation UI.
- Critical OCR wiring bug was `words: result.words` instead of `tokens: result.tokens`, which blocked layout-aware line-item extraction.
- OCR test and grading tooling lives in repo-root `test-invoices/`; compiled OCR dist path is `backend/workflow/dist/src/ocr-app`.
- Full OCR upload pipeline requires Redis (BullMQ) and Postgres; without Redis, uploads stay at `RECEIVED`.
- Local Mac OCR may need `brew install tesseract tesseract-lang poppler graphicsmagick ghostscript`; Docker workflow image already includes these.
- `sharp` can fail on Mac due to code-signature issues; Docker or brew-installed Tesseract is the practical local OCR path.
- `tesseract-main.zip` is C++ engine source for building the CLI binary; the app integrates the installed `tesseract` binary, not the zip contents.
