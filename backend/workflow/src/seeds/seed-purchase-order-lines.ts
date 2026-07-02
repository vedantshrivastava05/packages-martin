/* eslint-disable no-console */
import 'reflect-metadata';
import { Sequelize } from 'sequelize-typescript';
import { PurchaseOrder } from '../purchase-orders/entities/purchase-order.entity';
import {
  PurchaseOrderLine,
  PurchaseOrderLineStatus,
} from '../purchase-orders/entities/purchase-order-line.entity';
import { sequelizeConfig } from './sequelize-config';

/**
 * Seed data for purchase_order_lines.
 * Each PO from seed-purchase-orders.ts gets realistic line items.
 *
 * Strategy:
 *   - Look up the parent PO by poNumber to resolve its UUID.
 *   - Upsert lines by (purchaseOrderId, lineNumber).
 */
const linesByPoNumber: Record<
  string,
  Array<{
    lineNumber: number;
    itemCode: string | null;
    description: string;
    orderQuantity: number;
    reservedQuantity: number;
    consumedQuantity: number;
    unitOfMeasure: string;
    unitPrice: number;
    lineTotal: number;
    status: PurchaseOrderLineStatus;
  }>
> = {
  // ── PO-1001 : Acme Steel Co. (FULLY_RECEIVED) ────────────────────────────
  'PO-1001': [
    {
      lineNumber: 1,
      itemCode: 'STL-HR-0.25x48',
      description: 'Hot-rolled steel coil 0.25" × 48" wide',
      orderQuantity: 15,
      reservedQuantity: 0,
      consumedQuantity: 15,
      unitOfMeasure: 'MT',
      unitPrice: 270.0,
      lineTotal: 4_050.0,
      status: PurchaseOrderLineStatus.FULLY_RECEIVED,
    },
    {
      lineNumber: 2,
      itemCode: 'STL-HR-0.375x48',
      description: 'Hot-rolled steel coil 0.375" × 48" wide',
      orderQuantity: 5,
      reservedQuantity: 0,
      consumedQuantity: 5,
      unitOfMeasure: 'MT',
      unitPrice: 270.0,
      lineTotal: 1_350.0,
      status: PurchaseOrderLineStatus.FULLY_RECEIVED,
    },
  ],

  // ── PO-1002 : Northbridge Castings (PARTIALLY_RECEIVED) ──────────────────
  'PO-1002': [
    {
      lineNumber: 1,
      itemCode: 'CAST-DI-A380',
      description: 'Ductile iron casting A380 grade — standard bore',
      orderQuantity: 50,
      reservedQuantity: 25,
      consumedQuantity: 25,
      unitOfMeasure: 'EA',
      unitPrice: 150.0,
      lineTotal: 7_500.0,
      status: PurchaseOrderLineStatus.PARTIALLY_RECEIVED,
    },
    {
      lineNumber: 2,
      itemCode: 'CAST-DI-A380-LG',
      description: 'Ductile iron casting A380 grade — large bore variant',
      orderQuantity: 35,
      reservedQuantity: 17,
      consumedQuantity: 18,
      unitOfMeasure: 'EA',
      unitPrice: 150.0,
      lineTotal: 5_250.0,
      status: PurchaseOrderLineStatus.PARTIALLY_RECEIVED,
    },
  ],

  // ── PO-MX-1003 : Industrias Saltillo S.A. (OPEN) ─────────────────────────
  'PO-MX-1003': [
    {
      lineNumber: 1,
      itemCode: 'BRKT-STMP-MX-44A',
      description: 'Stamped steel bracket MX-44 series — left-hand',
      orderQuantity: 250,
      reservedQuantity: 250,
      consumedQuantity: 0,
      unitOfMeasure: 'EA',
      unitPrice: 17.8,
      lineTotal: 4_450.0,
      status: PurchaseOrderLineStatus.OPEN,
    },
    {
      lineNumber: 2,
      itemCode: 'BRKT-STMP-MX-44B',
      description: 'Stamped steel bracket MX-44 series — right-hand',
      orderQuantity: 250,
      reservedQuantity: 250,
      consumedQuantity: 0,
      unitOfMeasure: 'EA',
      unitPrice: 17.8,
      lineTotal: 4_450.0,
      status: PurchaseOrderLineStatus.OPEN,
    },
  ],

  // ── PO-1004 : Brightway Tooling Inc. (OPEN) ───────────────────────────────
  'PO-1004': [
    {
      lineNumber: 1,
      itemCode: 'DIE-PROG-PLT2-A',
      description: 'Progressive die tooling set — PLT-002 press line (main body)',
      orderQuantity: 1,
      reservedQuantity: 1,
      consumedQuantity: 0,
      unitOfMeasure: 'EA',
      unitPrice: 48_000.0,
      lineTotal: 48_000.0,
      status: PurchaseOrderLineStatus.OPEN,
    },
    {
      lineNumber: 2,
      itemCode: 'DIE-PROG-PLT2-B',
      description: 'Progressive die — punch & die inserts (set of 12)',
      orderQuantity: 1,
      reservedQuantity: 1,
      consumedQuantity: 0,
      unitOfMeasure: 'SET',
      unitPrice: 9_800.0,
      lineTotal: 9_800.0,
      status: PurchaseOrderLineStatus.OPEN,
    },
    {
      lineNumber: 3,
      itemCode: 'DIE-INSTALL-SVC',
      description: 'On-site installation and commissioning service',
      orderQuantity: 1,
      reservedQuantity: 1,
      consumedQuantity: 0,
      unitOfMeasure: 'SVC',
      unitPrice: 4_500.0,
      lineTotal: 4_500.0,
      status: PurchaseOrderLineStatus.OPEN,
    },
  ],

  // ── PO-1005 : Precision Parts GmbH (OPEN) ────────────────────────────────
  'PO-1005': [
    {
      lineNumber: 1,
      itemCode: 'SHAFT-CNC-32MM',
      description: 'CNC-machined drive shaft 32mm diameter × 350mm length',
      orderQuantity: 25,
      reservedQuantity: 25,
      consumedQuantity: 0,
      unitOfMeasure: 'EA',
      unitPrice: 245.0,
      lineTotal: 6_125.0,
      status: PurchaseOrderLineStatus.OPEN,
    },
    {
      lineNumber: 2,
      itemCode: 'SHAFT-CNC-32MM-FL',
      description: 'CNC-machined drive shaft 32mm — flanged variant',
      orderQuantity: 15,
      reservedQuantity: 15,
      consumedQuantity: 0,
      unitOfMeasure: 'EA',
      unitPrice: 245.0,
      lineTotal: 3_675.0,
      status: PurchaseOrderLineStatus.OPEN,
    },
  ],

  // ── PO-1006 : Great Lakes Polymers LLC (FULLY_RECEIVED) ──────────────────
  'PO-1006': [
    {
      lineNumber: 1,
      itemCode: 'POLY-NY66-25KG',
      description: 'Nylon 66 pellets — natural, 25 kg bag',
      orderQuantity: 80,
      reservedQuantity: 0,
      consumedQuantity: 80,
      unitOfMeasure: 'BAG',
      unitPrice: 25.0,
      lineTotal: 2_000.0,
      status: PurchaseOrderLineStatus.FULLY_RECEIVED,
    },
    {
      lineNumber: 2,
      itemCode: 'POLY-NY66-25KG-BK',
      description: 'Nylon 66 pellets — black, 25 kg bag',
      orderQuantity: 48,
      reservedQuantity: 0,
      consumedQuantity: 48,
      unitOfMeasure: 'BAG',
      unitPrice: 25.0,
      lineTotal: 1_200.0,
      status: PurchaseOrderLineStatus.FULLY_RECEIVED,
    },
  ],
};

async function main() {
  const sequelize = new Sequelize({
    ...sequelizeConfig,
    models: [PurchaseOrder, PurchaseOrderLine],
  });

  await sequelize.authenticate();
  await sequelize.sync({ alter: true });

  console.log('Seeding purchase order lines...\n');
  let created = 0;
  let updated = 0;

  for (const [poNumber, lines] of Object.entries(linesByPoNumber)) {
    const po = await PurchaseOrder.findOne({ where: { poNumber } });
    if (!po) {
      console.warn(`  ⚠ PO not found: ${poNumber} — skipping its lines (run seed:purchase-orders first)`);
      continue;
    }

    for (const line of lines) {
      const remainingQuantity = Math.max(
        0,
        Number(line.orderQuantity) - Number(line.consumedQuantity ?? 0),
      );
      const remainingAmount = Math.max(
        0,
        Number(line.unitPrice ?? 0) * remainingQuantity,
      );
      const payload = {
        ...line,
        purchaseOrderId: po.id,
        remainingQuantity,
        remainingAmount,
      };

      const existing = await PurchaseOrderLine.findOne({
        where: { purchaseOrderId: po.id, lineNumber: line.lineNumber },
      });

      if (existing) {
        await existing.update(payload);
        console.log(`  ~ Updated ${poNumber} / Line ${line.lineNumber} — ${line.itemCode}`);
        updated++;
      } else {
        await PurchaseOrderLine.create(payload as PurchaseOrderLine);
        console.log(`  + Created ${poNumber} / Line ${line.lineNumber} — ${line.itemCode}`);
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
