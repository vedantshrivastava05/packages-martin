/* eslint-disable no-console */
import 'reflect-metadata';
import { Sequelize } from 'sequelize-typescript';
import * as bcrypt from 'bcryptjs';
import { User } from '../users/entities/user.entity';
import { AuditLog } from '../audit-logs/entities/audit-log.entity';
import { Invoice } from '../invoices/entities/invoice.entity';
import { ApprovalRule } from '../rules-engine/entities/approval-rule.entity';
import { Role } from '../common/enums/role.enum';
import { sequelizeConfig } from './sequelize-config';

/**
 * Demo user hierarchy for WF-01..WF-05 local testing:
 *
 *   Finance_Manager (fm@)
 *      ^
 *      | manager
 *   Plant_Manager   (pm@   - PLT-001)
 *   Plant_Manager   (pm2@  - PLT-002)
 *      ^
 *      | manager
 *   AP_Clerk        (clerk@ - PLT-001)
 *
 * This shape exercises:
 *   - WF-03 multi-step approval routing (PM -> Finance_Manager)
 *   - WF-05 escalation chain (approver -> their manager)
 */
async function main() {
  const sequelize = new Sequelize({
    ...sequelizeConfig,
    models: [User, AuditLog, Invoice, ApprovalRule],
  });

  await sequelize.authenticate();
  await sequelize.sync();

  async function upsert(email: string, fields: Partial<User>) {
    const existing = await User.findOne({ where: { email } });
    if (existing) {
      await existing.update(fields);
      console.log(`~ Updated ${email} (${fields.role})`);
      return existing;
    }
    const created = await User.create({ email, ...fields } as User);
    console.log(`+ Created ${email} (${fields.role})`);
    return created;
  }

  const passwordHash = await bcrypt.hash('Password123!', 12);

  // Order matters - create top of hierarchy first so manager_id refs resolve.
  const fm = await upsert('fm@martinrea.dev', {
    fullName: 'Demo Finance Manager',
    passwordHash,
    role: Role.FINANCE_MANAGER,
    plantId: null,
    managerId: null,
    isActive: true,
    createdAt: new Date('2026-01-01T08:00:00.000Z'),
    deletedAt: null,
  });
  const pm = await upsert('pm@martinrea.dev', {
    fullName: 'Demo Plant Manager (PLT-001)',
    passwordHash,
    role: Role.PLANT_MANAGER,
    plantId: 'PLT-001',
    managerId: fm.id,
    isActive: true,
    createdAt: new Date('2026-01-01T08:05:00.000Z'),
    deletedAt: null,
  });
  await upsert('pm2@martinrea.dev', {
    fullName: 'Demo Plant Manager (PLT-002)',
    passwordHash,
    role: Role.PLANT_MANAGER,
    plantId: 'PLT-002',
    managerId: fm.id,
    isActive: true,
    createdAt: new Date('2026-01-01T08:10:00.000Z'),
    deletedAt: null,
  });
  await upsert('clerk@martinrea.dev', {
    fullName: 'Demo AP Clerk',
    passwordHash,
    role: Role.AP_CLERK,
    plantId: 'PLT-001',
    managerId: pm.id,
    isActive: true,
    createdAt: new Date('2026-01-01T08:15:00.000Z'),
    deletedAt: null,
  });

  console.log('\nAll users seeded. Default password: Password123!');
  await sequelize.close();
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
