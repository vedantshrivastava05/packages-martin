/* eslint-disable no-console */
import 'reflect-metadata';
import { Sequelize } from 'sequelize-typescript';
import { RolePermission } from '../roles/entities/role-permission.entity';
import { Role } from '../common/enums/role.enum';
import { sequelizeConfig } from './sequelize-config';

/**
 * RBAC permission matrix per PRD Section 4.7.
 *
 * Permissions follow the pattern RESOURCE:ACTION.
 * This seed defines the Phase 1 baseline; rows can be toggled (isActive)
 * or extended without code changes.
 */
const rolePermissions: Array<{ role: Role; permission: string; description: string; createdAt: string }> = [
  // ── AP_Clerk ─────────────────────────────────────────────────────────────
  {
    role: Role.AP_CLERK,
    permission: 'invoice:create',
    description: 'Create new invoice records',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    role: Role.AP_CLERK,
    permission: 'invoice:view',
    description: 'View invoice details and status',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    role: Role.AP_CLERK,
    permission: 'invoice:edit',
    description: 'Edit invoices in PENDING_REVIEW state',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    role: Role.AP_CLERK,
    permission: 'invoice:submit',
    description: 'Submit invoice for 3-way match',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    role: Role.AP_CLERK,
    permission: 'supplier:view',
    description: 'Look up supplier master data',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    role: Role.AP_CLERK,
    permission: 'purchase_order:view',
    description: 'View PO details for matching',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    role: Role.AP_CLERK,
    permission: 'goods_receipt:view',
    description: 'View GR details for matching',
    createdAt: '2026-01-01T00:00:00.000Z',
  },

  // ── Plant_Manager ────────────────────────────────────────────────────────
  {
    role: Role.PLANT_MANAGER,
    permission: 'invoice:view',
    description: 'View invoices assigned to their plant',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    role: Role.PLANT_MANAGER,
    permission: 'invoice:approve',
    description: 'Approve invoices up to $50,000',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    role: Role.PLANT_MANAGER,
    permission: 'invoice:reject',
    description: 'Reject invoices with reason',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    role: Role.PLANT_MANAGER,
    permission: 'supplier:view',
    description: 'Look up supplier master data',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    role: Role.PLANT_MANAGER,
    permission: 'purchase_order:view',
    description: 'View PO details for their plant',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    role: Role.PLANT_MANAGER,
    permission: 'goods_receipt:view',
    description: 'View GR details for their plant',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    role: Role.PLANT_MANAGER,
    permission: 'report:view_plant',
    description: 'View plant-level AP reports and dashboards',
    createdAt: '2026-01-01T00:00:00.000Z',
  },

  // ── Finance_Manager ──────────────────────────────────────────────────────
  {
    role: Role.FINANCE_MANAGER,
    permission: 'invoice:view',
    description: 'View all invoices across all plants',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    role: Role.FINANCE_MANAGER,
    permission: 'invoice:approve',
    description: 'Approve invoices of any amount',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    role: Role.FINANCE_MANAGER,
    permission: 'invoice:reject',
    description: 'Reject invoices with reason',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    role: Role.FINANCE_MANAGER,
    permission: 'invoice:delete',
    description: 'Soft-delete invoices (restricted operation)',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    role: Role.FINANCE_MANAGER,
    permission: 'supplier:view',
    description: 'View and manage supplier master data',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    role: Role.FINANCE_MANAGER,
    permission: 'supplier:edit',
    description: 'Edit supplier payment terms and details',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    role: Role.FINANCE_MANAGER,
    permission: 'purchase_order:view',
    description: 'View all POs',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    role: Role.FINANCE_MANAGER,
    permission: 'goods_receipt:view',
    description: 'View all GRs',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    role: Role.FINANCE_MANAGER,
    permission: 'report:view_all',
    description: 'View company-wide AP reports and dashboards',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    role: Role.FINANCE_MANAGER,
    permission: 'report:export',
    description: 'Export AP reports to CSV/Excel',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    role: Role.FINANCE_MANAGER,
    permission: 'rules_engine:view',
    description: 'View approval routing rules',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    role: Role.FINANCE_MANAGER,
    permission: 'rules_engine:edit',
    description: 'Update approval routing thresholds',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    role: Role.FINANCE_MANAGER,
    permission: 'audit_log:view',
    description: 'View full audit trail',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

async function main() {
  const sequelize = new Sequelize({
    ...sequelizeConfig,
    models: [RolePermission],
  });

  await sequelize.authenticate();
  await sequelize.sync();

  console.log('Seeding role permissions...\n');
  let created = 0;
  let updated = 0;

  for (const rp of rolePermissions) {
    const existing = await RolePermission.findOne({
      where: { role: rp.role, permission: rp.permission },
    });
    if (existing) {
      await existing.update({ description: rp.description, isActive: true });
      console.log(`  ~ Updated [${rp.role}] ${rp.permission}`);
      updated++;
      continue;
    }
    await RolePermission.create({ ...rp, isActive: true } as RolePermission);
    console.log(`  + Created [${rp.role}] ${rp.permission}`);
    created++;
  }

  console.log(`\nDone. Created ${created}, updated ${updated}.`);
  await sequelize.close();
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
