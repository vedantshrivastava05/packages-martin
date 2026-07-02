import { PurchaseOrderLine } from '../purchase-orders/entities/purchase-order-line.entity';
import { InvoiceLineItem } from '../invoices/entities/invoice-line-item.entity';

/** Absolute epsilon for unit-cost comparisons (sub-cent rounding). */
export const UNIT_COST_EPSILON = 0.005;

/** Absolute epsilon for quantity comparisons. */
export const QUANTITY_EPSILON = 0.0005;

export interface MatchablePoLine {
  id: string;
  lineNumber: number;
  itemCode: string | null;
  description: string | null;
  orderQuantity: number | null;
  unitPrice: number | null;
  remainingQuantity: number | null;
  remainingAmount: number | null;
}

export interface MatchableInvoiceLine {
  id: string;
  lineNumber: number;
  description: string | null;
  skuOrPartNumber: string | null;
  quantity: number | null;
  unitPrice: number | null;
  lineTotal: number | null;
}

export interface LineMatchPair {
  invoiceLine: MatchableInvoiceLine;
  poLine: MatchablePoLine;
}

/** Normalize text for case-insensitive comparison. */
export function normalizeKey(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

/**
 * Extract item code from invoice line: sku before " / ", else leading token
 * from description (mirrors OcrValidationPage splitItemCode).
 */
export function extractInvoiceItemCode(line: MatchableInvoiceLine): string | null {
  const sku = line.skuOrPartNumber?.trim();
  if (sku) {
    const first = sku.split(/\s*\/\s*/)[0]?.trim();
    if (first) return first;
  }
  const desc = line.description?.trim();
  if (!desc) return null;
  const m = desc.match(/^([A-Za-z]{1,5}[-/]?\d[\w/-]*)/);
  if (m && /[A-Za-z]/.test(m[1]) && /\d/.test(m[1])) {
    return m[1];
  }
  return null;
}

export function poLineRemainingQuantity(line: MatchablePoLine): number {
  if (line.remainingQuantity !== null && line.remainingQuantity !== undefined) {
    return Number(line.remainingQuantity);
  }
  const ordered = Number(line.orderQuantity ?? 0);
  return ordered;
}

export function poLineRemainingAmount(line: MatchablePoLine): number {
  if (line.remainingAmount !== null && line.remainingAmount !== undefined) {
    return Number(line.remainingAmount);
  }
  const qty = poLineRemainingQuantity(line);
  const unit = Number(line.unitPrice ?? 0);
  return qty * unit;
}

export function toMatchablePoLine(line: PurchaseOrderLine): MatchablePoLine {
  return {
    id: line.id,
    lineNumber: line.lineNumber,
    itemCode: line.itemCode,
    description: line.description,
    orderQuantity:
      line.orderQuantity === null || line.orderQuantity === undefined
        ? null
        : Number(line.orderQuantity),
    unitPrice:
      line.unitPrice === null || line.unitPrice === undefined
        ? null
        : Number(line.unitPrice),
    remainingQuantity:
      line.remainingQuantity === null || line.remainingQuantity === undefined
        ? null
        : Number(line.remainingQuantity),
    remainingAmount:
      line.remainingAmount === null || line.remainingAmount === undefined
        ? null
        : Number(line.remainingAmount),
  };
}

export function toMatchableInvoiceLine(line: InvoiceLineItem): MatchableInvoiceLine {
  return {
    id: line.id,
    lineNumber: line.lineNumber,
    description: line.description,
    skuOrPartNumber: line.skuOrPartNumber,
    quantity:
      line.quantity === null || line.quantity === undefined
        ? null
        : Number(line.quantity),
    unitPrice:
      line.unitPrice === null || line.unitPrice === undefined
        ? null
        : Number(line.unitPrice),
    lineTotal:
      line.lineTotal === null || line.lineTotal === undefined
        ? null
        : Number(line.lineTotal),
  };
}

/** Resolve invoice line to PO line by itemCode, then description. */
export function findPoLineForInvoiceLine(
  invoiceLine: MatchableInvoiceLine,
  poLines: MatchablePoLine[],
): MatchablePoLine | null {
  const code = extractInvoiceItemCode(invoiceLine);
  if (code) {
    const byCode = poLines.find(
      (pl) => pl.itemCode && normalizeKey(pl.itemCode) === normalizeKey(code),
    );
    if (byCode) return byCode;
  }
  const descKey = normalizeKey(invoiceLine.description);
  if (descKey) {
    const byDesc = poLines.find(
      (pl) => normalizeKey(pl.description) === descKey,
    );
    if (byDesc) return byDesc;
  }
  return null;
}

export interface LineMatchDiscrepancy {
  fieldName: string;
  invoiceValue: string | null;
  poValue: string | null;
  message: string;
  blocking: boolean;
  discrepancyType: 'QUANTITY_MISMATCH' | 'PRICE_MISMATCH' | 'OTHER';
}

export interface LineMatchEvaluation {
  pairs: LineMatchPair[];
  discrepancies: LineMatchDiscrepancy[];
  blockingDiscrepancies: LineMatchDiscrepancy[];
}

export function evaluateLineItems(
  invoiceLines: MatchableInvoiceLine[],
  poLines: MatchablePoLine[],
): LineMatchEvaluation {
  const discrepancies: LineMatchDiscrepancy[] = [];
  const pairs: LineMatchPair[] = [];

  if (invoiceLines.length === 0) {
    discrepancies.push({
      fieldName: 'lineItems',
      invoiceValue: null,
      poValue: null,
      message: 'Invoice has no line items - cannot perform line-level 2-way match.',
      blocking: true,
      discrepancyType: 'OTHER',
    });
    return {
      pairs,
      discrepancies,
      blockingDiscrepancies: discrepancies,
    };
  }

  for (const invLine of invoiceLines) {
    const ln = invLine.lineNumber;
    const invQty = invLine.quantity;
    const invUnit = invLine.unitPrice;

    if (invQty === null || invQty <= 0) {
      discrepancies.push({
        fieldName: `line:${ln}:quantity`,
        invoiceValue: invQty === null ? null : String(invQty),
        poValue: null,
        message: `Line ${ln} has no positive quantity.`,
        blocking: true,
        discrepancyType: 'QUANTITY_MISMATCH',
      });
      continue;
    }

    const poLine = findPoLineForInvoiceLine(invLine, poLines);
    if (!poLine) {
      discrepancies.push({
        fieldName: `line:${ln}:unmatched`,
        invoiceValue: invLine.description,
        poValue: null,
        message: `Line ${ln} could not be matched to a PO line item.`,
        blocking: true,
        discrepancyType: 'OTHER',
      });
      continue;
    }

    pairs.push({ invoiceLine: invLine, poLine });

    const remainingQty = poLineRemainingQuantity(poLine);
    if (invQty > remainingQty + QUANTITY_EPSILON) {
      discrepancies.push({
        fieldName: `line:${ln}:quantity`,
        invoiceValue: invQty.toFixed(3),
        poValue: remainingQty.toFixed(3),
        message:
          `Line ${ln}: invoice quantity ${invQty.toFixed(3)} exceeds PO remaining ` +
          `${remainingQty.toFixed(3)} (${poLine.itemCode ?? poLine.description}).`,
        blocking: true,
        discrepancyType: 'QUANTITY_MISMATCH',
      });
    }

    if (invUnit === null) {
      discrepancies.push({
        fieldName: `line:${ln}:unitPrice`,
        invoiceValue: null,
        poValue:
          poLine.unitPrice === null ? null : Number(poLine.unitPrice).toFixed(4),
        message: `Line ${ln} has no unit price.`,
        blocking: true,
        discrepancyType: 'PRICE_MISMATCH',
      });
    } else if (poLine.unitPrice !== null) {
      const poUnit = Number(poLine.unitPrice);
      const diff = invUnit - poUnit;
      if (Math.abs(diff) > UNIT_COST_EPSILON) {
        discrepancies.push({
          fieldName: `line:${ln}:unitPrice`,
          invoiceValue: invUnit.toFixed(4),
          poValue: poUnit.toFixed(4),
          message:
            `Line ${ln}: unit price ${invUnit.toFixed(4)} does not match PO ` +
            `${poUnit.toFixed(4)}.`,
          blocking: true,
          discrepancyType: 'PRICE_MISMATCH',
        });
      }
    }
  }

  const blockingDiscrepancies = discrepancies.filter((d) => d.blocking);
  return { pairs, discrepancies, blockingDiscrepancies };
}

export type ComparisonRowKind = 'matched' | 'po_only' | 'invoice_only';

export interface ComparisonRowFlags {
  missingInvoiceLine: boolean;
  unmatchedInvoiceLine: boolean;
  quantityMismatch: boolean;
  priceMismatch: boolean;
}

export interface ComparisonRow {
  kind: ComparisonRowKind;
  description: string;
  invoiceLineNumber: number | null;
  poLineNumber: number | null;
  invoiceQty: number | null;
  poRemainingQty: number | null;
  poUnitPrice: number | null;
  billedUnitPrice: number | null;
  flags: ComparisonRowFlags;
  note: string;
}

function discrepancyNoteForLine(
  lineNumber: number,
  discrepancies: LineMatchDiscrepancy[],
): string {
  const parts = discrepancies
    .filter((d) => d.fieldName.startsWith(`line:${lineNumber}:`))
    .map((d) => d.message);
  return parts.join(' · ');
}

function buildRowFlags(
  kind: ComparisonRowKind,
  invoiceQty: number | null,
  poRemainingQty: number | null,
  billedUnit: number | null,
  poUnit: number | null,
): ComparisonRowFlags {
  const quantityMismatch =
    invoiceQty !== null &&
    poRemainingQty !== null &&
    invoiceQty > poRemainingQty + QUANTITY_EPSILON;
  const priceMismatch =
    billedUnit !== null &&
    poUnit !== null &&
    Math.abs(billedUnit - poUnit) > UNIT_COST_EPSILON;

  return {
    missingInvoiceLine: kind === 'po_only',
    unmatchedInvoiceLine: kind === 'invoice_only',
    quantityMismatch: kind === 'invoice_only' || quantityMismatch,
    priceMismatch,
  };
}

/**
 * Build UI comparison rows from line-level match pairs and discrepancies.
 * PO-ordered matched + po_only rows first, then invoice_only rows at the end.
 */
export function buildComparisonRows(
  invoiceLines: MatchableInvoiceLine[],
  poLines: MatchablePoLine[],
  pairs: LineMatchPair[],
  discrepancies: LineMatchDiscrepancy[],
): ComparisonRow[] {
  const rows: ComparisonRow[] = [];
  const pairedPoIds = new Set(pairs.map((p) => p.poLine.id));
  const pairedInvIds = new Set(pairs.map((p) => p.invoiceLine.id));

  for (const pair of pairs) {
    const { invoiceLine, poLine } = pair;
    const poRemainingQty = poLineRemainingQuantity(poLine);
    const poUnit = poLine.unitPrice !== null ? Number(poLine.unitPrice) : null;
    const invoiceQty = invoiceLine.quantity;
    const billedUnit =
      invoiceLine.unitPrice !== null ? Number(invoiceLine.unitPrice) : null;
    const flags = buildRowFlags(
      'matched',
      invoiceQty,
      poRemainingQty,
      billedUnit,
      poUnit,
    );
    const note =
      discrepancyNoteForLine(invoiceLine.lineNumber, discrepancies) ||
      (flags.quantityMismatch || flags.priceMismatch
        ? [
            flags.quantityMismatch
              ? `Qty billed ${invoiceQty} > PO remaining ${poRemainingQty}`
              : null,
            flags.priceMismatch ? 'Unit price mismatch' : null,
          ]
            .filter(Boolean)
            .join(' · ')
        : '');

    rows.push({
      kind: 'matched',
      description: poLine.description ?? invoiceLine.description ?? '—',
      invoiceLineNumber: invoiceLine.lineNumber,
      poLineNumber: poLine.lineNumber,
      invoiceQty,
      poRemainingQty,
      poUnitPrice: poUnit,
      billedUnitPrice: billedUnit,
      flags,
      note,
    });
  }

  for (const poLine of poLines) {
    if (pairedPoIds.has(poLine.id)) continue;
    const poRemainingQty = poLineRemainingQuantity(poLine);
    const poUnit = poLine.unitPrice !== null ? Number(poLine.unitPrice) : null;
    rows.push({
      kind: 'po_only',
      description: poLine.description ?? poLine.itemCode ?? '—',
      invoiceLineNumber: null,
      poLineNumber: poLine.lineNumber,
      invoiceQty: null,
      poRemainingQty,
      poUnitPrice: poUnit,
      billedUnitPrice: null,
      flags: buildRowFlags('po_only', null, poRemainingQty, null, poUnit),
      note: 'No matching invoice line',
    });
  }

  for (const invLine of invoiceLines) {
    if (pairedInvIds.has(invLine.id)) continue;
    const invoiceQty = invLine.quantity;
    const billedUnit =
      invLine.unitPrice !== null ? Number(invLine.unitPrice) : null;
    const note =
      discrepancyNoteForLine(invLine.lineNumber, discrepancies) ||
      'Could not be matched to a PO line item';

    rows.push({
      kind: 'invoice_only',
      description: invLine.description ?? '—',
      invoiceLineNumber: invLine.lineNumber,
      poLineNumber: null,
      invoiceQty,
      poRemainingQty: null,
      poUnitPrice: null,
      billedUnitPrice: billedUnit,
      flags: buildRowFlags('invoice_only', invoiceQty, null, billedUnit, null),
      note,
    });
  }

  return rows;
}
