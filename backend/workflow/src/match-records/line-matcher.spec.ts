import {
  buildComparisonRows,
  evaluateLineItems,
  extractInvoiceItemCode,
  findPoLineForInvoiceLine,
  MatchableInvoiceLine,
  MatchablePoLine,
} from './line-matcher';

describe('line-matcher', () => {
  const poLines: MatchablePoLine[] = [
    {
      id: 'pol-1',
      lineNumber: 1,
      itemCode: 'BOLT',
      description: 'Bolt',
      orderQuantity: 100,
      unitPrice: 10,
      remainingQuantity: 70,
      remainingAmount: 700,
    },
    {
      id: 'pol-2',
      lineNumber: 2,
      itemCode: 'NUT',
      description: 'Nut',
      orderQuantity: 50,
      unitPrice: 5,
      remainingQuantity: 30,
      remainingAmount: 150,
    },
  ];

  test('matches invoice line to PO line by item code', () => {
    const inv: MatchableInvoiceLine = {
      id: 'il-1',
      lineNumber: 1,
      description: 'Bolt hardware',
      skuOrPartNumber: 'BOLT / SKU-1',
      quantity: 30,
      unitPrice: 10,
      lineTotal: 300,
    };
    expect(findPoLineForInvoiceLine(inv, poLines)?.itemCode).toBe('BOLT');
  });

  test('all lines pass validation', () => {
    const invLines: MatchableInvoiceLine[] = [
      {
        id: 'il-1',
        lineNumber: 1,
        description: 'Bolt',
        skuOrPartNumber: 'BOLT',
        quantity: 30,
        unitPrice: 10,
        lineTotal: 300,
      },
      {
        id: 'il-2',
        lineNumber: 2,
        description: 'Nut',
        skuOrPartNumber: 'NUT',
        quantity: 10,
        unitPrice: 5,
        lineTotal: 50,
      },
    ];
    const r = evaluateLineItems(invLines, poLines);
    expect(r.blockingDiscrepancies).toHaveLength(0);
    expect(r.pairs).toHaveLength(2);
  });

  test('quantity exceeds remaining fails', () => {
    const invLines: MatchableInvoiceLine[] = [
      {
        id: 'il-1',
        lineNumber: 1,
        description: 'Bolt',
        skuOrPartNumber: 'BOLT',
        quantity: 80,
        unitPrice: 10,
        lineTotal: 800,
      },
    ];
    const r = evaluateLineItems(invLines, poLines);
    expect(r.blockingDiscrepancies.some((d) => d.fieldName.includes('quantity'))).toBe(
      true,
    );
  });

  test('price mismatch fails', () => {
    const invLines: MatchableInvoiceLine[] = [
      {
        id: 'il-1',
        lineNumber: 1,
        description: 'Bolt',
        skuOrPartNumber: 'BOLT',
        quantity: 10,
        unitPrice: 12,
        lineTotal: 120,
      },
    ];
    const r = evaluateLineItems(invLines, poLines);
    expect(r.blockingDiscrepancies.some((d) => d.fieldName.includes('unitPrice'))).toBe(
      true,
    );
  });

  test('extractInvoiceItemCode from description prefix', () => {
    expect(
      extractInvoiceItemCode({
        id: 'x',
        lineNumber: 1,
        description: 'BOLT-100 hardware',
        skuOrPartNumber: null,
        quantity: 1,
        unitPrice: 1,
        lineTotal: 1,
      }),
    ).toBe('BOLT-100');
  });

  describe('buildComparisonRows', () => {
    test('matched rows with no flags when lines align', () => {
      const invLines: MatchableInvoiceLine[] = [
        {
          id: 'il-1',
          lineNumber: 1,
          description: 'Bolt',
          skuOrPartNumber: 'BOLT',
          quantity: 30,
          unitPrice: 10,
          lineTotal: 300,
        },
      ];
      const evalResult = evaluateLineItems(invLines, poLines);
      const rows = buildComparisonRows(
        invLines,
        poLines,
        evalResult.pairs,
        evalResult.discrepancies,
      );
      const matched = rows.find((r) => r.kind === 'matched');
      expect(matched).toBeDefined();
      expect(matched!.flags.quantityMismatch).toBe(false);
      expect(matched!.flags.priceMismatch).toBe(false);
    });

    test('quantity mismatch flags on matched row', () => {
      const invLines: MatchableInvoiceLine[] = [
        {
          id: 'il-1',
          lineNumber: 1,
          description: 'Bolt',
          skuOrPartNumber: 'BOLT',
          quantity: 80,
          unitPrice: 10,
          lineTotal: 800,
        },
      ];
      const evalResult = evaluateLineItems(invLines, poLines);
      const rows = buildComparisonRows(
        invLines,
        poLines,
        evalResult.pairs,
        evalResult.discrepancies,
      );
      const matched = rows.find((r) => r.kind === 'matched');
      expect(matched?.flags.quantityMismatch).toBe(true);
    });

    test('po_only row when PO line has no invoice counterpart', () => {
      const invLines: MatchableInvoiceLine[] = [
        {
          id: 'il-1',
          lineNumber: 1,
          description: 'Bolt',
          skuOrPartNumber: 'BOLT',
          quantity: 10,
          unitPrice: 10,
          lineTotal: 100,
        },
      ];
      const evalResult = evaluateLineItems(invLines, poLines);
      const rows = buildComparisonRows(
        invLines,
        poLines,
        evalResult.pairs,
        evalResult.discrepancies,
      );
      const poOnly = rows.find((r) => r.kind === 'po_only');
      expect(poOnly).toBeDefined();
      expect(poOnly?.flags.missingInvoiceLine).toBe(true);
      expect(poOnly?.description).toBe('Nut');
    });

    test('invoice_only row when invoice line cannot match PO', () => {
      const invLines: MatchableInvoiceLine[] = [
        {
          id: 'il-99',
          lineNumber: 1,
          description: 'Unknown widget',
          skuOrPartNumber: 'WIDGET-99',
          quantity: 5,
          unitPrice: 20,
          lineTotal: 100,
        },
      ];
      const evalResult = evaluateLineItems(invLines, poLines);
      const rows = buildComparisonRows(
        invLines,
        poLines,
        evalResult.pairs,
        evalResult.discrepancies,
      );
      const invOnly = rows.find((r) => r.kind === 'invoice_only');
      expect(invOnly).toBeDefined();
      expect(invOnly?.flags.unmatchedInvoiceLine).toBe(true);
      expect(invOnly?.flags.quantityMismatch).toBe(true);
    });
  });
});
