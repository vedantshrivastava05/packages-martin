/* eslint-disable no-console */
import 'reflect-metadata';
import { Sequelize } from 'sequelize-typescript';
import { Invoice } from '../invoices/entities/invoice.entity';
import { AuditLog } from '../audit-logs/entities/audit-log.entity';
import { InvoiceStatus } from '../common/enums/invoice-status.enum';
import { sequelizeConfig } from './sequelize-config';

/**
 * One-off, idempotent repair: pull a stranded invoice out of the approval flow.
 *
 * Invoice 1012 was routed for approval to a Finance_Director user id that no
 * longer exists (the user row was replaced with a new UUID), so it is orphaned:
 * it shows under "Pending with other approvers" for everyone and can be neither
 * approved nor rejected via the UI (both gates require the live caller to match
 * the stored chain). This script walks it back to PENDING_REVIEW and clears the
 * approval-routing fields, writing an audit row.
 *
 * Idempotent: if the invoice is not in PENDING_APPROVAL the script is a no-op.
 *
 * Run with:
 *   npm run seed:remove-1012
 */
const INVOICE_NUMBER = '1012';

async function main() {
  const sequelize = new Sequelize({
    ...sequelizeConfig,
    models: [Invoice, AuditLog],
  });

  await sequelize.authenticate();

  await sequelize.transaction(async (tx) => {
    const invoice = await Invoice.findOne({
      where: { invoiceNumber: INVOICE_NUMBER },
      transaction: tx,
      lock: tx.LOCK.UPDATE,
    });

    if (!invoice) {
      console.log(`Invoice ${INVOICE_NUMBER} not found - nothing to do.`);
      return;
    }

    if (invoice.status !== InvoiceStatus.PENDING_APPROVAL) {
      console.log(
        `Invoice ${INVOICE_NUMBER} is in status ${invoice.status}, not PENDING_APPROVAL - already out of the approval flow. No-op.`,
      );
      return;
    }

    const previous = {
      status: invoice.status,
      currentApproverId: invoice.currentApproverId,
      approvalChain: invoice.approvalChain,
      approvalsCompleted: invoice.approvalsCompleted,
    };

    invoice.status = InvoiceStatus.PENDING_REVIEW;
    invoice.currentApproverId = null;
    invoice.approvalChain = null;
    invoice.approvalsCompleted = [];
    invoice.pendingApprovalSince = null;
    invoice.lastEscalatedAt = null;
    invoice.escalationLevel = 0;

    await invoice.save({ transaction: tx });

    await AuditLog.create(
      {
        actionType: 'INVOICE_STATE_TRANSITION',
        invoiceId: invoice.id,
        performedBy: null,
        oldValue: previous,
        newValue: {
          status: InvoiceStatus.PENDING_REVIEW,
          reason: 'Manually removed from approval flow (orphaned approver id).',
        },
        notes:
          'Admin repair: stranded invoice pulled out of approval - approver chain referenced a non-existent user.',
      } as unknown as AuditLog,
      { transaction: tx },
    );

    console.log(
      `Invoice ${INVOICE_NUMBER} (${invoice.id}) moved ${previous.status} -> PENDING_REVIEW; approver chain cleared.`,
    );
  });

  await sequelize.close();
}

main().catch((err) => {
  console.error('remove-invoice-1012 failed:', err);
  process.exit(1);
});
