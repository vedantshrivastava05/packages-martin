/**
 * Drives the compiled native-Tesseract OcrService + the field-extraction parser
 * over the sample invoices and prints the extracted fields (PO number etc.).
 *
 * Run:  node test-invoices/run-ocr.js
 */
const path = require('path');

const DIST = path.resolve(__dirname, '../backend/workflow/dist/src/ocr-app');
const { OcrService } = require(`${DIST}/ocr/ocr.service.js`);
const { ExtractorService } = require(`${DIST}/ocr/extractor.service.js`);
const { ConfidenceService } = require(`${DIST}/ocr/confidence.service.js`);
const { CfdiDetector } = require(`${DIST}/ocr/parser/cfdi.detector.js`);
const { LanguageDetector } = require(`${DIST}/ocr/parser/language.detector.js`);
const { DocumentTypeDetector } = require(`${DIST}/ocr/parser/document-type.detector.js`);
const { OcrParserService } = require(`${DIST}/ocr/parser/ocr-parser.service.js`);

// Only the 'eng' traineddata is installed locally, so force English here.
const config = { get: (key) => (key === 'ocr.language' ? 'eng' : undefined) };

const ocr = new OcrService(config);
const parser = new OcrParserService(
  new ExtractorService(),
  new ConfidenceService(config),
  new CfdiDetector(),
  new LanguageDetector(),
  new DocumentTypeDetector(),
);

// Use the resolved /private path; the /tmp symlink is blocked for child procs.
const files = ['invoice-1.png', 'invoice-2.png', 'invoice-3.png'].map((f) =>
  path.join(__dirname, f),
);

(async () => {
  for (const file of files) {
    const { text, confidence, tokens } = await ocr.recognize(file);
    const parsed = parser.parse({ rawText: text, ocrConfidence: confidence, tokens });
    console.log('\n========================================');
    console.log(path.basename(file), `(OCR confidence ${confidence.toFixed(1)})`);
    console.log('========================================');
    console.log('  supplierName :', parsed.supplierName);
    console.log('  invoiceNumber:', parsed.invoiceNumber);
    console.log('  invoiceDate  :', parsed.invoiceDate);
    console.log('  poNumber     :', parsed.poNumber);
    console.log('  subtotal     :', parsed.subtotal);
    console.log('  taxAmount    :', parsed.taxAmount);
    console.log('  totalAmount  :', parsed.totalAmount);
    console.log('  currency     :', parsed.currency);
    console.log('  documentType :', parsed.documentType);
    console.log('  confidence   :', parsed.confidenceScore, '| requiresReview:', parsed.requiresReview);
    if (parsed.reviewReason) console.log('  reviewReason :', parsed.reviewReason);
  }
})().catch((err) => {
  console.error('ERROR:', err);
  process.exit(1);
});
