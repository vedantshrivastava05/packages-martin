/* eslint-disable no-console */
import 'reflect-metadata';
import { Sequelize } from 'sequelize-typescript';
import {
  PurchaseOrder,
  PurchaseOrderStatus,
} from '../purchase-orders/entities/purchase-order.entity';
import { sequelizeConfig } from './sequelize-config';

const samplePurchaseOrders = [
  {
    poNumber: 'PO-1001',
    supplierCode: 'SUP-001',
    supplierId: 'EIN-12-3456789',
    supplierName: 'Acme Steel Co.',
    plantId: 'PLT-001',
    currency: 'USD',
    totalAmount: 5_400.0,
    orderTotal: 5_400.0,
    instanceId: 'ERP-INST-001',
    reservedAmount: 0.0,
    consumedAmount: 5_400.0,
    status: PurchaseOrderStatus.FULLY_RECEIVED,
    issuedDate: '2026-01-10',
    expectedDeliveryDate: '2026-02-10',
    notes: 'Hot-rolled steel coils - Q1 order',
    createdAt: '2026-01-10T09:00:00.000Z',
  },
  {
    poNumber: 'PO-1002',
    supplierCode: 'SUP-002',
    supplierId: 'EIN-98-7654321',
    supplierName: 'Northbridge Castings',
    plantId: 'PLT-001',
    currency: 'USD',
    totalAmount: 12_750.5,
    orderTotal: 12_750.5,
    instanceId: 'ERP-INST-001',
    reservedAmount: 6_375.25,
    consumedAmount: 6_375.25,
    status: PurchaseOrderStatus.PARTIALLY_RECEIVED,
    issuedDate: '2026-01-15',
    expectedDeliveryDate: '2026-02-28',
    notes: 'Ductile iron castings - batch 2',
    createdAt: '2026-01-15T09:00:00.000Z',
  },
  {
    poNumber: 'PO-MX-1003',
    supplierCode: 'SUP-MX-003',
    supplierId: 'RFC-ISA-780301-XX1',
    supplierName: 'Industrias Saltillo S.A.',
    plantId: 'PLT-MX-001',
    currency: 'MXN',
    totalAmount: 8_900.0,
    orderTotal: 8_900.0,
    instanceId: 'ERP-INST-MX-002',
    reservedAmount: 8_900.0,
    consumedAmount: 0.0,
    status: PurchaseOrderStatus.OPEN,
    issuedDate: '2026-02-01',
    expectedDeliveryDate: '2026-03-15',
    notes: 'Stamped brackets - Saltillo plant supply',
    createdAt: '2026-02-01T09:00:00.000Z',
  },
  {
    poNumber: 'PO-1004',
    supplierCode: 'SUP-004',
    supplierId: 'EIN-55-1122334',
    supplierName: 'Brightway Tooling Inc.',
    plantId: 'PLT-002',
    currency: 'USD',
    totalAmount: 62_300.0,
    orderTotal: 62_300.0,
    instanceId: 'ERP-INST-001',
    reservedAmount: 62_300.0,
    consumedAmount: 0.0,
    status: PurchaseOrderStatus.OPEN,
    issuedDate: '2026-02-10',
    expectedDeliveryDate: '2026-04-30',
    notes: 'Progressive die tooling set - PLT-002 press line upgrade',
    createdAt: '2026-02-10T09:00:00.000Z',
  },
  {
    poNumber: 'PO-1005',
    supplierCode: 'SUP-005',
    supplierId: 'DE-345-678-901',
    supplierName: 'Precision Parts GmbH',
    plantId: 'PLT-001',
    currency: 'EUR',
    totalAmount: 9_800.0,
    orderTotal: 9_800.0,
    instanceId: 'ERP-INST-EU-003',
    reservedAmount: 9_800.0,
    consumedAmount: 0.0,
    status: PurchaseOrderStatus.OPEN,
    issuedDate: '2026-03-01',
    expectedDeliveryDate: '2026-04-15',
    notes: 'CNC-machined shafts - prototype run',
    createdAt: '2026-03-01T09:00:00.000Z',
  },
  {
    poNumber: 'PO-1006',
    supplierCode: 'SUP-006',
    supplierId: 'EIN-77-4455667',
    supplierName: 'Great Lakes Polymers LLC',
    plantId: 'PLT-002',
    currency: 'USD',
    totalAmount: 3_200.0,
    orderTotal: 3_200.0,
    instanceId: 'ERP-INST-001',
    reservedAmount: 0.0,
    consumedAmount: 3_200.0,
    status: PurchaseOrderStatus.FULLY_RECEIVED,
    issuedDate: '2026-01-20',
    expectedDeliveryDate: '2026-02-05',
    notes: 'Nylon 66 pellets - injection moulding stock',
    createdAt: '2026-01-20T09:00:00.000Z',
  },
];

async function main() {
  const sequelize = new Sequelize({
    ...sequelizeConfig,
    models: [PurchaseOrder],
  });

  await sequelize.authenticate();
  await sequelize.sync({ alter: true });

  console.log('Seeding purchase orders...\n');
  for (const po of samplePurchaseOrders) {
    const existing = await PurchaseOrder.findOne({
      where: { poNumber: po.poNumber },
    });
    if (existing) {
      await existing.update(po);
      console.log(`~ Updated ${po.poNumber} [${po.status}] - $${po.totalAmount} ${po.currency}`);
      continue;
    }
    const created = await PurchaseOrder.create(po as PurchaseOrder);
    console.log(
      `+ Created ${created.poNumber} [${created.status}] - $${created.totalAmount} ${created.currency} - ${created.supplierName}`,
    );
  }

  console.log('\nDone.');
  await sequelize.close();
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
