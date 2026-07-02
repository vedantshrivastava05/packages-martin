const path = require('path');
const fs = require('fs');
const COMPLEX = path.join(__dirname, 'complex');
const cache = JSON.parse(fs.readFileSync(path.join(COMPLEX, 'ocr-cache.json')));
const file = process.argv[2] || 'invoice-c09.png';

const TOTAL_LABEL = /\b(?:total\s*due|amount\s*due|balance\s*due|grand\s*total|importe\s*total|total\s*a\s*pagar|total)\b/i;
const SUBTOTAL_LABEL = /\b(?:sub\s*total|subtotal|importe\s*bruto|base\s*imponible)\b/i;

function parseMoneyToken(s) {
  if (/%/.test(s)) return null;
  if (/\d[\/\-.]\d{1,2}[\/\-.]\d/.test(s)) return null;
  const m = s.match(/(\d{1,3}(?:[,\s]\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/);
  if (!m) return null;
  const hasCurrency = /[\$€£¥]/.test(s);
  const hasDecimalOrSep = /[.,]/.test(m[1]);
  if (!hasCurrency && !hasDecimalOrSep) return null;
  return Number(m[1].replace(/[,\s]/g, ''));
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
  if (SUBTOTAL_LABEL.test(line.text)) return;
  const m = TOTAL_LABEL.exec(line.text);
  if (!m) return;
  const labelHeight = Math.max(1, ...line.tokens.map((t) => t.height || 0));
  const labelCenter = line.top + labelHeight / 2;
  console.log(`\nline ${i} matched "${m[0]}" top=${line.top} right=${line.right} h=${labelHeight} text="${line.text.slice(0,40)}"`);
  for (let j = 0; j < lines.length; j++) {
    if (j === i) continue;
    for (const t of lines[j].tokens) {
      if (t.left < line.right - 10) continue;
      const tH = t.height || labelHeight;
      const tC = t.top + tH / 2;
      const aligned = Math.abs(tC - labelCenter) <= Math.max(labelHeight, tH) * 0.7;
      const v = parseMoneyToken(t.text);
      if (aligned && v !== null) console.log(`   CANDIDATE left=${t.left} top=${t.top} "${t.text}" -> ${v}`);
    }
  }
});
