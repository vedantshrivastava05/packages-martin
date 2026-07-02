import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { promises as fs } from 'fs';
import * as path from 'path';
import { recognize as tesseractRecognize } from 'node-tesseract-ocr';
import sharp from 'sharp';
import { OcrToken } from './interfaces/ocr-token.interface';

export interface OcrResult {
  text: string;
  confidence: number; // 0..100
  /**
   * Per-word bounding boxes from the OCR pass, enabling layout-aware field
   * extraction. Absent for the digital-PDF text-layer fast path (no raster
   * positions exist there), in which case the parser falls back to regex.
   */
  tokens?: OcrToken[];
}

@Injectable()
export class OcrService {
  private readonly logger = new Logger(OcrService.name);
  private readonly language: string;
  private readonly tessdataDir?: string;

  /**
   * Serializes pdf-parse calls. The bundled pdf.js inside pdf-parse keeps
   * module-level mutable state that gets corrupted ("bad XRef entry") when
   * two OCR jobs invoke it concurrently. We run them one at a time.
   */
  private static pdfParseLock: Promise<unknown> = Promise.resolve();

  constructor(private readonly config: ConfigService) {
    this.language = this.config.get<string>('ocr.language') ?? 'eng';
    this.tessdataDir = this.config.get<string>('ocr.tessdataDir') || undefined;
  }

  /**
   * Runs the native Tesseract binary (via the node-tesseract-ocr CLI wrapper)
   * on a single raster image and returns both the recognized text and an
   * averaged 0..100 confidence.
   *
   * We request TSV output (`presets: ['tsv']`) so a single OCR pass yields the
   * per-word `conf` column needed to compute a real document confidence — the
   * CLI's default text mode returns no confidence at all. Errors surface as a
   * rejected promise from the spawned process (no in-process worker to crash),
   * so callers can mark the invoice FAILED without taking down the service.
   */
  private async runNativeTesseract(imagePath: string, page = 0): Promise<OcrResult> {
    const processed = await this.preprocess(imagePath);
    try {
      const config: Record<string, unknown> = {
        lang: this.language,
        oem: 1,
        psm: 3,
        presets: ['tsv'],
      };
      // Point the engine at the high-accuracy tessdata_best models when configured;
      // otherwise Tesseract falls back to its compiled-in default location.
      if (this.tessdataDir) config['tessdata-dir'] = this.tessdataDir;

      const tsv = await tesseractRecognize(processed, config);
      return this.parseTsv(tsv, page);
    } finally {
      if (processed !== imagePath) {
        await fs.rm(processed, { force: true }).catch(() => undefined);
      }
    }
  }

  /**
   * Image clean-up before OCR. This is the single biggest accuracy lever for
   * scanned/photographed documents: greyscale + contrast-normalise removes
   * colour/lighting noise, upscaling gives Tesseract more pixels per glyph, and
   * thresholding flattens the background to pure white. Returns a temp file path
   * (caller deletes it); on any failure we fall back to the original image so a
   * preprocessing hiccup never blocks OCR.
   */
  private async preprocess(imagePath: string): Promise<string> {
    const outPath = `${imagePath}.pre.png`;
    try {
      const meta = await sharp(imagePath).metadata();
      let pipeline = sharp(imagePath).grayscale().normalize();

      // Upscale narrow images toward a ~300 DPI-equivalent width so small text
      // is legible; never downscale (that would destroy detail).
      const targetWidth = 2000;
      if (meta.width && meta.width < targetWidth) {
        pipeline = pipeline.resize({ width: targetWidth, withoutEnlargement: false });
      }

      // Binarise: after contrast-normalisation a global threshold cleanly
      // separates ink from background without eating thin strokes.
      pipeline = pipeline.threshold(150);

      await pipeline.png().toFile(outPath);
      return outPath;
    } catch (err) {
      this.logger.warn(
        `Preprocess failed for ${path.basename(imagePath)}, using original: ${(err as Error).message}`,
      );
      return imagePath;
    }
  }

  /**
   * Parses Tesseract TSV output into reconstructed text + averaged confidence.
   * TSV columns: level, page, block, par, line, word, left, top, width,
   * height, conf, text. Only word-level rows (level 5) carry a real `conf`
   * (non-text rows report -1); words are regrouped into lines by their
   * block/paragraph/line indices so the downstream regex parser still sees a
   * line-structured document.
   */
  private parseTsv(tsv: string, page = 0): OcrResult {
    const rows = (tsv ?? '').split(/\r?\n/);
    const confidences: number[] = [];
    const lineWords = new Map<string, string[]>();
    const lineOrder: string[] = [];
    const tokens: OcrToken[] = [];

    // Skip the header row (index 0).
    for (let i = 1; i < rows.length; i++) {
      const cols = rows[i].split('\t');
      if (cols.length < 12) continue;
      if (cols[0] !== '5') continue; // word-level rows only

      const conf = Number.parseFloat(cols[10]);
      if (Number.isFinite(conf) && conf >= 0) confidences.push(conf);

      const word = cols[11];
      if (word && word.trim().length > 0) {
        const block = Number.parseInt(cols[2], 10);
        const par = Number.parseInt(cols[3], 10);
        const line = Number.parseInt(cols[4], 10);
        const key = `${block}.${par}.${line}`;
        if (!lineWords.has(key)) {
          lineWords.set(key, []);
          lineOrder.push(key);
        }
        lineWords.get(key)!.push(word);

        tokens.push({
          text: word,
          conf: Number.isFinite(conf) ? conf : 0,
          left: Number.parseInt(cols[6], 10) || 0,
          top: Number.parseInt(cols[7], 10) || 0,
          width: Number.parseInt(cols[8], 10) || 0,
          height: Number.parseInt(cols[9], 10) || 0,
          block,
          par,
          line,
          page,
        });
      }
    }

    const text = lineOrder
      .map((key) => lineWords.get(key)!.join(' '))
      .join('\n')
      .trim();
    const confidence = confidences.length
      ? confidences.reduce((sum, c) => sum + c, 0) / confidences.length
      : 0;

    return { text, confidence, tokens };
  }

  /**
   * Cheap first-line defence against garbage uploads: reject files that are
   * too small or lack a valid image magic-number before they ever reach
   * Tesseract. Anything that passes this check but still fails to decode is
   * caught as a rejected promise from the spawned tesseract process.
   */
  private async assertReadableImage(filePath: string): Promise<void> {
    const buf = await fs.readFile(filePath);
    if (buf.length < 100) {
      throw new Error(
        `Image too small to be a valid document (${buf.length} bytes): ${path.basename(filePath)}`,
      );
    }
    const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    const isPng =
      buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    const isTiffLE =
      buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a && buf[3] === 0x00;
    const isTiffBE =
      buf[0] === 0x4d && buf[1] === 0x4d && buf[2] === 0x00 && buf[3] === 0x2a;
    if (!(isJpg || isPng || isTiffLE || isTiffBE)) {
      throw new Error(
        `Unrecognized or corrupt image header: ${path.basename(filePath)}`,
      );
    }
  }

  /**
   * Performs OCR on a file located at `filePath`.
   * - PDFs: try fast text extraction first; if it yields no text, OCR every page after rasterizing.
   * - Images: direct Tesseract recognize.
   */
  async recognize(filePath: string): Promise<OcrResult> {
    if (!(await this.fileExists(filePath))) {
      throw new Error(`File not found: ${filePath}`);
    }

    const ext = path.extname(filePath).toLowerCase();

    if (ext === '.pdf') {
      const pdfText = await this.extractPdfText(filePath);
      if (pdfText && pdfText.trim().length > 50) {
        // PDF had a real text layer -> very high confidence.
        return { text: pdfText, confidence: 99 };
      }
      // Otherwise rasterize and OCR.
      return this.recognizePdfWithOcr(filePath);
    }

    return this.recognizeImage(filePath);
  }

  private async recognizeImage(filePath: string): Promise<OcrResult> {
    await this.assertReadableImage(filePath);
    const { text, confidence, tokens } = await this.runNativeTesseract(filePath);
    if (!text) throw new Error('OCR returned an empty result');
    return { text, confidence, tokens };
  }

  private async extractPdfText(filePath: string): Promise<string> {
    const run = async (): Promise<string> => {
      let buf: Buffer;
      try {
        buf = await fs.readFile(filePath);
      } catch (err) {
        this.logger.warn(`Could not read PDF ${filePath}: ${(err as Error).message}`);
        return '';
      }

      // pdf.js often fails the first 1-2 parses of a PDF with a quirky xref
      // (errors vary: "bad XRef entry", "Invalid number", "Illegal character")
      // before a fresh buffer copy parses cleanly. A few attempts gives headroom.
      const maxAttempts = 5;
      let lastError: Error | null = null;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          // Lazy import — pdf-parse pulls heavy deps.
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const pdfParse = require('pdf-parse') as (b: Buffer) => Promise<{ text: string }>;
          // pdf.js detaches the underlying ArrayBuffer on parse, so each attempt
          // must get an independent copy — otherwise retries see neutered data
          // and fail deterministically with "bad XRef entry".
          const parsed = await pdfParse(Buffer.from(buf));
          return parsed.text ?? '';
        } catch (err) {
          lastError = err as Error;
          this.logger.warn(
            `pdf-parse attempt ${attempt}/${maxAttempts} failed for ${filePath}: ${lastError.message}`,
          );
          // Brief backoff lets any transient pdf.js state settle before retrying.
          await new Promise((resolve) => setTimeout(resolve, 150 * attempt));
        }
      }
      this.logger.warn(
        `pdf-parse exhausted ${maxAttempts} attempts for ${filePath}: ${lastError?.message}`,
      );
      return '';
    };

    // Chain onto the lock so only one pdf-parse executes at a time, regardless
    // of how many OCR jobs run concurrently. Keep the lock always-resolved so a
    // single failure never wedges the chain.
    const result = OcrService.pdfParseLock.then(run, run);
    OcrService.pdfParseLock = result.catch(() => undefined);
    return result;
  }

  private async recognizePdfWithOcr(filePath: string): Promise<OcrResult> {
    let pdf2pic: typeof import('pdf2pic') | null = null;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      pdf2pic = require('pdf2pic');
    } catch {
      pdf2pic = null;
    }

    if (!pdf2pic) {
      this.logger.warn(
        'pdf2pic not available — cannot OCR scanned PDFs without a text layer. ' +
          'Install Poppler/GraphicsMagick or upload images instead.',
      );
      throw new Error('Scanned PDF OCR not available in this environment');
    }

    const tmpDir = await fs.mkdtemp(path.join(path.dirname(filePath), 'pdf-ocr-'));
    try {
      const converter = pdf2pic.fromPath(filePath, {
        density: 300,
        savePath: tmpDir,
        saveFilename: 'page',
        format: 'png',
        width: 2480,
        height: 3508,
      });
      const pages = await converter.bulk(-1, { responseType: 'image' });

      let combinedText = '';
      let confidenceSum = 0;
      let pageCount = 0;
      const allTokens: OcrToken[] = [];

      for (const page of pages) {
        if (!page.path) continue;
        const { text, confidence, tokens } = await this.runNativeTesseract(
          page.path,
          pageCount,
        );
        combinedText += `${text}\n`;
        confidenceSum += confidence;
        if (tokens) allTokens.push(...tokens);
        pageCount += 1;
      }

      if (!combinedText.trim()) throw new Error('OCR returned an empty result for PDF');

      return {
        text: combinedText.trim(),
        confidence: pageCount ? confidenceSum / pageCount : 0,
        tokens: allTokens,
      };
    } finally {
      await this.cleanupDir(tmpDir);
    }
  }

  private async cleanupDir(dir: string): Promise<void> {
    try {
      await fs.rm(dir, { recursive: true, force: true });
    } catch (err) {
      this.logger.warn(`Failed to clean tmp dir ${dir}: ${(err as Error).message}`);
    }
  }

  private async fileExists(p: string): Promise<boolean> {
    try {
      await fs.access(p);
      return true;
    } catch {
      return false;
    }
  }
}
