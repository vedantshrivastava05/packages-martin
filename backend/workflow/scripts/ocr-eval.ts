/**
 * OCR evaluation harness.
 *
 * Runs the real OCR + parse pipeline over a single file or a folder of sample
 * invoices and prints the extracted JSON for each, so you can eyeball/measure
 * recognition + extraction quality before and after changes.
 *
 * It wires the services by hand (no Nest DI, no DB/Redis): master-data
 * cross-referencing is simply skipped (the parser's MasterDataService is
 * optional). It honors the same OCR_* env vars as the running service.
 *
 * Usage:
 *   npm run ocr:eval -- ./samples                 # a folder
 *   npm run ocr:eval -- ./samples/invoice-01.pdf  # a single file
 */
import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { promises as fs } from 'fs';
import * as path from 'path';
import ocrConfiguration from '../src/ocr-app/config/configuration';
import { ALLOWED_EXTENSIONS } from '../src/ocr-app/common/constants';
import { ConfidenceService } from '../src/ocr-app/ocr/confidence.service';
import { ExtractorService } from '../src/ocr-app/ocr/extractor.service';
import { OcrService } from '../src/ocr-app/ocr/ocr.service';
import { CfdiDetector } from '../src/ocr-app/ocr/parser/cfdi.detector';
import { DocumentTypeDetector } from '../src/ocr-app/ocr/parser/document-type.detector';
import { LanguageDetector } from '../src/ocr-app/ocr/parser/language.detector';
import { OcrParserService } from '../src/ocr-app/ocr/parser/ocr-parser.service';

function makeConfig(): ConfigService {
  const cfg = ocrConfiguration() as unknown as Record<string, unknown>;
  const get = (key: string): unknown =>
    key.split('.').reduce<unknown>(
      (obj, k) => (obj && typeof obj === 'object' ? (obj as Record<string, unknown>)[k] : undefined),
      cfg,
    );
  return { get } as unknown as ConfigService;
}

async function listTargets(input: string): Promise<string[]> {
  const stat = await fs.stat(input);
  if (stat.isFile()) return [input];
  const entries = await fs.readdir(input);
  return entries
    .filter((f) => (ALLOWED_EXTENSIONS as readonly string[]).includes(path.extname(f).toLowerCase()))
    .map((f) => path.join(input, f))
    .sort();
}

async function main(): Promise<void> {
  const input = process.argv[2];
  if (!input) {
    console.error('Usage: npm run ocr:eval -- <file-or-folder>');
    process.exit(1);
  }

  const config = makeConfig();
  const ocr = new OcrService(config);
  const extractor = new ExtractorService();
  const confidence = new ConfidenceService(config);
  const parser = new OcrParserService(
    extractor,
    confidence,
    new CfdiDetector(),
    new LanguageDetector(),
    new DocumentTypeDetector(),
    // MasterDataService intentionally omitted (no DB in the harness).
  );

  const targets = await listTargets(input);
  if (targets.length === 0) {
    console.error(`No supported files found in ${input}`);
    process.exit(1);
  }

  const summary: Array<{ file: string; ocrConfidence: number; score: number; review: boolean }> = [];

  for (const file of targets) {
    const name = path.basename(file);
    try {
      const result = await ocr.recognize(file);
      const parsed = await parser.parse({
        rawText: result.text,
        ocrConfidence: result.confidence,
        tokens: result.tokens,
      });
      // eslint-disable-next-line no-console
      console.log(
        JSON.stringify(
          {
            file: name,
            ocrConfidence: Math.round(result.confidence),
            tokenCount: result.tokens?.length ?? 0,
            parsed,
          },
          null,
          2,
        ),
      );
      summary.push({
        file: name,
        ocrConfidence: Math.round(result.confidence),
        score: parsed.confidenceScore,
        review: parsed.requiresReview,
      });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`FAILED ${name}: ${(err as Error).message}`);
      summary.push({ file: name, ocrConfidence: 0, score: 0, review: true });
    }
  }

  // eslint-disable-next-line no-console
  console.log('\n=== Summary ===');
  // eslint-disable-next-line no-console
  console.table(summary);

}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
