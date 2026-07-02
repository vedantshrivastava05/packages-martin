/**
 * Fast extractor grader: runs the compiled ExtractorService against the cached
 * OCR output (<folder>/ocr-cache.json) and scores vs <folder>/answer-key.json.
 * No re-OCR, so iteration is instant after `npm run build`.
 *
 *   node test-invoices/grade-cache.js              # defaults to 'complex'
 *   node test-invoices/grade-cache.js varied       # any sibling folder
 *   node test-invoices/grade-cache.js varied -v    # verbose (every field)
 */
const path = require('path');
const fs = require('fs');

const DIST = path.resolve(__dirname, '../backend/workflow/dist/src/ocr-app');
const { ExtractorService } = require(`${DIST}/ocr/extractor.service.js`);

const DIR = process.argv.slice(2).find((a) => !a.startsWith('-')) || 'complex';
const FOLDER = path.join(__dirname, DIR);
const cache = JSON.parse(fs.readFileSync(path.join(FOLDER, 'ocr-cache.json')));
const key = JSON.parse(fs.readFileSync(path.join(FOLDER, 'answer-key.json')));
const verbose = process.argv.includes('-v');

const ex = new ExtractorService();

const norm = (s) => String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, '');
const fields = ['supplierName', 'supplierTaxId', 'invoiceNumber', 'poNumber', 'invoiceDate', 'currency', 'subtotal', 'tax', 'total'];
const score = Object.fromEntries(fields.map((f) => [f, 0]));
const n = key.length;
const failures = [];

for (const exp of key) {
  const c = cache[exp.file];
  if (!c) { console.log('NO CACHE', exp.file); continue; }
  const out = ex.extract(c.text, c.confidence, c.tokens);

  const checks = {
    supplierName: [out.supplier_name, exp.supplierName, norm(out.supplier_name) === norm(exp.supplierName)],
    supplierTaxId: [out.supplier_tax_id, exp.supplierTaxId, norm(out.supplier_tax_id) === norm(exp.supplierTaxId)],
    invoiceNumber: [out.invoice_number, exp.invoiceNumber, norm(out.invoice_number) === norm(exp.invoiceNumber)],
    poNumber: [out.po_number, exp.poNumber, norm(out.po_number) === norm(exp.poNumber)],
    invoiceDate: [out.invoice_date, exp.invoiceDate, out.invoice_date === exp.invoiceDate],
    currency: [out.currency, exp.currency, norm(out.currency) === norm(exp.currency)],
    subtotal: [out.subtotal, exp.subtotal, out.subtotal != null && Math.abs(out.subtotal - exp.subtotal) < 0.5],
    tax: [out.tax_amount, exp.tax, out.tax_amount != null && Math.abs(out.tax_amount - exp.tax) < 0.5],
    total: [out.total_amount, exp.total, out.total_amount != null && Math.abs(out.total_amount - exp.total) < 0.5],
  };

  const lineFails = [];
  for (const f of fields) {
    const [got, want, ok] = checks[f];
    if (ok) score[f] += 1;
    else lineFails.push(`${f}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
  }

  if (verbose || lineFails.length) {
    console.log(`\n${exp.file} (${exp.lineItemCount} items, ${exp.currency})`);
    if (verbose) for (const f of fields) {
      const [got, want, ok] = checks[f];
      console.log(`  ${ok ? 'OK ' : 'XX '} ${f}: ${JSON.stringify(got)}  (exp ${JSON.stringify(want)})`);
    } else {
      for (const lf of lineFails) console.log('  XX ' + lf);
    }
  }
}

console.log('\n' + '='.repeat(70));
console.log('ACCURACY:');
let totalPass = 0;
for (const f of fields) {
  totalPass += score[f];
  console.log(`  ${f.padEnd(14)}: ${score[f]}/${n}  (${Math.round((100 * score[f]) / n)}%)`);
}
console.log('-'.repeat(70));
console.log(`  OVERALL       : ${totalPass}/${n * fields.length}  (${Math.round((100 * totalPass) / (n * fields.length))}%)`);
