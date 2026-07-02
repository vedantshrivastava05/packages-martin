import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuditAction, DocumentType, InvoiceStatus, Prisma } from '@prisma/client';
import { Queue } from 'bullmq';
import { createReadStream, ReadStream } from 'fs';
import { promises as fs } from 'fs';
import * as path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { AuditService } from '../audit/audit.service';
import {
  ALLOWED_EXTENSIONS,
  ALLOWED_MIME_TYPES,
  JOBS,
  QUEUES,
  UPLOAD_SUBFOLDERS,
} from '../common/constants';
import { FilesService } from '../files/files.service';
import { OcrService } from '../ocr/ocr.service';
import { OcrParserService } from '../ocr/parser/ocr-parser.service';
import type { ParsedInvoice } from '../ocr/parser/parsed-invoice.interface';
import { PrismaService } from '../prisma/prisma.service';
import { CommitInvoiceDto } from './dto/commit-invoice.dto';
import { InvoiceQueryDto } from './dto/invoice-query.dto';
import { UpdateOcrInvoiceDto } from './dto/update-ocr-invoice.dto';

/** Result of a stateless OCR extraction (no DB write). */
export interface ExtractionResult {
  stagingId: string;
  file: { originalFilename: string; mimeType: string; fileSize: number };
  fields: ParsedInvoice;
}

@Injectable()
export class InvoicesService implements OnModuleInit {
  private readonly logger = new Logger(InvoicesService.name);
  private readonly maxFileSizeBytes: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FilesService,
    private readonly audit: AuditService,
    private readonly config: ConfigService,
    private readonly ocr: OcrService,
    private readonly parser: OcrParserService,
    @InjectQueue(QUEUES.UPLOAD) private readonly uploadQueue: Queue,
    @InjectQueue(QUEUES.OCR) private readonly ocrQueue: Queue,
  ) {
    const mb = this.config.get<number>('upload.maxFileSizeMB') ?? 10;
    this.maxFileSizeBytes = mb * 1024 * 1024;
  }

  /**
   * Recovery hook: re-enqueue any invoices that got stuck in QUEUED / UPLOADED /
   * OCR_PROCESSING because of an earlier crash, dead worker, or bad job id.
   * Without this, invoices created before the BullMQ jobId fix would never move.
   */
  async onModuleInit(): Promise<void> {
    const stuck = await this.prisma.invoice.findMany({
      where: {
        status: {
          in: [InvoiceStatus.RECEIVED, InvoiceStatus.OCR_PROCESSING],
        },
      },
      select: { id: true, filePath: true, status: true },
    });

    if (stuck.length === 0) return;

    this.logger.log(`Re-enqueueing ${stuck.length} stuck invoice(s) on startup`);
    for (const inv of stuck) {
      try {
        
        const exists = await this.files.exists(inv.filePath);
        if (!exists) {
          this.logger.warn(`Skipping ${inv.id}: file missing at ${inv.filePath}`);
          continue;
        }
        const jobId = `recover-${inv.id}-${Date.now()}`;
        await this.ocrQueue.add(JOBS.PROCESS_OCR, { invoiceId: inv.id }, { jobId });
        this.logger.log(`[ocr-queue] Recovery: re-enqueued invoice ${inv.id} as ${jobId}`);
      } catch (err) {
        this.logger.error(
          `Recovery enqueue failed for invoice ${inv.id}: ${(err as Error).message}`,
        );
      }
    }
  }

  // ---------------- Upload ----------------

  async upload(file: Express.Multer.File): Promise<{
    invoiceId: string;
    status: InvoiceStatus;
    message: string;
  }> {
    if (!file) throw new BadRequestException('No file uploaded');

    try {
      this.validateFile(file);
    } catch (err) {
      await this.rejectUploadedFile(file, (err as Error).message);
      throw err;
    }

    const ext = path.extname(file.originalname).toLowerCase();
    const storedName = `${Date.now()}-${uuidv4()}${ext}`;
    const rawDir = this.files.getSubfolderPath(UPLOAD_SUBFOLDERS.RAW);
    const rawPath = path.join(rawDir, storedName);

    await fs.mkdir(rawDir, { recursive: true });
    await fs.writeFile(rawPath, file.buffer);

    const invoice = await this.prisma.invoice.create({
      data: {
        filePath: rawPath,
        originalFilename: file.originalname,
        mimeType: file.mimetype,
        fileSize: file.size,
        status: InvoiceStatus.RECEIVED,
      },
    });

    await this.audit.log({
      invoiceId: invoice.id,
      action: AuditAction.FILE_UPLOADED,
      newValue: {
        originalFilename: file.originalname,
        size: file.size,
        mimeType: file.mimetype,
      },
      message: `File uploaded to ${rawPath}`,
    });

    // BullMQ rejects job ids containing ":" — use "-" as separator instead.
    const jobId = `upload-${invoice.id}`;
    try {
      const job = await this.uploadQueue.add(
        JOBS.PROCESS_UPLOAD,
        { invoiceId: invoice.id },
        { jobId },
      );
      this.logger.log(
        `[upload-queue] Enqueued job ${job.id} for invoice ${invoice.id} (file=${file.originalname})`,
      );
    } catch (err) {
      const message = (err as Error).message;
      this.logger.error(`[upload-queue] Failed to enqueue invoice ${invoice.id}: ${message}`);
      await this.prisma.invoice.update({
        where: { id: invoice.id },
        data: { status: InvoiceStatus.FAILED, errorMessage: `Enqueue failed: ${message}` },
      });
      await this.audit.log({
        invoiceId: invoice.id,
        action: AuditAction.OCR_FAILED,
        message: `Enqueue failed: ${message}`,
      });
      throw err;
    }

    // Row stays at RECEIVED until the OCR worker flips it to OCR_PROCESSING.
    // The legacy QUEUED state was dropped in the pipeline_v2 migration.
    return {
      invoiceId: invoice.id,
      status: InvoiceStatus.RECEIVED,
      message: 'File accepted and queued for OCR processing',
    };
  }

  // ----------- Stateless extract + human-verified commit (review flow) -----------

  /**
   * OCR-extract an uploaded file WITHOUT writing to the database. The file is
   * parked in the `staging` folder alongside a sidecar JSON (raw text + parsed
   * fields) so a later `commit()` can persist the human-verified values.
   */
  async extractFromUpload(file: Express.Multer.File): Promise<ExtractionResult> {
    if (!file) throw new BadRequestException('No file uploaded');
    this.validateFile(file);

    const ext = path.extname(file.originalname).toLowerCase();
    const stagingId = `staging-${Date.now()}-${uuidv4()}${ext}`;
    const stagingDir = this.files.getSubfolderPath(UPLOAD_SUBFOLDERS.STAGING);
    await fs.mkdir(stagingDir, { recursive: true });
    await fs.writeFile(path.join(stagingDir, stagingId), file.buffer);

    return this.runExtraction(stagingId, file.originalname, file.mimetype, file.size);
  }

  /**
   * Core extraction over a file that already lives in the `staging` folder.
   * Shared by direct uploads and OCI pulls. Returns parsed fields only — no DB.
   */
  async runExtraction(
    stagingId: string,
    originalFilename: string,
    mimeType: string,
    fileSize: number,
  ): Promise<ExtractionResult> {
    const stagingDir = this.files.getSubfolderPath(UPLOAD_SUBFOLDERS.STAGING);
    const stagingPath = path.join(stagingDir, stagingId);

    try {
      const ocr = await this.ocr.recognize(stagingPath);
      const parsed = await this.parser.parse({
        rawText: ocr.text,
        ocrConfidence: ocr.confidence,
        tokens: ocr.tokens,
      });

      // Sidecar lets commit() persist even if the reviewer makes no edits.
      const sidecar = { rawOcrText: ocr.text, originalFilename, mimeType, fileSize, parsed };
      await fs.writeFile(`${stagingPath}.json`, JSON.stringify(sidecar), 'utf8');

      return { stagingId, file: { originalFilename, mimeType, fileSize }, fields: parsed };
    } catch (err) {
      // Never leave an orphan staged file behind on failure.
      await this.files.deleteIfExists(stagingPath);
      await this.files.deleteIfExists(`${stagingPath}.json`);
      throw err;
    }
  }

  /**
   * Persist the human-verified fields to the database and move the staged file
   * into `processed`. This is the ONLY place a verified invoice gets stored.
   */
  async commit(dto: CommitInvoiceDto) {
    const stagingDir = this.files.getSubfolderPath(UPLOAD_SUBFOLDERS.STAGING);
    const safeId = path.basename(dto.stagingId);
    if (safeId !== dto.stagingId || safeId.includes('..')) {
      throw new BadRequestException('Invalid stagingId');
    }
    const stagingPath = path.join(stagingDir, safeId);
    if (!(await this.files.exists(stagingPath))) {
      throw new NotFoundException(
        'Staged file not found (already committed or expired). Please re-run extraction.',
      );
    }

    // Defaults captured at extraction time; the request body overrides them.
    let sidecar: Record<string, any> = {};
    try {
      sidecar = JSON.parse(await fs.readFile(`${stagingPath}.json`, 'utf8'));
    } catch {
      sidecar = {};
    }
    const base: Record<string, any> = sidecar.parsed ?? {};
    const pick = <T>(edited: T | undefined, fallback: T | null | undefined): T | null =>
      edited !== undefined ? edited : fallback ?? null;
    const dec = (v: number | null | undefined) =>
      v === null || v === undefined ? null : new Prisma.Decimal(v);

    const confidenceScore = pick(dto.confidenceScore, base.confidenceScore) ?? 100;
    const documentType = (dto.documentType ??
      base.documentType ??
      DocumentType.INVOICE) as DocumentType;
    const invoiceDateStr = pick(dto.invoiceDate, base.invoiceDate);
    const lineItems: any[] = dto.lineItems ?? base.lineItems ?? [];

    // Move the staged file into processed storage before persisting.
    const processedPath = await this.files.moveTo(stagingPath, UPLOAD_SUBFOLDERS.PROCESSED);

    const invoice = await this.prisma.invoice.create({
      data: {
        supplierName: pick(dto.supplierName, base.supplierName),
        invoiceNumber: pick(dto.invoiceNumber, base.invoiceNumber),
        invoiceDate: invoiceDateStr ? new Date(invoiceDateStr) : null,
        poNumber: pick(dto.poNumber, base.poNumber),
        currency: pick(dto.currency, base.currency) ?? 'USD',
        subtotal: dec(pick(dto.subtotal, base.subtotal)),
        taxAmount: dec(pick(dto.taxAmount, base.taxAmount)),
        totalAmount: dec(pick(dto.totalAmount, base.totalAmount)),
        confidenceScore,
        requiresReview: false, // a human already verified these values
        reviewReason: null,
        status: InvoiceStatus.COMPLETED,
        documentType,
        language: pick(dto.language, base.language),
        cfdiDetected: dto.cfdiDetected ?? base.cfdiDetected ?? false,
        filePath: processedPath,
        originalFilename: sidecar.originalFilename ?? path.basename(processedPath),
        mimeType: sidecar.mimeType ?? null,
        fileSize: sidecar.fileSize ?? null,
        rawOcrText: sidecar.rawOcrText ?? null,
        lines: {
          create: lineItems.map((li) => ({
            description: li.description ?? null,
            quantity: dec(li.quantity),
            unitPrice: dec(li.unitPrice),
            lineTotal: dec(li.lineTotal),
          })),
        },
      },
    });

    await this.audit.log({
      invoiceId: invoice.id,
      action: AuditAction.UPLOAD,
      newValue: { source: 'verified-commit', originalFilename: invoice.originalFilename },
      message: 'Invoice committed after human verification',
    });
    await this.audit.log({
      invoiceId: invoice.id,
      action: AuditAction.INVOICE_UPDATED,
      newValue: { status: InvoiceStatus.COMPLETED, confidence_score: confidenceScore },
      message: 'Human-verified fields saved',
    });

    await this.files.deleteIfExists(`${stagingPath}.json`);
    this.logger.log(`Committed verified invoice ${invoice.id} (${invoice.originalFilename})`);
    return this.findById(invoice.id);
  }

  /**
   * PRD UI-A-09: persist human-corrected header fields AND line items onto the
   * OCR record during review, BEFORE the invoice proceeds to matching. The
   * 3-way match workbench reads line items from this record, so corrected lines
   * must land here to flow downstream. When `lineItems` is supplied it fully
   * replaces the existing lines (delete + recreate) inside one transaction.
   */
  async updateFields(id: string, dto: UpdateOcrInvoiceDto) {
    const existing = await this.prisma.invoice.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException(`OCR invoice ${id} not found`);

    const dec = (v: number | null | undefined) =>
      v === null || v === undefined ? null : new Prisma.Decimal(v);

    const data: Prisma.InvoiceUpdateInput = {};
    if (dto.supplierName !== undefined) data.supplierName = dto.supplierName;
    if (dto.invoiceNumber !== undefined) data.invoiceNumber = dto.invoiceNumber;
    if (dto.poNumber !== undefined) data.poNumber = dto.poNumber;
    if (dto.currency !== undefined) data.currency = dto.currency ?? undefined;
    if (dto.invoiceDate !== undefined) {
      data.invoiceDate = dto.invoiceDate ? new Date(dto.invoiceDate) : null;
    }

    if (dto.lineItems) {
      data.lines = {
        deleteMany: {},
        create: dto.lineItems.map((li) => {
          const qty = li.quantity ?? null;
          const unit = li.unitPrice ?? null;
          const lineTotal =
            li.lineTotal ??
            (qty !== null && unit !== null ? qty * unit : null);
          return {
            description: li.description ?? null,
            quantity: dec(qty),
            unitPrice: dec(unit),
            lineTotal: dec(lineTotal),
          };
        }),
      };
    }

    await this.prisma.invoice.update({ where: { id }, data });

    await this.audit.log({
      invoiceId: id,
      action: AuditAction.INVOICE_UPDATED,
      newValue: {
        ...(dto.supplierName !== undefined ? { supplierName: dto.supplierName } : {}),
        ...(dto.invoiceNumber !== undefined ? { invoiceNumber: dto.invoiceNumber } : {}),
        ...(dto.poNumber !== undefined ? { poNumber: dto.poNumber } : {}),
        ...(dto.lineItems ? { lineItemCount: dto.lineItems.length } : {}),
      },
      message: 'Human-corrected fields saved during review',
    });

    return this.findById(id);
  }

  private validateFile(file: Express.Multer.File): void {
    if (file.size > this.maxFileSizeBytes) {
      throw new PayloadTooLargeException(
        `File exceeds maximum size of ${this.maxFileSizeBytes / (1024 * 1024)}MB`,
      );
    }

    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.includes(ext as (typeof ALLOWED_EXTENSIONS)[number])) {
      throw new UnsupportedMediaTypeException(
        `Unsupported file extension "${ext}". Allowed: ${ALLOWED_EXTENSIONS.join(', ')}`,
      );
    }

    if (!ALLOWED_MIME_TYPES.includes(file.mimetype as (typeof ALLOWED_MIME_TYPES)[number])) {
      throw new UnsupportedMediaTypeException(
        `Unsupported MIME type "${file.mimetype}". Allowed: ${ALLOWED_MIME_TYPES.join(', ')}`,
      );
    }
  }

  private async rejectUploadedFile(file: Express.Multer.File, reason: string): Promise<void> {
    try {
      const ext = path.extname(file.originalname).toLowerCase() || '.bin';
      const rejectedName = `${Date.now()}-${uuidv4()}${ext}`;
      const rejectedDir = this.files.getSubfolderPath(UPLOAD_SUBFOLDERS.REJECTED);
      await fs.mkdir(rejectedDir, { recursive: true });
      const rejectedPath = path.join(rejectedDir, rejectedName);
      await fs.writeFile(rejectedPath, file.buffer);

      await this.audit.log({
        action: AuditAction.FILE_REJECTED,
        newValue: {
          originalFilename: file.originalname,
          size: file.size,
          mimeType: file.mimetype,
          storedAt: rejectedPath,
        },
        message: `File rejected: ${reason}`,
      });
    } catch (err) {
      this.logger.error(`Failed to persist rejected file: ${(err as Error).message}`);
    }
  }

  /**
   * Idempotency helper for the OCI auto-ingest poller: has a document with this
   * stored filename already been pulled into the pipeline? Ingestion names OCI
   * objects `raw/<contentHash12>-<originalName>`, so the basename is stable per
   * content and safe to dedup on.
   */
  async existsByOriginalFilename(originalFilename: string): Promise<boolean> {
    const count = await this.prisma.invoice.count({
      where: { originalFilename },
    });
    return count > 0;
  }

  // ---------------- Retrieval ----------------

  async findById(id: string) {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id },
      include: { lines: true, auditLogs: { orderBy: { timestamp: 'desc' } } },
    });
    if (!invoice) throw new NotFoundException(`Invoice ${id} not found`);
    return this.toJson(invoice);
  }

  async findAll(query: InvoiceQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 25;
    const where: Prisma.InvoiceWhereInput = {};

    if (query.status) where.status = query.status;
    if (query.documentType) where.documentType = query.documentType;
    if (query.supplier) {
      where.supplierName = { contains: query.supplier, mode: 'insensitive' };
    }
    if (query.dateFrom || query.dateTo) {
      where.createdAt = {
        ...(query.dateFrom ? { gte: new Date(query.dateFrom) } : {}),
        ...(query.dateTo ? { lte: new Date(query.dateTo + 'T23:59:59.999Z') } : {}),
      };
    }
    if (query.confidenceMin !== undefined || query.confidenceMax !== undefined) {
      where.confidenceScore = {
        ...(query.confidenceMin !== undefined ? { gte: query.confidenceMin } : {}),
        ...(query.confidenceMax !== undefined ? { lte: query.confidenceMax } : {}),
      };
    }

    const [items, total] = await Promise.all([
      this.prisma.invoice.findMany({
        where,
        include: { lines: true },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.invoice.count({ where }),
    ]);

    return {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      items: items.map((i) => this.toJson(i)),
    };
  }

  /**
   * Dashboard stats widget data (Feature 13).
   */
  async getStats() {
    const [total, byStatus, pendingReview, completed, failed, duplicates] = await Promise.all([
      this.prisma.invoice.count(),
      this.prisma.invoice.groupBy({ by: ['status'], _count: { id: true } }),
      this.prisma.invoice.count({ where: { requiresReview: true } }),
      this.prisma.invoice.count({ where: { status: InvoiceStatus.COMPLETED } }),
      this.prisma.invoice.count({ where: { status: InvoiceStatus.FAILED } }),
      this.prisma.invoice.count({ where: { status: InvoiceStatus.DUPLICATE_INVOICE } }),
    ]);

    const statusMap: Record<string, number> = {};
    for (const row of byStatus) statusMap[row.status] = row._count.id;

    return {
      total,
      pendingReview,
      completed,
      failed,
      duplicates,
      byStatus: statusMap,
    };
  }

  async findReviewQueue(query: InvoiceQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 25;

    const where: Prisma.InvoiceWhereInput = {
      OR: [
        { requiresReview: true },
        { status: InvoiceStatus.PENDING_REVIEW },
        { status: InvoiceStatus.DUPLICATE_INVOICE },
      ],
    };

    const [items, total] = await Promise.all([
      this.prisma.invoice.findMany({
        where,
        include: { lines: true },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.invoice.count({ where }),
    ]);

    return {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      items: items.map((i) => this.toJson(i)),
    };
  }

  // ---------------- File download ----------------

  /**
   * Opens a read stream for the original uploaded file so the controller can
   * stream it to the client with a Content-Disposition: attachment header.
   */
  async getFile(id: string): Promise<{
    stream: ReadStream;
    filename: string;
    mimeType: string;
    size: number;
  }> {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id },
      select: { id: true, filePath: true, originalFilename: true, mimeType: true },
    });
    if (!invoice) throw new NotFoundException(`Invoice ${id} not found`);

    const exists = await this.files.exists(invoice.filePath);
    if (!exists) {
      throw new NotFoundException(`File for invoice ${id} no longer exists on disk`);
    }

    const stat = await fs.stat(invoice.filePath);
    const filename = invoice.originalFilename ?? path.basename(invoice.filePath);
    const mimeType = invoice.mimeType ?? 'application/octet-stream';

    return {
      stream: createReadStream(invoice.filePath),
      filename,
      mimeType,
      size: stat.size,
    };
  }

  // ---------------- Retry ----------------

  async retryOcr(id: string) {
    const invoice = await this.prisma.invoice.findUnique({ where: { id } });
    if (!invoice) throw new NotFoundException(`Invoice ${id} not found`);

    const exists = await this.files.exists(invoice.filePath);
    if (!exists) {
      throw new BadRequestException(`Original file not found at ${invoice.filePath}`);
    }

    let newPath = invoice.filePath;
    if (!invoice.filePath.includes(`${path.sep}${UPLOAD_SUBFOLDERS.RAW}${path.sep}`)) {
      newPath = await this.files.moveTo(invoice.filePath, UPLOAD_SUBFOLDERS.RAW);
    }

    await this.prisma.invoice.update({
      where: { id },
      data: {
        status: InvoiceStatus.RECEIVED,
        ocrRetryCount: 0,
        errorMessage: null,
        filePath: newPath,
      },
    });

    await this.audit.log({
      invoiceId: id,
      action: AuditAction.OCR_RETRIED,
      message: 'Manual OCR retry requested',
    });

    const jobId = `ocr-${id}-retry-${Date.now()}`;
    const job = await this.ocrQueue.add(JOBS.PROCESS_OCR, { invoiceId: id }, { jobId });
    this.logger.log(`[ocr-queue] Enqueued retry job ${job.id} for invoice ${id}`);

    return { invoiceId: id, status: InvoiceStatus.RECEIVED, message: 'Retry queued' };
  }

  // ---------------- Helpers ----------------

  private toJson(invoice: any) {
    const dec = (v: any) => (v === null || v === undefined ? null : Number(v));
    return {
      id: invoice.id,
      supplier_name: invoice.supplierName,
      invoice_number: invoice.invoiceNumber,
      invoice_date: invoice.invoiceDate ? invoice.invoiceDate.toISOString().slice(0, 10) : null,
      po_number: invoice.poNumber,
      currency: invoice.currency,
      subtotal: dec(invoice.subtotal),
      tax_amount: dec(invoice.taxAmount),
      total_amount: dec(invoice.totalAmount),
      confidence_score: invoice.confidenceScore,
      requires_review: invoice.requiresReview,
      review_reason: invoice.reviewReason ?? null,
      status: invoice.status,
      document_type: invoice.documentType,
      language: invoice.language ?? null,
      cfdi_detected: invoice.cfdiDetected ?? false,
      file_path: invoice.filePath,
      original_filename: invoice.originalFilename,
      mime_type: invoice.mimeType,
      file_size: invoice.fileSize,
      ocr_retry_count: invoice.ocrRetryCount,
      error_message: invoice.errorMessage,
      created_at: invoice.createdAt,
      updated_at: invoice.updatedAt,
      line_items: (invoice.lines ?? []).map((l: any) => ({
        id: l.id,
        description: l.description,
        quantity: dec(l.quantity),
        unit_price: dec(l.unitPrice),
        line_total: dec(l.lineTotal),
      })),
      audit_logs: (invoice.auditLogs ?? []).map((a: any) => ({
        id: a.id,
        action: a.action,
        message: a.message,
        old_value: a.oldValue,
        new_value: a.newValue,
        timestamp: a.timestamp,
      })),
    };
  }
} 
