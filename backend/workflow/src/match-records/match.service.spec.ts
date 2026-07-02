import { MatchService } from './match.service';
import { MatchStatus } from './entities/match-record.entity';
import { DiscrepancyType } from './entities/match-discrepancy.entity';
import { Invoice } from '../invoices/entities/invoice.entity';
import { PurchaseOrder } from '../purchase-orders/entities/purchase-order.entity';
import { PurchaseOrderStatus } from '../purchase-orders/entities/purchase-order.entity';
import {
  MatchableInvoiceLine,
  MatchablePoLine,
} from './line-matcher';

function makeInvoice(overrides: Partial<Invoice> = {}): Invoice {
  return {
    id: 'inv-1',
    poNumber: 'PO-1001',
    currency: 'USD',
    totalAmount: 1_000,
    supplierName: 'Acme Steel Co.',
    ...overrides,
  } as unknown as Invoice;
}

function makePo(overrides: Partial<PurchaseOrder> = {}): PurchaseOrder {
  return {
    id: 'po-1',
    poNumber: 'PO-1001',
    currency: 'USD',
    totalAmount: 1_000,
    supplierName: 'Acme Steel Co.',
    ...overrides,
  } as unknown as PurchaseOrder;
}

const sampleInvLines: MatchableInvoiceLine[] = [
  {
    id: 'il-1',
    lineNumber: 1,
    description: 'Bolt',
    skuOrPartNumber: 'BOLT',
    quantity: 10,
    unitPrice: 100,
    lineTotal: 1_000,
  },
];

const samplePoLines: MatchablePoLine[] = [
  {
    id: 'pol-1',
    lineNumber: 1,
    itemCode: 'BOLT',
    description: 'Bolt',
    orderQuantity: 100,
    unitPrice: 100,
    remainingQuantity: 100,
    remainingAmount: 10_000,
  },
];

function newService(po: PurchaseOrder | null, invLines = sampleInvLines, poLines = samplePoLines) {
  const created: Record<string, unknown>[] = [];
  const bulk: Record<string, unknown>[][] = [];
  const audited: Record<string, unknown>[] = [];

  const matchModel = {
    findOne: jest.fn().mockResolvedValue(null),
    create: jest.fn().mockImplementation(async (payload: Record<string, unknown>) => {
      created.push(payload);
      return { id: 'mr-1', ...payload };
    }),
  };
  const discrepancyModel = {
    destroy: jest.fn().mockResolvedValue(0),
    bulkCreate: jest.fn().mockImplementation(async (rows: Record<string, unknown>[]) => {
      bulk.push(rows);
      return rows;
    }),
  };
  const poModel = {
    findOne: jest.fn().mockResolvedValue(po),
  };
  const poLineModel = {
    findAll: jest.fn().mockResolvedValue(
      po
        ? poLines.map((l) => ({
            ...l,
            purchaseOrderId: po.id,
            save: jest.fn(),
          }))
        : [],
    ),
    findByPk: jest.fn(),
  };
  const invoiceLineModel = {
    findAll: jest.fn().mockResolvedValue(
      invLines.map((l) => ({ ...l, invoiceId: 'inv-1' })),
    ),
  };
  const reservationModel = {
    findAll: jest.fn().mockResolvedValue([]),
    findOne: jest.fn().mockResolvedValue(null),
    create: jest.fn(),
  };
  const audit = {
    record: jest.fn().mockImplementation(async (entry: Record<string, unknown>) => {
      audited.push(entry);
      return entry;
    }),
  };

  const svc = new MatchService(
    matchModel as unknown as never,
    discrepancyModel as unknown as never,
    poModel as unknown as never,
    poLineModel as unknown as never,
    invoiceLineModel as unknown as never,
    reservationModel as unknown as never,
    audit as unknown as never,
  );

  return {
    svc,
    matchModel,
    poLineModel,
    invoiceLineModel,
    created,
    bulk,
    audited,
  };
}

describe('MatchService', () => {
  describe('evaluate (line-level 2-way rules)', () => {
    test('clean match -> MATCHED with no blocking discrepancies', () => {
      const { svc } = newService(makePo());
      const r = svc.evaluate(makeInvoice(), makePo(), sampleInvLines, samplePoLines);
      expect(r.matchStatus).toBe(MatchStatus.MATCHED);
      expect(r.blockingDiscrepancies).toHaveLength(0);
      expect(r.pairs).toHaveLength(1);
    });

    test('partial quantity (invoice qty < PO remaining) -> MATCHED', () => {
      const { svc } = newService(makePo());
      const r = svc.evaluate(
        makeInvoice(),
        makePo(),
        [{ ...sampleInvLines[0], quantity: 5 }],
        samplePoLines,
      );
      expect(r.matchStatus).toBe(MatchStatus.MATCHED);
    });

    test('unit-cost mismatch -> EXCEPTION', () => {
      const { svc } = newService(makePo());
      const r = svc.evaluate(
        makeInvoice(),
        makePo(),
        [{ ...sampleInvLines[0], unitPrice: 115 }],
        samplePoLines,
      );
      expect(r.matchStatus).toBe(MatchStatus.EXCEPTION);
      expect(r.blockingDiscrepancies.map((d) => d.discrepancyType)).toContain(
        DiscrepancyType.PRICE_MISMATCH,
      );
    });

    test('quantity exceeds PO remaining -> EXCEPTION', () => {
      const { svc } = newService(makePo());
      const r = svc.evaluate(
        makeInvoice(),
        makePo(),
        [{ ...sampleInvLines[0], quantity: 150 }],
        samplePoLines,
      );
      expect(r.matchStatus).toBe(MatchStatus.EXCEPTION);
      expect(r.blockingDiscrepancies.map((d) => d.discrepancyType)).toContain(
        DiscrepancyType.QUANTITY_MISMATCH,
      );
    });

    test('missing PO number -> EXCEPTION', () => {
      const { svc } = newService(null, [], []);
      const r = svc.evaluate(makeInvoice({ poNumber: null }), null, [], []);
      expect(r.matchStatus).toBe(MatchStatus.EXCEPTION);
      expect(r.blockingDiscrepancies.map((d) => d.fieldName)).toContain('poNumber');
    });

    test('currency mismatch -> EXCEPTION', () => {
      const { svc } = newService(makePo({ currency: 'MXN' }));
      const r = svc.evaluate(
        makeInvoice({ currency: 'USD' }),
        makePo({ currency: 'MXN' }),
        sampleInvLines,
        samplePoLines,
      );
      expect(r.matchStatus).toBe(MatchStatus.EXCEPTION);
      expect(r.blockingDiscrepancies.map((d) => d.fieldName)).toContain('currency');
    });

    test('supplier mismatch is blocking -> EXCEPTION', () => {
      const { svc } = newService(makePo());
      const r = svc.evaluate(
        makeInvoice({ supplierName: 'Other Co.' }),
        makePo({ supplierName: 'Acme Steel Co.' }),
        sampleInvLines,
        samplePoLines,
      );
      expect(r.matchStatus).toBe(MatchStatus.EXCEPTION);
      expect(r.blockingDiscrepancies.map((d) => d.fieldName)).toContain('supplierName');
    });

    test('total amount mismatch -> EXCEPTION', () => {
      const { svc } = newService(makePo());
      const r = svc.evaluate(
        makeInvoice({ totalAmount: 1_500 }),
        makePo({ totalAmount: 1_000 }),
        sampleInvLines,
        samplePoLines,
      );
      expect(r.matchStatus).toBe(MatchStatus.EXCEPTION);
      expect(r.blockingDiscrepancies.map((d) => d.fieldName)).toContain('totalAmount');
      expect(r.blockingDiscrepancies.map((d) => d.discrepancyType)).toContain(
        DiscrepancyType.AMOUNT_MISMATCH,
      );
    });

    test('no invoice lines -> EXCEPTION', () => {
      const { svc } = newService(makePo());
      const r = svc.evaluate(makeInvoice(), makePo(), [], samplePoLines);
      expect(r.matchStatus).toBe(MatchStatus.EXCEPTION);
      expect(r.blockingDiscrepancies.map((d) => d.fieldName)).toContain('lineItems');
    });
  });

  describe('verifyAndRecord', () => {
    test('persists a MatchRecord on a clean line-level match', async () => {
      const ctx = newService(makePo());
      const r = await ctx.svc.verifyAndRecord(makeInvoice(), 'user-1');
      expect(r.matchStatus).toBe(MatchStatus.MATCHED);
      expect(ctx.matchModel.create).toHaveBeenCalledTimes(1);
      expect(ctx.created[0]).toMatchObject({
        invoiceId: 'inv-1',
        matchStatus: MatchStatus.MATCHED,
      });
    });
  });

  describe('preview', () => {
    test('returns rows and header fields without persisting', async () => {
      const po = makePo({
        supplierCode: 'ACME',
        status: PurchaseOrderStatus.OPEN,
        issuedDate: '2024-01-01',
        expectedDeliveryDate: null,
      });
      const ctx = newService(po);
      const preview = await ctx.svc.preview(makeInvoice());

      expect(preview.matchStatus).toBe(MatchStatus.MATCHED);
      expect(preview.rows.length).toBeGreaterThan(0);
      expect(preview.purchaseOrder?.poNumber).toBe('PO-1001');
      expect(preview.headerFields.supplierName.matches).toBe(true);
      expect(preview.headerFields.totalAmount.matches).toBe(true);
      expect(ctx.matchModel.create).not.toHaveBeenCalled();
      expect(ctx.audited).toHaveLength(0);
    });

    test('preview reflects total amount mismatch', async () => {
      const ctx = newService(makePo());
      const preview = await ctx.svc.preview(
        makeInvoice({ totalAmount: 2_000 }),
      );
      expect(preview.matchStatus).toBe(MatchStatus.EXCEPTION);
      expect(preview.headerFields.totalAmount.matches).toBe(false);
      expect(
        preview.discrepancies.some((d) => d.fieldName === 'totalAmount'),
      ).toBe(true);
    });
  });
});
