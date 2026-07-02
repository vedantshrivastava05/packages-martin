import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuditAction, InvoiceStatus, Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { UPLOAD_SUBFOLDERS } from '../common/constants';
import { FilesService } from '../files/files.service';
import { OcrService } from '../ocr/ocr.service';
import { OcrParserService } from '../ocr/parser/ocr-parser.service';
import { ParsedInvoice } from '../ocr/parser/parsed-invoice.interface';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Background work for an invoice once it has been uploaded:
 *   - run OCR
 *   - parse fields via OcrParserService (Feature 1 + 2 + 3 + 5 + 6 + 7)
 *   - duplicate detection (Feature 12)
 *   - move file to processed/review
 *   - persist all results + audit logs (Feature 10 + 11)
 */
@Injectable()
export class InvoiceProcessorService {
  private readonly logger = new Logger(InvoiceProcessorService.name);
  private readonly maxRetries: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FilesService,
    private readonly ocr: OcrService,
    private readonly parser: OcrParserService,
    private readonly audit: AuditService,
    private readonly config: ConfigService,
  ) {
    this.maxRetries = this.config.get<number>('ocr.maxRetries') ?? 3;
  }

  /**
   * Run the full OCR → parse → persist pipeline for a single invoice.
   */
  async processOcr(invoiceId: string): Promise<void> {
    const invoice = await this.prisma.invoice.findUnique({ where: { id: invoiceId } });
    if (!invoice) {
      this.logger.warn(`Invoice ${invoiceId} not found; skipping OCR`);
      return;
    }

    const fileExists = await this.files.exists(invoice.filePath);
    if (!fileExists) {
      await this.markFailed(invoiceId, `File missing: ${invoice.filePath}`);
      return;
    }

    await this.prisma.invoice.update({
      where: { id: invoiceId },
      data: { status: InvoiceStatus.OCR_PROCESSING },
    });
    await this.audit.log({
      invoiceId,
      action: AuditAction.OCR_STARTED,
      message: `OCR started (attempt ${invoice.ocrRetryCount + 1})`,
    });

    try {
      // 1. OCR (Tesseract / pdf-parse / pdf2pic path)
      const result = await this.ocr.recognize(invoice.filePath);

      // 2. Parse: field extraction + detectors + rule-based confidence scoring
      const parsed: ParsedInvoice = await this.parser.parse({
        rawText: result.text,
        ocrConfidence: result.confidence,
        tokens: result.tokens,
      });

      // 3. Duplicate detection — rule: same supplier + invoice number (Feature 12)
      const duplicateOf = await this.findDuplicate(
        parsed.supplierName,
        parsed.invoiceNumber,
        invoiceId,
      );

      let finalStatus: InvoiceStatus;
      let targetSubfolder: (typeof UPLOAD_SUBFOLDERS)[keyof typeof UPLOAD_SUBFOLDERS];

      if (duplicateOf) {
        finalStatus = InvoiceStatus.DUPLICATE_INVOICE;
        targetSubfolder = UPLOAD_SUBFOLDERS.REVIEW;
        await this.audit.log({
          invoiceId,
          action: AuditAction.DUPLICATE_DETECTED,
          newValue: { duplicateOfInvoiceId: duplicateOf },
          message: `Duplicate of invoice ${duplicateOf}`,
        });
      } else if (parsed.requiresReview) {
        finalStatus = InvoiceStatus.PENDING_REVIEW;
        targetSubfolder = UPLOAD_SUBFOLDERS.REVIEW;
        // Spec Feature 10: REVIEW_REQUIRED audit action
        await this.audit.log({
          invoiceId,
          action: AuditAction.REVIEW_REQUIRED,
          newValue: {
            confidence_score: parsed.confidenceScore,
            review_reason: parsed.reviewReason,
          },
          message: parsed.reviewReason ?? 'Below confidence threshold',
        });
      } else {
        // PRD section 5.2: OCR_PROCESSING -> PENDING_REVIEW. Every invoice must
        // be verified by an AP clerk before matching, so even high-confidence
        // extractions land in PENDING_REVIEW (the `requiresReview` flag still
        // distinguishes low-confidence docs for the amber "verify" banner).
        // COMPLETED is not a PRD lifecycle state for a freshly-OCR'd invoice.
        finalStatus = InvoiceStatus.PENDING_REVIEW;
        targetSubfolder = UPLOAD_SUBFOLDERS.REVIEW;
      }

      const newPath = await this.files.moveTo(invoice.filePath, targetSubfolder);

      await this.persistResults(invoiceId, parsed, result.text, newPath, finalStatus);

      await this.audit.log({
        invoiceId,
        action: AuditAction.OCR_COMPLETED,
        newValue: {
          confidence_score: parsed.confidenceScore,
          status: finalStatus,
          document_type: parsed.documentType,
          language: parsed.language,
          cfdi_detected: parsed.cfdiDetected,
        },
        message: `OCR completed: score=${parsed.confidenceScore} type=${parsed.documentType} lang=${parsed.language}`,
      });

      await this.audit.log({
        invoiceId,
        action:
          targetSubfolder === UPLOAD_SUBFOLDERS.REVIEW
            ? AuditAction.MOVED_TO_REVIEW
            : AuditAction.MOVED_TO_PROCESSED,
        newValue: { filePath: newPath },
        message: `File moved to ${targetSubfolder}`,
      });

      this.logger.log(
        `Invoice ${invoiceId}: status=${finalStatus} score=${parsed.confidenceScore} ` +
          `type=${parsed.documentType} lang=${parsed.language} cfdi=${parsed.cfdiDetected}`,
      );
    } catch (err) {
      const error = err as Error;
      this.logger.error(`OCR failed for invoice ${invoiceId}: ${error.message}`, error.stack);

      const next = await this.prisma.invoice.update({
        where: { id: invoiceId },
        data: {
          ocrRetryCount: { increment: 1 },
          errorMessage: error.message,
        },
      });

      await this.audit.log({
        invoiceId,
        action: AuditAction.OCR_FAILED,
        message: `OCR attempt ${next.ocrRetryCount} failed: ${error.message}`,
      });

      if (next.ocrRetryCount >= this.maxRetries) {
        await this.markFailed(
          invoiceId,
          `Exceeded max retries (${this.maxRetries}): ${error.message}`,
        );
      }

      // Re-throw so BullMQ retries the job.
      throw err;
    }
  }

  // ---------- Internals ----------

  private async persistResults(
    invoiceId: string,
    parsed: ParsedInvoice,
    rawText: string,
    newFilePath: string,
    finalStatus: InvoiceStatus,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.invoiceLine.deleteMany({ where: { invoiceId } });

      await tx.invoice.update({
        where: { id: invoiceId },
        data: {
          supplierName: parsed.supplierName,
          invoiceNumber: parsed.invoiceNumber,
          invoiceDate: parsed.invoiceDate ? new Date(parsed.invoiceDate) : null,
          poNumber: parsed.poNumber,
          currency: parsed.currency ?? 'USD',
          subtotal: parsed.subtotal !== null ? new Prisma.Decimal(parsed.subtotal) : null,
          taxAmount: parsed.taxAmount !== null ? new Prisma.Decimal(parsed.taxAmount) : null,
          totalAmount:
            parsed.totalAmount !== null ? new Prisma.Decimal(parsed.totalAmount) : null,
          confidenceScore: parsed.confidenceScore,
          requiresReview: parsed.requiresReview || finalStatus === InvoiceStatus.DUPLICATE_INVOICE,
          reviewReason: parsed.reviewReason,
          status: finalStatus,
          documentType: parsed.documentType,
          language: parsed.language,
          cfdiDetected: parsed.cfdiDetected,
          filePath: newFilePath,
          rawOcrText: rawText,
          errorMessage: null,
          lines: {
            create: parsed.lineItems.map((li) => ({
              description: li.description,
              quantity: li.quantity !== null ? new Prisma.Decimal(li.quantity) : null,
              unitPrice: li.unitPrice !== null ? new Prisma.Decimal(li.unitPrice) : null,
              lineTotal: li.lineTotal !== null ? new Prisma.Decimal(li.lineTotal) : null,
            })),
          },
        },
      });
    });
  }

  /**
   * Feature 12 duplicate rule: same supplierName + invoiceNumber (total dropped).
   */
  private async findDuplicate(
    supplierName: string | null,
    invoiceNumber: string | null,
    selfId: string,
  ): Promise<string | null> {
    if (!supplierName || !invoiceNumber) return null;

    const existing = await this.prisma.invoice.findFirst({
      where: {
        id: { not: selfId },
        supplierName,
        invoiceNumber,
        status: { notIn: [InvoiceStatus.REJECTED, InvoiceStatus.FAILED] },
      },
      select: { id: true },
    });

    return existing?.id ?? null;
  }

  private async markFailed(invoiceId: string, message: string): Promise<void> {
    await this.prisma.invoice.update({
      where: { id: invoiceId },
      data: { status: InvoiceStatus.FAILED, errorMessage: message },
    });
    await this.audit.log({
      invoiceId,
      action: AuditAction.STATUS_CHANGED,
      newValue: { status: InvoiceStatus.FAILED },
      message,
    });
  }
}
