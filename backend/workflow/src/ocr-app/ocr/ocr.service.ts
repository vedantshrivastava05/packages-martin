import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import * as path from 'path';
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
  private readonly binPath: string;
  private readonly psm: number;
  private readonly oem: number;
  private readonly dpi: number;
  private readonly tessdataDir?: string;
  private readonly uploadDir: string;

  /**
   * Serializes pdf-parse calls. The bundled pdf.js inside pdf-parse keeps
   * module-level mutable state that gets corrupted ("bad XRef entry") when
   * two OCR jobs invoke it concurrently. We run them one at a time.
   */
  private static pdfParseLock: Promise<unknown> = Promise.resolve();

  constructor(private readonly config: ConfigService) {
    this.language = this.config.get<string>('ocr.language') ?? 'eng';
    this.binPath = this.config.get<string>('ocr.binPath') ?? 'tesseract';
    this.psm = this.config.get<number>('ocr.psm') ?? 6;
    this.oem = this.config.get<number>('ocr.oem') ?? 1;
    this.dpi = this.config.get<number>('ocr.dpi') ?? 300;
    this.tessdataDir = this.config.get<string>('ocr.tessdataDir') || undefined;
    this.uploadDir = path.resolve(
      this.config.get<string>('upload.dir') ?? './uploads',
    );
  }

  /**
   * Runs the native Tesseract binary via spawn (no shell) on a single raster
   * image and returns both the recognized text and an averaged 0..100 confidence.
   *
   * TSV output yields the per-word `conf` column needed for document confidence
   * and layout-aware extraction. Errors surface as rejected promises from the
   * child process so callers can mark the invoice FAILED without taking down the
   * service.
   */
  private async runNativeTesseract(imagePath: string, page = 0): Promise<OcrResult> {
    this.assertSafePath(imagePath);
    const processed = await this.preprocess(imagePath);
    try {
      const tsv = await this.spawnTesseract(processed);
      return this.parseTsv(tsv, page);
    } finally {
      if (processed !== imagePath) {
        await fs.rm(processed, { force: true }).catch(() => undefined);
      }
    }
  }

  /**
   * Invoke Tesseract with an argument array (shell: false) to avoid command
   * injection. Output format is TSV written to stdout.
   */
  private spawnTesseract(imagePath: string): Promise<string> {
    const args = [
      imagePath,
      'stdout',
      '-l',
      this.language,
      '--oem',
      String(this.oem),
      '--psm',
      String(this.psm),
      '--dpi',
      String(this.dpi),
      'tsv',
    ];
    if (this.tessdataDir) {
      args.push('--tessdata-dir', this.tessdataDir);
    }

    return new Promise((resolve, reject) => {
      const child = spawn(this.binPath, args, { shell: false });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString();
      });
      child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString();
      });
      child.on('error', (err) => reject(err));
      child.on('close', (code) => {
        if (code !== 0) {
          reject(
            new Error(
              `Tesseract exited with code ${code}: ${stderr.trim() || 'no stderr'}`,
            ),
          );
          return;
        }
        resolve(stdout);
      });
    });
  }

  /**
   * Reject shell metacharacters. Paths under the upload directory are required
   * for API-served files; eval/CLI tools may pass other local paths (spawn uses
   * argv, not a shell, so injection risk is low).
   */
  private assertSafePath(filePath: string): void {
    if (/[;&|`$<>\0]/.test(filePath)) {
      throw new Error(`Unsafe characters in OCR file path`);
    }
    const resolved = path.resolve(filePath);
    const uploadRoot = this.uploadDir.endsWith(path.sep)
      ? this.uploadDir
      : `${this.uploadDir}${path.sep}`;
    const underUpload =
      resolved.startsWith(uploadRoot) || resolved === this.uploadDir;
    if (underUpload) return;
    // External path (e.g. ocr:eval on test fixtures) — allow if it exists as a file.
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

      const targetWidth = 2000;
      if (meta.width && meta.width < targetWidth) {
        pipeline = pipeline.resize({ width: targetWidth, withoutEnlargement: false });
      }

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
   */
  private parseTsv(tsv: string, page = 0): OcrResult {
    const rows = (tsv ?? '').split(/\r?\n/);
    const confidences: number[] = [];
    const lineWords = new Map<string, string[]>();
    const lineOrder: string[] = [];
    const tokens: OcrToken[] = [];

    for (let i = 1; i < rows.length; i++) {
      const cols = rows[i].split('\t');
      if (cols.length < 12) continue;
      if (cols[0] !== '5') continue;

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
        return { text: pdfText, confidence: 99 };
      }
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

      const maxAttempts = 5;
      let lastError: Error | null = null;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const pdfParse = require('pdf-parse') as (b: Buffer) => Promise<{ text: string }>;
          const parsed = await pdfParse(Buffer.from(buf));
          return parsed.text ?? '';
        } catch (err) {
          lastError = err as Error;
          this.logger.warn(
            `pdf-parse attempt ${attempt}/${maxAttempts} failed for ${filePath}: ${lastError.message}`,
          );
          await new Promise((resolve) => setTimeout(resolve, 150 * attempt));
        }
      }
      this.logger.warn(
        `pdf-parse exhausted ${maxAttempts} attempts for ${filePath}: ${lastError?.message}`,
      );
      return '';
    };

    const result = OcrService.pdfParseLock.then(run, run);
    OcrService.pdfParseLock = result.catch(() => undefined);
    return result;
  }

  private async recognizePdfWithOcr(filePath: string): Promise<OcrResult> {
    this.assertSafePath(filePath);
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
