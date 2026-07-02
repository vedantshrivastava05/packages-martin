/** Re-implements the PO lookup with logging to see which line/step wins. */
const path = require('path');
const fs = require('fs');
const COMPLEX = path.join(__dirname, 'complex');
const cache = JSON.parse(fs.readFileSync(path.join(COMPLEX, 'ocr-cache.json')));
const file = process.argv[2] || 'invoice-c09.png';

const PO_LABEL = /\b(?:p\.?\s*o\.?(?!\s*box)\s*(?:no\.?|number|#)?|purchase\s*order|order\s*(?:no\.?|number|#)|orden\s*de\s*compra|o\.?c\.?)\b/i;

function codeValue(s) {
  const t = s.replace(/[:#]/g, '').trim();
  if (!/\d/.test(t)) return null;
  if (/^\d{4}[\/\-.]\d{1,2}[\/\-.]\d{1,2}$/.test(t)) return null;
  if (/^\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}$/.test(t)) return null;
  if (!/^[A-Za-z0-9][A-Za-z0-9\-_/]{2,19}$/.test(t)) return null;
  return t;
}

function buildLines(tokens) {
  const map = new Map(); const order = [];
  for (const t of tokens) {
    const key = `${t.page}.${t.block}.${t.par}.${t.line}`;
    if (!map.has(key)) { map.set(key, []); order.push(key); }
    map.get(key).push(t);
  }
  return order.map((key) => {
    const ts = map.get(key).slice().sort((a, b) => a.left - b.left);
    return { tokens: ts, text: ts.map((t) => t.text).join(' '),
      top: Math.min(...ts.map((t) => t.top)), left: ts[0].left,
      right: Math.max(...ts.map((t) => t.left + t.width)) };
  });
}

const lines = buildLines(cache[file].tokens);
lines.forEach((line, i) => {
  const m = PO_LABEL.exec(line.text);
  if (!m) return;
  console.log(`line ${i} [top=${line.top} right=${line.right}] matched "${m[0]}" @${m.index} in: ${line.text.slice(0, 70)}`);
});
