/** Prints reading-order token lines (text + geometry) from the OCR cache. */
const path = require('path');
const fs = require('fs');

const COMPLEX = path.join(__dirname, 'complex');
const cache = JSON.parse(fs.readFileSync(path.join(COMPLEX, 'ocr-cache.json')));

const file = process.argv[2] || 'invoice-c01.png';
const entry = cache[file];
if (!entry) {
  console.error('no cache for', file);
  process.exit(1);
}

function buildLines(tokens) {
  const map = new Map();
  const order = [];
  for (const t of tokens) {
    const key = `${t.page}.${t.block}.${t.par}.${t.line}`;
    if (!map.has(key)) {
      map.set(key, []);
      order.push(key);
    }
    map.get(key).push(t);
  }
  return order.map((key) => {
    const ts = map.get(key).slice().sort((a, b) => a.left - b.left);
    return {
      text: ts.map((t) => t.text).join(' '),
      top: Math.min(...ts.map((t) => t.top)),
      left: ts[0].left,
      right: Math.max(...ts.map((t) => t.left + t.width)),
    };
  });
}

console.log('===== RAW TEXT:', file, '=====');
console.log(entry.text);
console.log('\n===== LINES (top,left->right : text) =====');
for (const l of buildLines(entry.tokens)) {
  console.log(`[t=${String(l.top).padStart(4)} l=${String(l.left).padStart(4)} r=${String(l.right).padStart(4)}]  ${l.text}`);
}
