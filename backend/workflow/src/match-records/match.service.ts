import {
  Injectable,
  Logger,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { Transaction } from 'sequelize';
import { Invoice } from '../invoices/entities/invoice.entity';
import { InvoiceLineItem } from '../invoices/entities/invoice-line-item.entity';
import {
  InvoicePoLineReservation,
  ReservationStatus,
} from '../invoices/entities/invoice-po-line-reservation.entity';
import {
  PurchaseOrder,
  PurchaseOrderStatus,
} from '../purchase-orders/entities/purchase-order.entity';
import {
  PurchaseOrderLine,
  PurchaseOrderLineStatus,
} from '../purchase-orders/entities/purchase-order-line.entity';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import {
  MatchRecord,
  MatchStatus,
  MatchType,
} from './entities/match-record.entity';
import {
  DiscrepancySeverity,
  DiscrepancyType,
  MatchDiscrepancy,
} from './entities/match-discrepancy.entity';
import {
  buildComparisonRows,
  ComparisonRow,
  evaluateLineItems,
  LineMatchPair,
  MatchableInvoiceLine,
  MatchablePoLine,
  poLineRemainingAmount,
  poLineRemainingQuantity,
  QUANTITY_EPSILON,
  toMatchableInvoiceLine,
  toMatchablePoLine,
  UNIT_COST_EPSILON,
} from './line-matcher';

export const DEFAULT_MATCH_TOLERANCE_PCT = 0.02;

export interface MatchDiscrepancyResult {
  fieldName: string;
  invoiceValue: string | null;
  poValue: string | null;
  differenceAmount: number | null;
  differencePct: number | null;
  severity: DiscrepancySeverity;
  discrepancyType: DiscrepancyType;
  blocking: boolean;
  message: string;
}

export interface MatchResult {
  matchStatus: MatchStatus;
  discrepancies: MatchDiscrepancyResult[];
  blockingDiscrepancies: MatchDiscrepancyResult[];
  pairs: LineMatchPair[];
}

export interface MatchPreviewHeaderField {
  invoiceValue: string | null;
  poValue: string | null;
  matches: boolean;
}

export interface MatchPreviewPurchaseOrderLine {
  lineNum: number;
  itemCode: string | null;
  description: string | null;
  orderedQty: number;
  remainingQty: number;
  unitPrice: number;
  remainingAmount: number;
  unitOfMeasure: string;
  lineTotal: number;
}

export interface MatchPreviewPurchaseOrder {
  poNumber: string;
  supplierName: string;
  supplierCode: string;
  vendorCode: string | null;
  plantId: string | null;
  currency: string;
  totalAmount: number;
  status: string;
  issuedDate: string | null;
  expectedDeliveryDate: string | null;
  lineItems: MatchPreviewPurchaseOrderLine[];
}

export interface MatchPreviewResult {
  matchStatus: MatchStatus;
  discrepancies: MatchDiscrepancyResult[];
  blockingDiscrepancies: MatchDiscrepancyResult[];
  headerFields: {
    supplierName: MatchPreviewHeaderField;
    currency: MatchPreviewHeaderField;
    totalAmount: MatchPreviewHeaderField;
    poNumber: MatchPreviewHeaderField;
  };
  rows: ComparisonRow[];
  purchaseOrder: MatchPreviewPurchaseOrder | null;
}

export interface MatchablePo {
  poNumber?: string;
  currency?: string | null;
  supplierName?: string | null;
  totalAmount?: number | null;
  orderTotal?: number | null;
}

@Injectable()
export class MatchService {
  private readonly logger = new Logger(MatchService.name);
  private readonly tolerancePct: number;

  constructor(
    @InjectModel(MatchRecord) private readonly matchModel: typeof MatchRecord,
    @InjectModel(MatchDiscrepancy)
    private readonly discrepancyModel: typeof MatchDiscrepancy,
    @InjectModel(PurchaseOrder) private readonly poModel: typeof PurchaseOrder,
    @InjectModel(PurchaseOrderLine)
    private readonly poLineModel: typeof PurchaseOrderLine,
    @InjectModel(InvoiceLineItem)
    private readonly invoiceLineModel: typeof InvoiceLineItem,
    @InjectModel(InvoicePoLineReservation)
    private readonly reservationModel: typeof InvoicePoLineReservation,
    private readonly audit: AuditLogsService,
  ) {
    const raw = Number(process.env.MATCH_TOLERANCE_PCT);
    this.tolerancePct =
      Number.isFinite(raw) && raw >= 0 ? raw : DEFAULT_MATCH_TOLERANCE_PCT;
  }

  async verifyAndRecord(
    invoice: Invoice,
    performedBy: string | null,
  ): Promise<MatchResult> {
    const poNumber = invoice.poNumber?.trim() || null;
    let localPo: PurchaseOrder | null = null;
    let poLines: MatchablePoLine[] = [];

    if (poNumber) {
      localPo = await this.poModel.findOne({ where: { poNumber } });
      if (localPo) {
        const rows = await this.poLineModel.findAll({
          where: { purchaseOrderId: localPo.id },
          order: [['lineNumber', 'ASC']],
        });
        poLines = rows.map((r) => toMatchablePoLine(r));
      }
    }

    const invRows = await this.invoiceLineModel.findAll({
      where: { invoiceId: invoice.id },
      order: [['lineNumber', 'ASC']],
    });
    const invoiceLines = invRows.map((r) => toMatchableInvoiceLine(r));

    const result = this.evaluate(invoice, localPo, invoiceLines, poLines);
    await this.persist(invoice, localPo, localPo?.id ?? null, result, performedBy);

    await this.audit.record({
      actionType: 'INVOICE_MATCH_VERIFIED',
      invoiceId: invoice.id,
      performedBy,
      newValue: {
        matchStatus: result.matchStatus,
        matchType: MatchType.TWO_WAY,
        discrepancyCount: result.discrepancies.length,
        blocking: result.blockingDiscrepancies.map((d) => d.fieldName),
        lineCount: invoiceLines.length,
      },
      notes:
        result.matchStatus === MatchStatus.MATCHED
          ? '2-way line-level match passed'
          : `2-way match failed: ${result.blockingDiscrepancies
              .map((d) => d.message)
              .join(' ')}`,
    });

    this.logger.log(
      `Invoice ${invoice.id} 2-way match: ${result.matchStatus} ` +
        `(${result.blockingDiscrepancies.length} blocking / ${result.discrepancies.length} total)`,
    );

    return result;
  }

  /**
   * Dry-run 2-way match for the workbench UI. Syncs OCR lines before calling
   * (caller responsibility) but does not persist match records or audit.
   */
  async preview(invoice: Invoice): Promise<MatchPreviewResult> {
    const poNumber = invoice.poNumber?.trim() || null;
    let localPo: PurchaseOrder | null = null;
    let poLines: MatchablePoLine[] = [];
    let rawPoLines: PurchaseOrderLine[] = [];

    if (poNumber) {
      localPo = await this.poModel.findOne({ where: { poNumber } });
      if (localPo) {
        rawPoLines = await this.poLineModel.findAll({
          where: { purchaseOrderId: localPo.id },
          order: [['lineNumber', 'ASC']],
        });
        poLines = rawPoLines.map((r) => toMatchablePoLine(r));
      }
    }

    const invRows = await this.invoiceLineModel.findAll({
      where: { invoiceId: invoice.id },
      order: [['lineNumber', 'ASC']],
    });
    const invoiceLines = invRows.map((r) => toMatchableInvoiceLine(r));

    const result = this.evaluate(invoice, localPo, invoiceLines, poLines);
    const lineEval = evaluateLineItems(invoiceLines, poLines);
    const rows = buildComparisonRows(
      invoiceLines,
      poLines,
      result.pairs.length > 0 ? result.pairs : lineEval.pairs,
      lineEval.discrepancies,
    );

    return {
      matchStatus: result.matchStatus,
      discrepancies: result.discrepancies,
      blockingDiscrepancies: result.blockingDiscrepancies,
      headerFields: this.buildHeaderFields(invoice, localPo, result.discrepancies),
      rows,
      purchaseOrder: localPo
        ? this.toPreviewPurchaseOrder(localPo, rawPoLines)
        : null,
    };
  }

  private buildHeaderFields(
    invoice: Invoice,
    po: PurchaseOrder | null,
    discrepancies: MatchDiscrepancyResult[],
  ): MatchPreviewResult['headerFields'] {
    const fieldMismatch = (name: string) =>
      discrepancies.some((d) => d.fieldName === name && d.blocking);

    const invSupplier = invoice.supplierName ?? null;
    const poSupplier = po?.supplierName ?? null;
    const invCurrency = (invoice.currency ?? '').trim().toUpperCase() || null;
    const poCurrency = po ? (po.currency ?? '').trim().toUpperCase() || null : null;
    const invTotal = Number(invoice.totalAmount ?? 0);
    const poTotal = po ? Number(po.totalAmount ?? po.orderTotal ?? 0) : null;
    const invPo = invoice.poNumber?.trim() || null;
    const poPo = po?.poNumber ?? null;

    return {
      supplierName: {
        invoiceValue: invSupplier,
        poValue: poSupplier,
        matches:
          !fieldMismatch('supplierName') &&
          (!invSupplier ||
            !poSupplier ||
            invSupplier.trim().toLowerCase() === poSupplier.trim().toLowerCase()),
      },
      currency: {
        invoiceValue: invCurrency,
        poValue: poCurrency,
        matches:
          !fieldMismatch('currency') &&
          (!invCurrency || !poCurrency || invCurrency === poCurrency),
      },
      totalAmount: {
        invoiceValue: invTotal.toFixed(2),
        poValue: poTotal !== null ? poTotal.toFixed(2) : null,
        matches:
          !fieldMismatch('totalAmount') &&
          (poTotal === null || Math.abs(invTotal - poTotal) <= UNIT_COST_EPSILON),
      },
      poNumber: {
        invoiceValue: invPo,
        poValue: poPo,
        matches:
          !fieldMismatch('poNumber') &&
          (!!invPo && !!poPo && invPo === poPo),
      },
    };
  }

  private toPreviewPurchaseOrder(
    po: PurchaseOrder,
    rawLines: PurchaseOrderLine[],
  ): MatchPreviewPurchaseOrder {
    const lineItems = rawLines.map((line) => {
      const matchable = toMatchablePoLine(line);
      const orderedQty = Number(line.orderQuantity ?? 0);
      const unitPrice = Number(line.unitPrice ?? 0);
      const lineTotal = Number(line.lineTotal ?? orderedQty * unitPrice);
      return {
        lineNum: line.lineNumber,
        itemCode: line.itemCode,
        description: line.description,
        orderedQty,
        remainingQty: poLineRemainingQuantity(matchable),
        unitPrice,
        remainingAmount: poLineRemainingAmount(matchable),
        unitOfMeasure: line.unitOfMeasure ?? '',
        lineTotal,
      };
    });

    return {
      poNumber: po.poNumber,
      supplierName: po.supplierName ?? '',
      supplierCode: po.supplierCode ?? '',
      vendorCode: po.supplierCode,
      plantId: po.plantId,
      currency: po.currency,
      totalAmount: Number(po.totalAmount ?? po.orderTotal ?? 0),
      status: po.status,
      issuedDate: po.issuedDate,
      expectedDeliveryDate: po.expectedDeliveryDate,
      lineItems,
    };
  }

  evaluate(
    invoice: Invoice,
    po: PurchaseOrder | MatchablePo | null,
    invoiceLines: MatchableInvoiceLine[],
    poLines: MatchablePoLine[],
  ): MatchResult {
    const discrepancies: MatchDiscrepancyResult[] = [];
    const poNumber = invoice.poNumber?.trim() || null;

    if (!poNumber) {
      discrepancies.push({
        fieldName: 'poNumber',
        invoiceValue: null,
        poValue: null,
        differenceAmount: null,
        differencePct: null,
        severity: DiscrepancySeverity.CRITICAL,
        discrepancyType: DiscrepancyType.OTHER,
        blocking: true,
        message: 'Invoice has no PO number - cannot perform a 2-way match.',
      });
    } else if (!po) {
      discrepancies.push({
        fieldName: 'poNumber',
        invoiceValue: poNumber,
        poValue: null,
        differenceAmount: null,
        differencePct: null,
        severity: DiscrepancySeverity.CRITICAL,
        discrepancyType: DiscrepancyType.OTHER,
        blocking: true,
        message: `Purchase order ${poNumber} not found in the purchase_orders table (seed).`,
      });
    }

    if (po) {
      const invCurrency = (invoice.currency || '').trim().toUpperCase();
      const poCurrency = (po.currency || '').trim().toUpperCase();
      if (invCurrency && poCurrency && invCurrency !== poCurrency) {
        discrepancies.push({
          fieldName: 'currency',
          invoiceValue: invCurrency,
          poValue: poCurrency,
          differenceAmount: null,
          differencePct: null,
          severity: DiscrepancySeverity.HIGH,
          discrepancyType: DiscrepancyType.OTHER,
          blocking: true,
          message: `Currency mismatch: invoice ${invCurrency} vs PO ${poCurrency}.`,
        });
      }

      const invSupplier = (invoice.supplierName || '').trim().toLowerCase();
      const poSupplier = (po.supplierName || '').trim().toLowerCase();
      if (invSupplier && poSupplier && invSupplier !== poSupplier) {
        discrepancies.push({
          fieldName: 'supplierName',
          invoiceValue: invoice.supplierName,
          poValue: po.supplierName ?? null,
          differenceAmount: null,
          differencePct: null,
          severity: DiscrepancySeverity.HIGH,
          discrepancyType: DiscrepancyType.OTHER,
          blocking: true,
          message: `Supplier mismatch: invoice '${invoice.supplierName}' vs PO '${po.supplierName}'.`,
        });
      }

      const invTotal = Number(invoice.totalAmount ?? 0);
      const poTotal = Number(po.totalAmount ?? po.orderTotal ?? 0);
      if (Math.abs(invTotal - poTotal) > UNIT_COST_EPSILON) {
        discrepancies.push({
          fieldName: 'totalAmount',
          invoiceValue: invTotal.toFixed(2),
          poValue: poTotal.toFixed(2),
          differenceAmount: invTotal - poTotal,
          differencePct:
            poTotal !== 0 ? Math.abs((invTotal - poTotal) / poTotal) : null,
          severity: DiscrepancySeverity.HIGH,
          discrepancyType: DiscrepancyType.AMOUNT_MISMATCH,
          blocking: true,
          message:
            `Invoice total ${invTotal.toFixed(2)} does not equal PO total ${poTotal.toFixed(2)}.`,
        });
      }

      const lineEval = evaluateLineItems(invoiceLines, poLines);
      for (const d of lineEval.discrepancies) {
        discrepancies.push({
          fieldName: d.fieldName,
          invoiceValue: d.invoiceValue,
          poValue: d.poValue,
          differenceAmount: null,
          differencePct: null,
          severity:
            d.discrepancyType === DiscrepancyType.OTHER
              ? DiscrepancySeverity.HIGH
              : DiscrepancySeverity.HIGH,
          discrepancyType:
            d.discrepancyType === 'QUANTITY_MISMATCH'
              ? DiscrepancyType.QUANTITY_MISMATCH
              : d.discrepancyType === 'PRICE_MISMATCH'
                ? DiscrepancyType.PRICE_MISMATCH
                : DiscrepancyType.OTHER,
          blocking: d.blocking,
          message: d.message,
        });
      }

      const blockingDiscrepancies = discrepancies.filter((d) => d.blocking);
      const matchStatus =
        blockingDiscrepancies.length > 0
          ? MatchStatus.EXCEPTION
          : MatchStatus.MATCHED;

      return {
        matchStatus,
        discrepancies,
        blockingDiscrepancies,
        pairs: lineEval.pairs,
      };
    }

    const blockingDiscrepancies = discrepancies.filter((d) => d.blocking);
    return {
      matchStatus: MatchStatus.EXCEPTION,
      discrepancies,
      blockingDiscrepancies,
      pairs: [],
    };
  }

  private async persist(
    invoice: Invoice,
    po: MatchablePo | null,
    poId: string | null,
    result: MatchResult,
    performedBy: string | null,
  ): Promise<MatchRecord> {
    const invAmount = Number(invoice.totalAmount ?? 0);
    const poAmount = po ? Number(po.totalAmount ?? po.orderTotal ?? 0) : null;
    const exceptionReason =
      result.matchStatus === MatchStatus.MATCHED
        ? null
        : result.blockingDiscrepancies
            .map((d) => d.message)
            .join(' | ')
            .slice(0, 1000);

    const payload = {
      invoiceId: invoice.id,
      poId,
      grnId: null,
      matchedByUser: performedBy ?? null,
      matchType: MatchType.TWO_WAY,
      matchStatus: result.matchStatus,
      amountMatch: !result.discrepancies.some(
        (d) =>
          d.discrepancyType === DiscrepancyType.AMOUNT_MISMATCH ||
          d.discrepancyType === DiscrepancyType.PRICE_MISMATCH,
      ),
      quantityMatch: !result.discrepancies.some(
        (d) => d.discrepancyType === DiscrepancyType.QUANTITY_MISMATCH,
      ),
      vendorMatch: !result.discrepancies.some(
        (d) => d.fieldName === 'supplierName',
      ),
      poNumberMatch: !!po,
      invoiceAmount: invAmount,
      poAmount,
      grnAmount: null,
      tolerancePct: this.tolerancePct * 100,
      discrepancyCount: result.discrepancies.length,
      matchedBy: 'workbench',
      matchedAt: new Date(),
      exceptionReason,
    };

    const existing = await this.matchModel.findOne({
      where: { invoiceId: invoice.id },
    });
    const record = existing
      ? await existing.update(payload)
      : await this.matchModel.create(payload as unknown as MatchRecord);

    await this.discrepancyModel.destroy({
      where: { matchRecordId: record.id },
    });
    if (result.discrepancies.length > 0) {
      await this.discrepancyModel.bulkCreate(
        result.discrepancies.map(
          (d) =>
            ({
              matchRecordId: record.id,
              fieldName: d.fieldName,
              invoiceValue: d.invoiceValue,
              poValue: d.poValue,
              grnValue: null,
              differenceAmount: d.differenceAmount,
              differencePct: d.differencePct,
              severity: d.severity,
              discrepancyType: d.discrepancyType,
              resolved: false,
            }) as unknown as MatchDiscrepancy,
        ),
      );
    }

    return record;
  }

  async applyLineMatch(
    invoice: Invoice,
    pairs: LineMatchPair[],
    tx: Transaction,
  ): Promise<number> {
    const poNumber = invoice.poNumber?.trim() || null;
    if (!poNumber || pairs.length === 0) {
      return 0;
    }

    const po = await this.poModel.findOne({
      where: { poNumber },
      transaction: tx,
      lock: tx.LOCK.UPDATE,
    });
    if (!po) {
      return 0;
    }

    let totalQtyDeducted = 0;
    let totalAmountReserved = 0;
    const now = new Date();

    for (const { invoiceLine, poLine } of pairs) {
      const qty = Number(invoiceLine.quantity ?? 0);
      const unitPrice = Number(invoiceLine.unitPrice ?? poLine.unitPrice ?? 0);
      const amount = qty * unitPrice;
      if (qty <= 0) {
        continue;
      }

      const row = await this.poLineModel.findByPk(poLine.id, {
        transaction: tx,
        lock: tx.LOCK.UPDATE,
      });
      if (!row) {
        throw new UnprocessableEntityException(
          `PO line ${poLine.id} not found during match apply.`,
        );
      }

      const remaining = Number(row.remainingQuantity ?? row.orderQuantity ?? 0);
      const newRemaining = remaining - qty;
      if (newRemaining < -QUANTITY_EPSILON) {
        throw new UnprocessableEntityException(
          `Line ${poLine.lineNumber}: invoice quantity ${qty} exceeds remaining ${remaining}.`,
        );
      }

      const remainingAmt = Number(row.remainingAmount ?? 0);
      const newRemainingAmt = Math.max(0, remainingAmt - amount);
      row.remainingQuantity = newRemaining < 0 ? 0 : newRemaining;
      row.remainingAmount = newRemainingAmt;
      await row.save({ transaction: tx });

      const existing = await this.reservationModel.findOne({
        where: {
          invoiceId: invoice.id,
          invoiceLineId: invoiceLine.id,
          purchaseOrderLineId: poLine.id,
        },
        transaction: tx,
      });

      const payload = {
        invoiceId: invoice.id,
        invoiceLineId: invoiceLine.id,
        purchaseOrderId: po.id,
        purchaseOrderLineId: poLine.id,
        reservedQuantity: qty,
        reservedAmount: amount,
        status: ReservationStatus.RESERVED,
        reservedAt: now,
        consumedAt: null,
        releasedAt: null,
      };

      if (existing) {
        await existing.update(payload, { transaction: tx });
      } else {
        await this.reservationModel.create(
          payload as unknown as InvoicePoLineReservation,
          { transaction: tx },
        );
      }

      totalQtyDeducted += qty;
      totalAmountReserved += amount;
    }

    po.reservedAmount = Number(po.reservedAmount ?? 0) + totalAmountReserved;
    await po.save({ transaction: tx });

    this.logger.log(
      `PO ${poNumber}: line match applied for invoice ${invoice.id} ` +
        `(qty ${totalQtyDeducted}, amount ${totalAmountReserved})`,
    );
    return totalQtyDeducted;
  }

  async revertLineMatch(invoice: Invoice, tx: Transaction): Promise<void> {
    const reservations = await this.reservationModel.findAll({
      where: {
        invoiceId: invoice.id,
        status: ReservationStatus.RESERVED,
      },
      transaction: tx,
    });
    if (reservations.length === 0) {
      return;
    }

    const poIds = new Set<string>();
    let totalAmountReleased = 0;

    for (const res of reservations) {
      if (res.purchaseOrderLineId) {
        const line = await this.poLineModel.findByPk(res.purchaseOrderLineId, {
          transaction: tx,
          lock: tx.LOCK.UPDATE,
        });
        if (line) {
          const qty = Number(res.reservedQuantity ?? 0);
          const amt = Number(res.reservedAmount ?? 0);
          line.remainingQuantity = Number(line.remainingQuantity ?? 0) + qty;
          line.remainingAmount = Number(line.remainingAmount ?? 0) + amt;
          await line.save({ transaction: tx });
        }
      }
      poIds.add(res.purchaseOrderId);
      totalAmountReleased += Number(res.reservedAmount ?? 0);
      res.status = ReservationStatus.RELEASED;
      res.releasedAt = new Date();
      await res.save({ transaction: tx });
    }

    for (const poId of poIds) {
      const po = await this.poModel.findByPk(poId, {
        transaction: tx,
        lock: tx.LOCK.UPDATE,
      });
      if (po) {
        po.reservedAmount = Math.max(
          0,
          Number(po.reservedAmount ?? 0) - totalAmountReleased,
        );
        po.status = PurchaseOrderStatus.OPEN;
        await po.save({ transaction: tx });
      }
    }

    this.logger.log(
      `Reverted ${reservations.length} line reservation(s) for invoice ${invoice.id}`,
    );
  }

  async finalizeLineMatchOnApproval(
    invoice: Invoice,
    tx: Transaction,
  ): Promise<void> {
    const reservations = await this.reservationModel.findAll({
      where: {
        invoiceId: invoice.id,
        status: ReservationStatus.RESERVED,
      },
      transaction: tx,
    });

    const poIds = new Set<string>();
    let totalConsumed = 0;
    const now = new Date();

    for (const res of reservations) {
      res.status = ReservationStatus.CONSUMED;
      res.consumedAt = now;
      await res.save({ transaction: tx });
      poIds.add(res.purchaseOrderId);
      totalConsumed += Number(res.reservedAmount ?? 0);
    }

    for (const poId of poIds) {
      const po = await this.poModel.findByPk(poId, {
        transaction: tx,
        lock: tx.LOCK.UPDATE,
      });
      if (!po) {
        continue;
      }

      po.consumedAmount = Number(po.consumedAmount ?? 0) + totalConsumed;
      po.reservedAmount = Math.max(
        0,
        Number(po.reservedAmount ?? 0) - totalConsumed,
      );

      const lines = await this.poLineModel.findAll({
        where: { purchaseOrderId: po.id },
        transaction: tx,
      });
      const allZero = lines.every(
        (l) => Number(l.remainingQuantity ?? 0) <= QUANTITY_EPSILON,
      );
      const anyConsumed = lines.some(
        (l) =>
          Number(l.orderQuantity ?? 0) > Number(l.remainingQuantity ?? 0),
      );

      po.status = allZero
        ? PurchaseOrderStatus.CLOSED
        : anyConsumed
          ? PurchaseOrderStatus.PARTIALLY_RECEIVED
          : po.status;

      for (const line of lines) {
        const rem = Number(line.remainingQuantity ?? 0);
        if (rem <= QUANTITY_EPSILON) {
          line.status = PurchaseOrderLineStatus.FULLY_RECEIVED;
        } else if (Number(line.orderQuantity ?? 0) > rem) {
          line.status = PurchaseOrderLineStatus.PARTIALLY_RECEIVED;
        }
        await line.save({ transaction: tx });
      }

      await po.save({ transaction: tx });
      this.logger.log(
        `PO ${po.poNumber}: finalized approval for invoice ${invoice.id} -> ${po.status}`,
      );
    }
  }

  /** @deprecated Use applyLineMatch — kept for tests migrating from header match. */
  async deductPoQuantity(invoice: Invoice, tx: Transaction): Promise<number> {
    const pairs = await this.buildPairsFromInvoice(invoice);
    return this.applyLineMatch(invoice, pairs, tx);
  }

  /** @deprecated Use revertLineMatch */
  async revertPoQuantity(invoice: Invoice, tx: Transaction): Promise<void> {
    return this.revertLineMatch(invoice, tx);
  }

  /** @deprecated Use finalizeLineMatchOnApproval */
  async finalizePoOnApproval(invoice: Invoice, tx: Transaction): Promise<void> {
    return this.finalizeLineMatchOnApproval(invoice, tx);
  }

  private async buildPairsFromInvoice(
    invoice: Invoice,
  ): Promise<LineMatchPair[]> {
    const poNumber = invoice.poNumber?.trim();
    if (!poNumber) {
      return [];
    }
    const po = await this.poModel.findOne({ where: { poNumber } });
    if (!po) {
      return [];
    }
    const poLines = (
      await this.poLineModel.findAll({
        where: { purchaseOrderId: po.id },
      })
    ).map((r) => toMatchablePoLine(r));
    const invLines = (
      await this.invoiceLineModel.findAll({
        where: { invoiceId: invoice.id },
      })
    ).map((r) => toMatchableInvoiceLine(r));
    return evaluateLineItems(invLines, poLines).pairs;
  }
}
