import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { InjectModel } from '@nestjs/sequelize';
import { InvoiceStatus as OcrStatus } from '@prisma/client';
import { Op } from 'sequelize';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { InvoiceStatus } from '../common/enums/invoice-status.enum';
import { Invoice } from '../invoices/entities/invoice.entity';
import { InvoiceLineSyncService } from '../invoices/invoice-line-sync.service';
import { PrismaService } from '../ocr-app/prisma/prisma.service';

/**
 * Cross-pipeline link: the AI-OCR pipeline persists invoices in the Prisma
 * `ocr` schema. The approval workflow + dashboard run on the Sequelize
 * `public.invoices` table. This bridge promotes an OCR-extracted invoice into
 * the workflow lifecycle so it follows PRD §5.2:
 *
 *   (OCR) PENDING_REVIEW / COMPLETED  ->  (workflow) PENDING_REVIEW
 *   -> PENDING_MATCH -> MATCHED -> PENDING_APPROVAL -> APPROVED
 *
 * The workflow invoice is created with the SAME id as the OCR record, so a
 * single id works for both `/api/invoices/:id` (lifecycle) and
 * `/api/ocr/invoices/:id` (extracted fields + original document) — no extra
 * schema/column required.
 *
 * Toggle with OCR_WORKFLOW_BRIDGE_ENABLED. Idempotent: an OCR record is
 * promoted exactly once (dedup on shared id).
 */
@Injectable()
export class OcrWorkflowBridgeService {
  private readonly logger = new Logger(OcrWorkflowBridgeService.name);
  private readonly enabled: boolean;
  private running = false;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    @InjectModel(Invoice) private readonly invoiceModel: typeof Invoice,
    private readonly audit: AuditLogsService,
    private readonly lineSync: InvoiceLineSyncService,
  ) {
    // PRD section 5.2 requires every OCR-extracted invoice to enter the workflow
    // lifecycle (PENDING_REVIEW -> ... -> APPROVED). The bridge is the link that
    // makes OCR output visible to the dashboard/approvals, so it defaults ON;
    // set OCR_WORKFLOW_BRIDGE_ENABLED=false only to deliberately decouple them.
    this.enabled = ['1', 'true', 'yes', 'on'].includes(
      (this.config.get<string>('OCR_WORKFLOW_BRIDGE_ENABLED') ?? 'true').toLowerCase(),
    );
    this.logger.log(
      `OCR->workflow bridge ${this.enabled ? 'ENABLED' : 'disabled'}`,
    );
  }

  @Cron(process.env.OCR_WORKFLOW_BRIDGE_CRON || '30 */2 * * * *', {
    name: 'ocr-workflow-bridge',
  })
  async sync(): Promise<void> {
    if (!this.enabled || this.running) return;
    this.running = true;
    try {
      // OCR records that have finished extraction and are ready for the AP
      // clerk to verify (PRD PENDING_REVIEW). DUPLICATE/FAILED are excluded.
      const candidates = await this.prisma.invoice.findMany({
        where: {
          status: { in: [OcrStatus.PENDING_REVIEW, OcrStatus.COMPLETED] },
        },
        orderBy: { createdAt: 'desc' },
        take: 200,
        select: {
          id: true,
          invoiceNumber: true,
          supplierName: true,
          poNumber: true,
          totalAmount: true,
          currency: true,
          cfdiDetected: true,
        },
      });
      if (candidates.length === 0) return;

      // Find which candidates are already represented in the workflow table.
      // The bridge keys on the shared OCR id, but invoice_number carries a
      // UNIQUE constraint, so we must ALSO skip candidates whose number already
      // exists (e.g. a seeded or genuinely duplicate invoice) — otherwise
      // create() throws a unique violation on every tick. Include soft-deleted
      // rows (paranoid:false) since the unique index still blocks those numbers.
      const ids = candidates.map((c) => c.id);
      const numbers = candidates.map(
        (c) => c.invoiceNumber || `OCR-${c.id.slice(0, 8)}`,
      );
      const existing = await this.invoiceModel.findAll({
        where: { [Op.or]: [{ id: ids }, { invoiceNumber: numbers }] },
        attributes: ['id', 'invoiceNumber'],
        paranoid: false,
      });
      const existingIds = new Set(existing.map((e) => e.id));
      const existingNumbers = new Set(existing.map((e) => e.invoiceNumber));

      let promoted = 0;
      for (const ocr of candidates) {
        const wantNumber = ocr.invoiceNumber || `OCR-${ocr.id.slice(0, 8)}`;
        if (existingIds.has(ocr.id) || existingNumbers.has(wantNumber)) {
          continue;
        }
        try {
          await this.promoteOne(ocr);
          promoted++;
        } catch (err) {
          this.logger.error(
            `Bridge failed for OCR invoice ${ocr.id}: ${(err as Error).message}`,
          );
        }
      }

      if (promoted > 0) {
        this.logger.log(
          `OCR->workflow bridge: promoted ${promoted} invoice(s) into PENDING_REVIEW`,
        );
      }
    } catch (err) {
      this.logger.warn(`OCR->workflow bridge error: ${(err as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  private async promoteOne(ocr: {
    id: string;
    invoiceNumber: string | null;
    supplierName: string | null;
    poNumber: string | null;
    totalAmount: unknown;
    currency: string | null;
    cfdiDetected: boolean;
  }): Promise<void> {
    const totalAmount = this.toNumber(ocr.totalAmount);
    // 2-way matching needs a quantity + unit cost on the invoice. The OCR parser
    // already extracts line items (qty, unit price, line total) into the `ocr`
    // schema; aggregate them into the single header qty/unit-cost the match
    // compares against the PO line.
    const { quantity, unitPrice } = await this.deriveMatchFields(
      ocr.id,
      totalAmount,
    );
    const created = await this.invoiceModel.create({
      id: ocr.id,
      invoiceNumber: ocr.invoiceNumber || `OCR-${ocr.id.slice(0, 8)}`,
      supplierName: ocr.supplierName || 'UNKNOWN (verify)',
      poNumber: ocr.poNumber || null,
      totalAmount,
      quantity,
      unitPrice,
      currency: ocr.currency || 'USD',
      // CFDI validity is resolved just below for CFDI-flagged docs (OCR-05);
      // null means "not yet validated", which the state machine's CFDI guard
      // treats as non-blocking (only an explicit `false` blocks matching).
      cfdiValid: null,
      ingestionChannel: 'ocr',
      status: InvoiceStatus.PENDING_REVIEW,
    } as Invoice);

    await this.lineSync.syncFromOcr(created.id);

    // OCR-05: CFDI-flagged documents are routed to the integrations CFDI
    // validation service BEFORE matching. The OCR detector set cfdiDetected;
    // here we trigger SAT validation so cfdi_valid is populated before the
    // invoice can transition PENDING_MATCH -> MATCHED.
    if (ocr.cfdiDetected) {
      await this.routeCfdiValidation(created);
    }

    await this.audit.record({
      actionType: 'INVOICE_CREATED',
      invoiceId: created.id,
      // performedBy is a UUID column; the bridge is a system actor, so leave
      // it null and capture the source in the payload + notes.
      performedBy: null,
      newValue: {
        status: created.status,
        invoiceNumber: created.invoiceNumber,
        source: 'ocr-bridge',
        ocrInvoiceId: ocr.id,
      },
      notes: 'Promoted from AI-OCR pipeline (system:ocr-bridge)',
    });

    this.logger.log(
      `Promoted OCR invoice ${ocr.id} -> workflow PENDING_REVIEW (${created.invoiceNumber}; ` +
        `qty=${created.quantity ?? 'n/a'}, unitCost=${created.unitPrice ?? 'n/a'})`,
    );
  }

  /**
   * Derive the header quantity + unit cost the 2-way match needs from the OCR
   * line items (the parser persists ParsedLineItem rows into `ocr.invoice_lines`).
   *
   *   quantity  = sum of all line quantities
   *   unitCost  = a single line's unit price when there is exactly one line,
   *               otherwise the value-weighted average
   *               (sum(lineTotal) / sum(quantity), falling back to
   *               totalAmount / quantity).
   *
   * Returns null/null when no usable line quantities exist; the invoice then
   * fails the quantity check at match time (correct — nothing to match against).
   */
  private async deriveMatchFields(
    ocrId: string,
    totalAmount: number,
  ): Promise<{ quantity: number | null; unitPrice: number | null }> {
    const lines = await this.prisma.invoiceLine.findMany({
      where: { invoiceId: ocrId },
      select: { quantity: true, unitPrice: true, lineTotal: true },
    });
    if (lines.length === 0) {
      return { quantity: null, unitPrice: null };
    }

    let totalQty = 0;
    let totalValue = 0;
    for (const l of lines) {
      const q = this.toNumber(l.quantity);
      const up = this.toNumber(l.unitPrice);
      const lt =
        l.lineTotal !== null && l.lineTotal !== undefined
          ? this.toNumber(l.lineTotal)
          : q * up;
      if (q > 0) totalQty += q;
      if (lt > 0) totalValue += lt;
    }
    if (totalQty <= 0) {
      return { quantity: null, unitPrice: null };
    }

    let unitPrice: number | null;
    const onlyLineUnit = this.toNumber(lines[0].unitPrice);
    if (lines.length === 1 && onlyLineUnit > 0) {
      unitPrice = onlyLineUnit;
    } else if (totalValue > 0) {
      unitPrice = totalValue / totalQty;
    } else if (totalAmount > 0) {
      unitPrice = totalAmount / totalQty;
    } else {
      unitPrice = null;
    }

    return {
      quantity: Math.round(totalQty * 1000) / 1000,
      unitPrice: unitPrice !== null ? Math.round(unitPrice * 10000) / 10000 : null,
    };
  }

  /**
   * OCR-05: route a CFDI-flagged invoice to the integrations CFDI validation
   * service (`POST /api/integrations/cfdi/validate`). That service parses the
   * CFDI XML, calls SAT, writes its own audit log, and persists the verdict
   * back onto `invoices.cfdi_valid`. We also mirror the verdict onto the row we
   * just created so the result is durable even if cross-service write-back is
   * disabled. Failures never block promotion — cfdi_valid simply stays null
   * (non-blocking) and the doc can be re-validated from the match workbench.
   */
  private async routeCfdiValidation(invoice: Invoice): Promise<void> {
    const baseUrl = (
      this.config.get<string>('INTEGRATIONS_BASE_URL') ?? 'http://localhost:3003'
    ).replace(/\/+$/, '');
    // Mirror the path convention used by the match workbench's manual button.
    const blobPath = `raw/cfdi/${invoice.invoiceNumber || invoice.id}.xml`;
    try {
      const res = await fetch(`${baseUrl}/api/integrations/cfdi/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invoiceId: invoice.id, blobPath }),
      });
      if (!res.ok) {
        this.logger.warn(
          `CFDI auto-route for ${invoice.id} returned HTTP ${res.status}; leaving cfdi_valid=null`,
        );
        return;
      }
      const result = (await res.json()) as { cfdiValid?: boolean };
      if (typeof result.cfdiValid === 'boolean') {
        invoice.cfdiValid = result.cfdiValid;
        await invoice.save();
        this.logger.log(
          `CFDI auto-routed for ${invoice.id}: cfdi_valid=${result.cfdiValid}`,
        );
      }
    } catch (err) {
      this.logger.warn(
        `CFDI auto-route failed for ${invoice.id}: ${(err as Error).message}. ` +
          `cfdi_valid stays null (non-blocking); validate manually from the workbench.`,
      );
    }
  }

  private toNumber(value: unknown): number {
    if (value === null || value === undefined) return 0;
    const n = Number(value as never);
    return Number.isFinite(n) ? n : 0;
  }
}
