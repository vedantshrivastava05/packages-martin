/* eslint-disable no-console */
import 'reflect-metadata';
import { Sequelize } from 'sequelize-typescript';
import {
  GoodsReceipt,
  GoodsReceiptStatus,
} from '../goods-receipts/entities/goods-receipt.entity';
import { PurchaseOrder } from '../purchase-orders/entities/purchase-order.entity';
import { PurchaseOrderLine } from '../purchase-orders/entities/purchase-order-line.entity';
import { sequelizeConfig } from './sequelize-config';

const sampleGoodsReceipts = [
  {
    grNumber: 'GR-1001',
    poNumber: 'PO-1001',
    poLineNumber: 1,
    supplierCode: 'SUP-001',
    supplierName: 'Acme Steel Co.',
    plantId: 'PLT-001',
    receivedDate: '2026-02-08',
    receivedBy: 'James Holloway',
    partNumberDescription: 'STL-HR-0.25x48 - Hot-rolled steel coil 0.25" x 48" wide',
    receivedQuantity: 20,
    acceptedQuantity: 20,
    rejectedQuantity: 0,
    unitPrice: 200.0,
    status: GoodsReceiptStatus.FULLY_MATCHED,
    currency: 'USD',
    totalReceivedValue: 5_400.0,
    lineItems: [
      { poLineRef: 'PO-1001-L01', partNumber: 'HRS-3X1250', quantityOrdered: 20, quantityReceived: 20, unitPrice: 200.0, currency: 'USD' },
      { poLineRef: 'PO-1001-L02', quantityOrdered: 1, quantityReceived: 1, unitPrice: 400.0, currency: 'USD' },
      { poLineRef: 'PO-1001-L03', quantityOrdered: 1, quantityReceived: 1, unitPrice: 1_000.0, currency: 'USD' },
    ],
    notes: 'Full delivery accepted - no discrepancies',
    createdAt: '2026-02-08T10:00:00.000Z',
  },
  {
    grNumber: 'GR-1002-A',
    poNumber: 'PO-1002',
    poLineNumber: 1,
    supplierCode: 'SUP-002',
    supplierName: 'Northbridge Castings',
    plantId: 'PLT-001',
    receivedDate: '2026-02-20',
    receivedBy: 'Sandra Patel',
    partNumberDescription: 'CAST-DI-A380 - Ductile iron casting A380 grade',
    receivedQuantity: 50,
    acceptedQuantity: 48,
    rejectedQuantity: 2,
    unitPrice: 145.0,
    status: GoodsReceiptStatus.PARTIALLY_MATCHED,
    currency: 'USD',
    totalReceivedValue: 7_250.0,
    lineItems: [
      { poLineRef: 'PO-1002-L01', partNumber: 'DI-DIFFHSG-A', quantityOrdered: 50, quantityReceived: 50, unitPrice: 145.0, currency: 'USD' },
      { poLineRef: 'PO-1002-L02', partNumber: 'DI-KNKL-LH', quantityOrdered: 80, quantityReceived: 0, unitPrice: 68.756, currency: 'USD' },
    ],
    notes: 'Partial: Knuckle LH shipment delayed - backorder ETA 2026-03-10',
    createdAt: '2026-02-20T11:00:00.000Z',
  },
  {
    grNumber: 'GR-MX-1003',
    poNumber: 'PO-MX-1003',
    poLineNumber: 1,
    supplierCode: 'SUP-MX-003',
    supplierName: 'Industrias Saltillo S.A.',
    plantId: 'PLT-MX-001',
    receivedDate: '2026-03-12',
    receivedBy: 'Carlos Mendoza',
    partNumberDescription: 'BRKT-STMP-MX-44 - Stamped steel bracket MX-44 series',
    receivedQuantity: null,
    acceptedQuantity: null,
    rejectedQuantity: null,
    unitPrice: 17.8,
    status: GoodsReceiptStatus.OPEN,
    currency: 'MXN',
    totalReceivedValue: null,
    lineItems: null,
    notes: 'GR document raised - physical count pending quality inspection',
    createdAt: '2026-03-12T09:00:00.000Z',
  },
  {
    grNumber: 'GR-1006',
    poNumber: 'PO-1006',
    poLineNumber: 1,
    supplierCode: 'SUP-006',
    supplierName: 'Great Lakes Polymers LLC',
    plantId: 'PLT-002',
    receivedDate: '2026-02-04',
    receivedBy: 'Maria Kowalski',
    partNumberDescription: 'POLY-NY66-25KG - Nylon 66 pellets 25kg bag',
    receivedQuantity: 128,
    acceptedQuantity: 128,
    rejectedQuantity: 0,
    unitPrice: 25.0,
    status: GoodsReceiptStatus.FULLY_MATCHED,
    currency: 'USD',
    totalReceivedValue: 3_200.0,
    lineItems: [
      { poLineRef: 'PO-1006-L01', partNumber: 'NY66-PELLET-25K', quantityOrdered: 4, quantityReceived: 4, unitPrice: 800.0, currency: 'USD' },
    ],
    notes: 'Full delivery, bags sealed, COA on file',
    createdAt: '2026-02-04T08:00:00.000Z',
  },
  {
    grNumber: 'GR-1005',
    poNumber: 'PO-1005',
    poLineNumber: 1,
    supplierCode: 'SUP-005',
    supplierName: 'Precision Parts GmbH',
    plantId: 'PLT-001',
    receivedDate: '2026-04-12',
    receivedBy: 'Tom Fischer',
    partNumberDescription: 'SHAFT-CNC-32MM - CNC-machined drive shaft 32mm diameter',
    receivedQuantity: 40,
    acceptedQuantity: 40,
    rejectedQuantity: 0,
    unitPrice: 245.0,
    status: GoodsReceiptStatus.FULLY_MATCHED,
    currency: 'EUR',
    totalReceivedValue: 9_800.0,
    lineItems: [
      { poLineRef: 'PO-1005-L01', partNumber: 'SHAFT-CNC-32MM', quantityOrdered: 40, quantityReceived: 40, unitPrice: 245.0, currency: 'EUR' },
    ],
    notes: 'Full delivery, dimensional inspection passed',
    createdAt: '2026-04-12T07:30:00.000Z',
  },
];

async function main() {
  const sequelize = new Sequelize({
    ...sequelizeConfig,
    models: [GoodsReceipt, PurchaseOrder, PurchaseOrderLine],
  });

  await sequelize.authenticate();
  await sequelize.sync({ alter: true });

  // Build poNumber → UUID map from existing purchase orders
  const allPos = await PurchaseOrder.findAll({ attributes: ['id', 'poNumber'] });
  const poIdMap = new Map<string, string>(allPos.map((po) => [po.poNumber, po.id]));
  if (poIdMap.size === 0) {
    console.warn('⚠  No purchase orders found — purchaseOrderId will be null. Run seed:purchase-orders first.\n');
  }

  console.log('Seeding goods receipts...\n');
  for (const gr of sampleGoodsReceipts) {
    const purchaseOrderId = poIdMap.get(gr.poNumber) ?? null;

    // Resolve purchaseOrderLineId from the PO + line number
    let purchaseOrderLineId: string | null = null;
    if (purchaseOrderId && gr.poLineNumber != null) {
      const poLine = await PurchaseOrderLine.findOne({
        where: { purchaseOrderId, lineNumber: gr.poLineNumber },
      });
      purchaseOrderLineId = poLine?.id ?? null;
    }

    const { poLineNumber: _pln, ...grFields } = gr;
    const data = { ...grFields, purchaseOrderId, purchaseOrderLineId };

    const existing = await GoodsReceipt.findOne({ where: { grNumber: gr.grNumber } });
    if (existing) {
      await existing.update(data);
      console.log(`~ Updated ${gr.grNumber} [${gr.status}] -> ${gr.poNumber} | po_line_id: ${purchaseOrderLineId ?? 'null'}`);
      continue;
    }
    const created = await GoodsReceipt.create(data as GoodsReceipt);
    console.log(
      `+ Created ${created.grNumber} [${created.status}] -> ${created.poNumber} | ${created.plantId} | acc: ${gr.acceptedQuantity} rej: ${gr.rejectedQuantity} | po_line_id: ${purchaseOrderLineId ?? 'null'}`,
    );
  }

  console.log('\nDone.');
  await sequelize.close();
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
