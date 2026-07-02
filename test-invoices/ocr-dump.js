/**
 * Runs native Tesseract over a folder of invoices ONCE and caches the raw
 * text + tokens to <folder>/ocr-cache.json. Re-run only when the images change.
 *
 *   node test-invoices/ocr-dump.js            # defaults to 'complex'
 *   node test-invoices/ocr-dump.js varied     # any sibling folder
 */
const path = require('path');
const fs = require('fs');

const DIST = path.resolve(__dirname, '../backend/workflow/dist/src/ocr-app');
const { OcrService } = require(`${DIST}/ocr/ocr.service.js`);

const config = { get: (key) => (key === 'ocr.language' ? 'eng' : undefined) };
const ocr = new OcrService(config);

const DIR = process.argv[2] || 'complex';
const FOLDER = path.join(__dirname, DIR);
const files = fs
  .readdirSync(FOLDER)
  .filter((f) => /^invoice-.*\.png$/.test(f))
  .sort();

(async () => {
  const out = {};
  for (const f of files) {
    const full = path.join(FOLDER, f);
    const { text, confidence, tokens } = await ocr.recognize(full);
    out[f] = { text, confidence, tokens: tokens || [] };
    console.log(`OCR ${f}: conf=${confidence.toFixed(1)} tokens=${(tokens || []).length}`);
  }
  const dest = path.join(FOLDER, 'ocr-cache.json');
  fs.writeFileSync(dest, JSON.stringify(out));
  console.log('wrote', dest);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
