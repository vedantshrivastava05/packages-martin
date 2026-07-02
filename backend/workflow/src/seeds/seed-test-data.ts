/* eslint-disable no-console */
import 'reflect-metadata';
import { Sequelize } from 'sequelize-typescript';
import {
  PurchaseOrder,
  PurchaseOrderStatus,
} from '../purchase-orders/entities/purchase-order.entity';
import { Invoice } from '../invoices/entities/invoice.entity';
import { InvoiceStatus } from '../common/enums/invoice-status.enum';
import { sequelizeConfig } from './sequelize-config';

/**
 * 2-way-matching demo data (idempotent).
 *
 * Provisions a self-contained set of PLT-001 purchase orders + invoices for
 * exercising the matching/approval flowchart. Every invoice bills a PARTIAL
 * quantity (invoice qty < PO ordered qty) at the PO's exact unit cost, so each
 * one passes the 2-way match, deducts from the PO's remaining quantity, and
 * leaves the PO PARTIALLY_RECEIVED after approval.
 *
 * Re-running resets every PO to its full ordered quantity (status OPEN) and
 * every invoice back to PENDING_MATCH, clearing any prior workflow state - so
 * the set is always ready to test again.
 *
 *   npm run seed:test   (from backend/workflow)
 */
const SEED_PLANT_ID = 'PLT-001';

const TEST_POS = [
  { poNumber: 'PO-TEST-1001', supplierCode: 'SUP-001', supplierName: 'Acme Steel Co.', currency: 'USD', quantity: 100, unitPrice: 150.0, partNumberDescription: 'Hot-rolled steel coil 0.25" x 48"' },
  { poNumber: 'PO-TEST-1002', supplierCode: 'SUP-006', supplierName: 'Great Lakes Polymers LLC', currency: 'USD', quantity: 500, unitPrice: 12.0, partNumberDescription: 'Polymer pellets (resin grade)' },
  { poNumber: 'PO-TEST-1003', supplierCode: 'SUP-002', supplierName: 'Northbridge Castings', currency: 'USD', quantity: 200, unitPrice: 175.0, partNumberDescription: 'Ductile iron casting A380 grade' },
  { poNumber: 'PO-TEST-1004', supplierCode: 'SUP-004', supplierName: 'Brightway Tooling Inc.', currency: 'USD', quantity: 40, unitPrice: 250.0, partNumberDescription: 'Precision tooling set' },
  { poNumber: 'PO-TEST-1005', supplierCode: 'SUP-005', supplierName: 'Precision Parts GmbH', currency: 'USD', quantity: 300, unitPrice: 80.0, partNumberDescription: 'Machined components' },
  // --- Second batch ---
  { poNumber: 'PO-TEST-2001', supplierCode: 'SUP-001', supplierName: 'Acme Steel Co.', currency: 'USD', quantity: 120, unitPrice: 95.0, partNumberDescription: 'Cold rolled steel bar' },
  { poNumber: 'PO-TEST-2002', supplierCode: 'SUP-006', supplierName: 'Great Lakes Polymers LLC', currency: 'USD', quantity: 400, unitPrice: 45.0, partNumberDescription: 'Industrial resin' },
  { poNumber: 'PO-TEST-2003', supplierCode: 'SUP-004', supplierName: 'Brightway Tooling Inc.', currency: 'USD', quantity: 60, unitPrice: 320.0, partNumberDescription: 'CNC tooling module' },
  { poNumber: 'PO-TEST-2004', supplierCode: 'SUP-002', supplierName: 'Northbridge Castings', currency: 'USD', quantity: 1000, unitPrice: 8.0, partNumberDescription: 'Cast iron fitting' },
  { poNumber: 'PO-TEST-2005', supplierCode: 'SUP-005', supplierName: 'Precision Parts GmbH', currency: 'USD', quantity: 75, unitPrice: 540.0, partNumberDescription: 'Precision gear assembly' },
];

// Each invoice -> its own PO, billing a partial quantity at the matching unit cost.
const TEST_INVOICES = [
  { invoiceNumber: 'INV-TEST-1001', supplierName: 'Acme Steel Co.', poNumber: 'PO-TEST-1001', quantity: 80, unitPrice: 150.0, currency: 'USD' },
  { invoiceNumber: 'INV-TEST-1002', supplierName: 'Great Lakes Polymers LLC', poNumber: 'PO-TEST-1002', quantity: 300, unitPrice: 12.0, currency: 'USD' },
  { invoiceNumber: 'INV-TEST-1003', supplierName: 'Northbridge Castings', poNumber: 'PO-TEST-1003', quantity: 120, unitPrice: 175.0, currency: 'USD' },
  { invoiceNumber: 'INV-TEST-1004', supplierName: 'Brightway Tooling Inc.', poNumber: 'PO-TEST-1004', quantity: 25, unitPrice: 250.0, currency: 'USD' },
  { invoiceNumber: 'INV-TEST-1005', supplierName: 'Precision Parts GmbH', poNumber: 'PO-TEST-1005', quantity: 150, unitPrice: 80.0, currency: 'USD' },
  // --- Second batch (partial bills against the PO-TEST-200x orders) ---
  { invoiceNumber: 'INV-TEST-2001', supplierName: 'Acme Steel Co.', poNumber: 'PO-TEST-2001', quantity: 90, unitPrice: 95.0, currency: 'USD' },
  { invoiceNumber: 'INV-TEST-2002', supplierName: 'Great Lakes Polymers LLC', poNumber: 'PO-TEST-2002', quantity: 250, unitPrice: 45.0, currency: 'USD' },
  { invoiceNumber: 'INV-TEST-2003', supplierName: 'Brightway Tooling Inc.', poNumber: 'PO-TEST-2003', quantity: 40, unitPrice: 320.0, currency: 'USD' },
  { invoiceNumber: 'INV-TEST-2004', supplierName: 'Northbridge Castings', poNumber: 'PO-TEST-2004', quantity: 600, unitPrice: 8.0, currency: 'USD' },
  { invoiceNumber: 'INV-TEST-2005', supplierName: 'Precision Parts GmbH', poNumber: 'PO-TEST-2005', quantity: 30, unitPrice: 540.0, currency: 'USD' },
];

async function main() {
  const sequelize = new Sequelize({
    ...sequelizeConfig,
    models: [PurchaseOrder, Invoice],
  });

  await sequelize.authenticate();
  await sequelize.sync();

  console.log('Seeding 2-way-matching test purchase orders...\n');
  for (const po of TEST_POS) {
    const lineTotal = po.quantity * po.unitPrice;
    const payload = {
      poNumber: po.poNumber,
      supplierCode: po.supplierCode,
      supplierName: po.supplierName,
      plantId: SEED_PLANT_ID,
      currency: po.currency,
      totalAmount: lineTotal,
      orderTotal: lineTotal,
      partNumberDescription: po.partNumberDescription,
      quantity: po.quantity,
      unitPrice: po.unitPrice,
      lineTotal,
      // Reset remaining to full + reopen the line so the set is re-testable.
      remainingQuantity: po.quantity,
      status: PurchaseOrderStatus.OPEN,
    };
    const existing = await PurchaseOrder.findOne({ where: { poNumber: po.poNumber } });
    if (existing) {
      await existing.update(payload);
      console.log(`~ Updated ${po.poNumber} - ${po.quantity} @ ${po.unitPrice} ${po.currency} (remaining reset to ${po.quantity})`);
    } else {
      await PurchaseOrder.create(payload as unknown as PurchaseOrder);
      console.log(`+ Created ${po.poNumber} - ${po.quantity} @ ${po.unitPrice} ${po.currency}`);
    }
  }

  console.log('\nSeeding 2-way-matching test invoices (PENDING_MATCH)...\n');
  for (const inv of TEST_INVOICES) {
    const total = inv.quantity * inv.unitPrice;
    const payload = {
      invoiceNumber: inv.invoiceNumber,
      supplierName: inv.supplierName,
      poNumber: inv.poNumber,
      totalAmount: total,
      quantity: inv.quantity,
      unitPrice: inv.unitPrice,
      currency: inv.currency,
      plantId: SEED_PLANT_ID,
      status: InvoiceStatus.PENDING_MATCH,
      // Clear any workflow state from a previous test run.
      poQuantityDeducted: null,
      rejectionReason: null,
      currentApproverId: null,
      approvalChain: null,
      approvalsCompleted: null,
      pendingApprovalSince: null,
      lastEscalatedAt: null,
      escalationLevel: 0,
    };
    const existing = await Invoice.findOne({ where: { invoiceNumber: inv.invoiceNumber } });
    if (existing) {
      await existing.update(payload);
      console.log(`~ Updated ${inv.invoiceNumber} -> ${inv.poNumber} (${inv.quantity} @ ${inv.unitPrice}, total ${total}) [PENDING_MATCH]`);
    } else {
      await Invoice.create(payload as unknown as Invoice);
      console.log(`+ Created ${inv.invoiceNumber} -> ${inv.poNumber} (${inv.quantity} @ ${inv.unitPrice}, total ${total}) [PENDING_MATCH]`);
    }
  }

  console.log('\nDone.');
  await sequelize.close();
}

main().catch((err) => {
  console.error('Test-data seed failed:', err);
  process.exit(1);
});
