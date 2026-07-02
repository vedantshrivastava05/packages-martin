/* eslint-disable no-console */
import 'reflect-metadata';
import { Sequelize } from 'sequelize-typescript';
import { GoodsReceipt } from '../goods-receipts/entities/goods-receipt.entity';
import { GoodsReceiptLine } from '../goods-receipts/entities/goods-receipt-line.entity';
import { PurchaseOrder } from '../purchase-orders/entities/purchase-order.entity';
import { PurchaseOrderLine } from '../purchase-orders/entities/purchase-order-line.entity';
import { sequelizeConfig } from './sequelize-config';

/**
 * Seed data for goods_receipt_lines.
 * Each entry maps to a GR by grNumber and a PO line by (poNumber, lineNumber).
 * receivedQuantity / acceptedQuantity / rejectedQuantity are realistic values
 * matching the GR header data seeded in seed-goods-receipts.ts.
 */
const linesByGrNumber: Record<
  string,
  Array<{
    poNumber: string;
    poLineNumber: number;
    receivedQuantity: number;
    acceptedQuantity: number | null;
    rejectedQuantity: number | null;
    unitPrice: number | null;
    createdAt: string;
    updatedAt: string;
  }>
> = {
  // ── GR-1001 : Acme Steel Co. (FULLY_MATCHED) ─────────────────────────────
  'GR-1001': [
    {
      poNumber: 'PO-1001',
      poLineNumber: 1,
      receivedQuantity: 15,
      acceptedQuantity: 15,
      rejectedQuantity: 0,
      unitPrice: 270.0,
      createdAt: '2026-02-08T10:00:00.000Z',
      updatedAt: '2026-02-08T10:00:00.000Z',
    },
    {
      poNumber: 'PO-1001',
      poLineNumber: 2,
      receivedQuantity: 5,
      acceptedQuantity: 5,
      rejectedQuantity: 0,
      unitPrice: 270.0,
      createdAt: '2026-02-08T10:00:00.000Z',
      updatedAt: '2026-02-08T10:00:00.000Z',
    },
  ],

  // ── GR-1002-A : Northbridge Castings (PARTIALLY_MATCHED) ─────────────────
  'GR-1002-A': [
    {
      poNumber: 'PO-1002',
      poLineNumber: 1,
      receivedQuantity: 50,
      acceptedQuantity: 48,
      rejectedQuantity: 2,
      unitPrice: 150.0,
      createdAt: '2026-02-20T11:00:00.000Z',
      updatedAt: '2026-02-20T11:00:00.000Z',
    },
    {
      poNumber: 'PO-1002',
      poLineNumber: 2,
      receivedQuantity: 0,
      acceptedQuantity: 0,
      rejectedQuantity: 0,
      unitPrice: 150.0,
      createdAt: '2026-02-20T11:00:00.000Z',
      updatedAt: '2026-02-20T11:00:00.000Z',
    },
  ],

  // ── GR-MX-1003 : Industrias Saltillo S.A. (OPEN — count pending) ─────────
  'GR-MX-1003': [
    {
      poNumber: 'PO-MX-1003',
      poLineNumber: 1,
      receivedQuantity: 0,
      acceptedQuantity: null,
      rejectedQuantity: null,
      unitPrice: 17.8,
      createdAt: '2026-03-12T09:00:00.000Z',
      updatedAt: '2026-03-12T09:00:00.000Z',
    },
  ],

  // ── GR-1006 : Great Lakes Polymers LLC (FULLY_MATCHED) ───────────────────
  'GR-1006': [
    {
      poNumber: 'PO-1006',
      poLineNumber: 1,
      receivedQuantity: 80,
      acceptedQuantity: 80,
      rejectedQuantity: 0,
      unitPrice: 25.0,
      createdAt: '2026-02-04T08:00:00.000Z',
      updatedAt: '2026-02-04T08:00:00.000Z',
    },
    {
      poNumber: 'PO-1006',
      poLineNumber: 2,
      receivedQuantity: 48,
      acceptedQuantity: 48,
      rejectedQuantity: 0,
      unitPrice: 25.0,
      createdAt: '2026-02-04T08:00:00.000Z',
      updatedAt: '2026-02-04T08:00:00.000Z',
    },
  ],

  // ── GR-1005 : Precision Parts GmbH (FULLY_MATCHED) ───────────────────────
  'GR-1005': [
    {
      poNumber: 'PO-1005',
      poLineNumber: 1,
      receivedQuantity: 25,
      acceptedQuantity: 25,
      rejectedQuantity: 0,
      unitPrice: 245.0,
      createdAt: '2026-04-12T07:30:00.000Z',
      updatedAt: '2026-04-12T07:30:00.000Z',
    },
    {
      poNumber: 'PO-1005',
      poLineNumber: 2,
      receivedQuantity: 15,
      acceptedQuantity: 15,
      rejectedQuantity: 0,
      unitPrice: 245.0,
      createdAt: '2026-04-12T07:30:00.000Z',
      updatedAt: '2026-04-12T07:30:00.000Z',
    },
  ],
};

async function main() {
  const sequelize = new Sequelize({
    ...sequelizeConfig,
    models: [GoodsReceipt, GoodsReceiptLine, PurchaseOrder, PurchaseOrderLine],
  });

  await sequelize.authenticate();
  await sequelize.sync({ alter: true });

  console.log('Seeding goods receipt lines...\n');
  let created = 0;
  let updated = 0;

  for (const [grNumber, lines] of Object.entries(linesByGrNumber)) {
    const gr = await GoodsReceipt.findOne({ where: { grNumber } });
    if (!gr) {
      console.warn(`  ⚠ GR not found: ${grNumber} — skipping (run seed:goods-receipts first)`);
      continue;
    }

    for (const line of lines) {
      // Resolve purchaseOrderLineId from poNumber + lineNumber
      const po = await PurchaseOrder.findOne({ where: { poNumber: line.poNumber } });
      const poLine = po
        ? await PurchaseOrderLine.findOne({ where: { purchaseOrderId: po.id, lineNumber: line.poLineNumber } })
        : null;
      const purchaseOrderLineId = poLine?.id ?? null;

      const { poNumber: _po, poLineNumber: _pln, ...lineData } = line;

      const existing = await GoodsReceiptLine.findOne({
        where: { goodsReceiptId: gr.id, purchaseOrderLineId: purchaseOrderLineId ?? undefined },
      });

      if (existing) {
        await existing.update({ ...lineData, purchaseOrderLineId });
        console.log(`  ~ Updated ${grNumber} / PO line ${line.poLineNumber} — recv: ${line.receivedQuantity} acc: ${line.acceptedQuantity} rej: ${line.rejectedQuantity}`);
        updated++;
      } else {
        await GoodsReceiptLine.create({
          goodsReceiptId: gr.id,
          purchaseOrderLineId,
          ...lineData,
          createdAt: new Date(line.createdAt),
          updatedAt: new Date(line.updatedAt),
        } as unknown as GoodsReceiptLine);
        console.log(`  + Created ${grNumber} / PO line ${line.poLineNumber} — recv: ${line.receivedQuantity} acc: ${line.acceptedQuantity} rej: ${line.rejectedQuantity} @ $${line.unitPrice}`);
        created++;
      }
    }
  }

  console.log(`\nDone. Created ${created}, updated ${updated}.`);
  await sequelize.close();
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
