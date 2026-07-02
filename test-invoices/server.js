/**
 * Lightweight browser harness for the native-Tesseract OCR pipeline.
 *
 * It wraps the REAL compiled OcrService + OcrParserService (the code we just
 * improved) in a tiny Express server so invoices can be uploaded and the
 * extracted fields inspected in a browser - without needing Postgres, Redis,
 * Keycloak or the full Nest app.
 *
 * Run:  node test-invoices/server.js   ->  http://localhost:4000
 */
const path = require('path');
const fs = require('fs');

const WF = path.resolve(__dirname, '../backend/workflow');
const express = require(path.join(WF, 'node_modules/express'));
const multer = require(path.join(WF, 'node_modules/multer'));

const DIST = path.join(WF, 'dist/src/ocr-app');
const { OcrService } = require(`${DIST}/ocr/ocr.service.js`);
const { ExtractorService } = require(`${DIST}/ocr/extractor.service.js`);
const { ConfidenceService } = require(`${DIST}/ocr/confidence.service.js`);
const { CfdiDetector } = require(`${DIST}/ocr/parser/cfdi.detector.js`);
const { LanguageDetector } = require(`${DIST}/ocr/parser/language.detector.js`);
const { DocumentTypeDetector } = require(`${DIST}/ocr/parser/document-type.detector.js`);
const { OcrParserService } = require(`${DIST}/ocr/parser/ocr-parser.service.js`);

// Only the 'eng' model is installed locally; force English.
const config = { get: (k) => (k === 'ocr.language' ? 'eng' : undefined) };
const ocr = new OcrService(config);
const parser = new OcrParserService(
  new ExtractorService(),
  new ConfidenceService(config),
  new CfdiDetector(),
  new LanguageDetector(),
  new DocumentTypeDetector(),
);

const uploadDir = path.join(__dirname, '.uploads');
fs.mkdirSync(uploadDir, { recursive: true });
const storage = multer.diskStorage({
  destination: uploadDir,
  filename: (req, file, cb) =>
    cb(null, `${Date.now()}-${file.originalname.replace(/[^\w.\-]/g, '_')}`),
});
const upload = multer({ storage });

const app = express();
app.use('/samples', express.static(__dirname));

app.post('/ocr', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  try {
    const result = await ocr.recognize(req.file.path);
    const parsed = parser.parse({
      rawText: result.text,
      ocrConfidence: result.confidence,
      tokens: result.tokens,
    });
    res.json({
      ocrConfidence: result.confidence,
      tokenCount: result.tokens ? result.tokens.length : 0,
      fields: parsed,
      rawText: result.text,
    });
  } catch (err) {
    res.status(500).json({ error: String((err && err.message) || err) });
  } finally {
    fs.rm(req.file.path, { force: true }, () => {});
  }
});

app.get('/', (_req, res) => res.type('html').send(PAGE));

const PORT = 4000;
app.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`OCR demo running on http://localhost:${PORT}`);
});

const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Invoice OCR - Native Tesseract</title>
<style>
  :root { --bg:#0b1020; --card:#151b30; --line:#26314f; --txt:#e7ecf6; --muted:#93a0bd; --accent:#5b8cff; --good:#37d399; --warn:#ffb454; }
  * { box-sizing:border-box; }
  body { margin:0; font-family:ui-sans-serif,system-ui,Segoe UI,Roboto,Arial; background:var(--bg); color:var(--txt); }
  header { padding:24px 28px; border-bottom:1px solid var(--line); }
  header h1 { margin:0; font-size:20px; }
  header p { margin:6px 0 0; color:var(--muted); font-size:13px; }
  main { max-width:1000px; margin:0 auto; padding:24px 20px 60px; }
  .drop { border:2px dashed var(--line); border-radius:14px; padding:40px; text-align:center; background:var(--card); transition:.15s; cursor:pointer; }
  .drop.drag { border-color:var(--accent); background:#1a2440; }
  .drop input { display:none; }
  .hint { color:var(--muted); font-size:13px; margin-top:8px; }
  .samples { margin:16px 0 0; display:flex; gap:8px; flex-wrap:wrap; align-items:center; }
  .samples span { color:var(--muted); font-size:13px; }
  .samples button { background:#1d2742; color:var(--txt); border:1px solid var(--line); border-radius:8px; padding:6px 12px; cursor:pointer; font-size:13px; }
  .samples button:hover { border-color:var(--accent); }
  .status { margin:18px 0; color:var(--muted); font-size:14px; min-height:20px; }
  .grid { display:grid; grid-template-columns:1fr 1fr; gap:18px; margin-top:8px; }
  @media(max-width:760px){ .grid{ grid-template-columns:1fr; } }
  .card { background:var(--card); border:1px solid var(--line); border-radius:14px; padding:18px; }
  .card h2 { margin:0 0 12px; font-size:14px; color:var(--muted); font-weight:600; text-transform:uppercase; letter-spacing:.04em; }
  table { width:100%; border-collapse:collapse; font-size:14px; }
  td { padding:8px 6px; border-bottom:1px solid var(--line); vertical-align:top; }
  td.k { color:var(--muted); width:42%; }
  td.v { font-weight:600; }
  .pill { display:inline-block; padding:3px 10px; border-radius:999px; font-size:12px; font-weight:700; }
  .pill.ok { background:rgba(55,211,153,.15); color:var(--good); }
  .pill.warn { background:rgba(255,180,84,.15); color:var(--warn); }
  pre { white-space:pre-wrap; word-break:break-word; font-size:12.5px; color:#cdd7ef; background:#0e1426; border:1px solid var(--line); border-radius:10px; padding:14px; max-height:420px; overflow:auto; }
  .preview img { max-width:100%; border-radius:10px; border:1px solid var(--line); }
</style>
</head>
<body>
<header>
  <h1>Invoice OCR &mdash; native Tesseract (tessdata best + layout-aware extraction)</h1>
  <p>Upload an invoice (PNG/JPG/TIFF/PDF). Runs the real OcrService + parser. No DB or auth.</p>
</header>
<main>
  <label class="drop" id="drop">
    <input type="file" id="file" accept=".png,.jpg,.jpeg,.tif,.tiff,.pdf" />
    <div><strong>Click to choose</strong> or drag an invoice here</div>
    <div class="hint">PNG / JPG / TIFF / PDF, up to 10 MB</div>
  </label>
  <div class="samples">
    <span>Try a sample:</span>
    <button data-s="invoice-1.png">invoice-1</button>
    <button data-s="invoice-2.png">invoice-2</button>
    <button data-s="invoice-3.png">invoice-3</button>
  </div>
  <div class="status" id="status"></div>
  <div class="grid" id="results" style="display:none">
    <div class="card">
      <h2>Extracted fields</h2>
      <table id="fields"></table>
    </div>
    <div>
      <div class="card preview"><h2>Document</h2><div id="preview"></div></div>
      <div class="card" style="margin-top:18px"><h2>Raw OCR text</h2><pre id="raw"></pre></div>
    </div>
  </div>
</main>
<script>
  const $ = (id) => document.getElementById(id);
  const drop = $('drop'), fileInput = $('file'), statusEl = $('status');

  ['dragenter','dragover'].forEach(e => drop.addEventListener(e, ev => { ev.preventDefault(); drop.classList.add('drag'); }));
  ['dragleave','drop'].forEach(e => drop.addEventListener(e, ev => { ev.preventDefault(); drop.classList.remove('drag'); }));
  drop.addEventListener('drop', ev => { if (ev.dataTransfer.files[0]) sendFile(ev.dataTransfer.files[0]); });
  fileInput.addEventListener('change', () => { if (fileInput.files[0]) sendFile(fileInput.files[0]); });
  document.querySelectorAll('.samples button').forEach(b =>
    b.addEventListener('click', async () => {
      const name = b.dataset.s;
      statusEl.textContent = 'Loading sample ' + name + '...';
      const blob = await (await fetch('/samples/' + name)).blob();
      sendFile(new File([blob], name, { type: blob.type }));
    }));

  function money(v){ return v === null || v === undefined ? '—' : v; }

  async function sendFile(file) {
    statusEl.textContent = 'Running OCR on ' + file.name + '...';
    $('results').style.display = 'none';
    const fd = new FormData(); fd.append('file', file);
    let data;
    try { data = await (await fetch('/ocr', { method:'POST', body:fd })).json(); }
    catch (e) { statusEl.textContent = 'Request failed: ' + e; return; }
    if (data.error) { statusEl.textContent = 'Error: ' + data.error; return; }

    const f = data.fields;
    const review = f.requiresReview;
    statusEl.innerHTML = 'OCR confidence <strong>' + data.ocrConfidence.toFixed(1) +
      '</strong> &middot; ' + data.tokenCount + ' tokens &middot; score <strong>' + f.confidenceScore + '</strong> ' +
      '<span class="pill ' + (review?'warn':'ok') + '">' + (review?'NEEDS REVIEW':'AUTO-OK') + '</span>';

    const rows = [
      ['Supplier', f.supplierName], ['Invoice #', f.invoiceNumber], ['Invoice date', f.invoiceDate],
      ['PO number', f.poNumber], ['Subtotal', money(f.subtotal)], ['Tax', money(f.taxAmount)],
      ['Total', money(f.totalAmount)], ['Currency', f.currency], ['Document type', f.documentType],
      ['Language', f.language], ['Line items', (f.lineItems||[]).length],
    ];
    $('fields').innerHTML = rows.map(r =>
      '<tr><td class="k">' + r[0] + '</td><td class="v">' + (r[1] ?? '—') + '</td></tr>').join('');
    $('raw').textContent = data.rawText || '(empty)';

    const url = URL.createObjectURL(file);
    $('preview').innerHTML = file.type === 'application/pdf'
      ? '<div class="hint">PDF uploaded (no inline preview)</div>'
      : '<img src="' + url + '" alt="invoice" />';
    $('results').style.display = 'grid';
  }
</script>
</body>
</html>`;
