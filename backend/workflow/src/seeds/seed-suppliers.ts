/* eslint-disable no-console */
import 'reflect-metadata';
import { Sequelize } from 'sequelize-typescript';
import {
  Supplier,
  SupplierStatus,
  SupplierType,
} from '../suppliers/entities/supplier.entity';
import { sequelizeConfig } from './sequelize-config';

const sampleSuppliers = [
  {
    supplierCode: 'SUP-001',
    name: 'Acme Steel Co.',
    legalName: 'Acme Steel Corporation',
    supplierType: SupplierType.MANUFACTURER,
    status: SupplierStatus.ACTIVE,
    taxId: '12-3456789',
    email: 'ap@acmesteel.com',
    phone: '+1-313-555-0101',
    address: '4500 Industrial Pkwy, Detroit, MI 48201, USA',
    currency: 'USD',
    countryCode: 'US',
    paymentTermsDays: 30,
    creditLimit: 250_000.0,
    bankDetails: { bank: 'JPMorgan Chase', accountNumber: '****4521', routingNumber: '021000021', swift: 'CHASUS33' },
  },
  {
    supplierCode: 'SUP-002',
    name: 'Northbridge Castings',
    legalName: 'Northbridge Castings Ltd.',
    supplierType: SupplierType.MANUFACTURER,
    status: SupplierStatus.ACTIVE,
    taxId: '98-7654321',
    email: 'invoices@northbridgecastings.com',
    phone: '+1-416-555-0202',
    address: '210 Foundry Rd, Windsor, ON N9A 6J3, Canada',
    currency: 'USD',
    countryCode: 'CA',
    paymentTermsDays: 45,
    creditLimit: 180_000.0,
    bankDetails: { bank: 'Royal Bank of Canada', accountNumber: '****8834', swift: 'ROYCCAT2' },
  },
  {
    supplierCode: 'SUP-MX-003',
    name: 'Industrias Saltillo S.A.',
    legalName: 'Industrias Saltillo S.A. de C.V.',
    supplierType: SupplierType.MANUFACTURER,
    status: SupplierStatus.ACTIVE,
    taxId: 'ISA-930412-AB7',
    email: 'cuentas@industrias-saltillo.com.mx',
    phone: '+52-844-555-0303',
    address: 'Blvd. Isidro López Zertuche 2900, Saltillo, COAH 25070, MX',
    currency: 'MXN',
    countryCode: 'MX',
    paymentTermsDays: 30,
    creditLimit: 500_000.0,
    bankDetails: { bank: 'BBVA México', accountNumber: '****2210', clabe: '012580001234567890' },
  },
  {
    supplierCode: 'SUP-004',
    name: 'Brightway Tooling Inc.',
    legalName: 'Brightway Tooling Incorporated',
    supplierType: SupplierType.SERVICE_PROVIDER,
    status: SupplierStatus.ACTIVE,
    taxId: '55-1122334',
    email: 'billing@brightwaytooling.com',
    phone: '+1-248-555-0404',
    address: '1800 Automation Dr, Auburn Hills, MI 48326, USA',
    currency: 'USD',
    countryCode: 'US',
    paymentTermsDays: 60,
    creditLimit: 100_000.0,
    bankDetails: { bank: 'Bank of America', accountNumber: '****7703', routingNumber: '026009593', swift: 'BOFAUS3N' },
  },
  {
    supplierCode: 'SUP-005',
    name: 'Precision Parts GmbH',
    legalName: 'Precision Parts Gesellschaft mit beschränkter Haftung',
    supplierType: SupplierType.MANUFACTURER,
    status: SupplierStatus.ACTIVE,
    taxId: 'DE-293847561',
    email: 'rechnungen@precisionparts.de',
    phone: '+49-711-555-0505',
    address: 'Industriestrasse 42, 70565 Stuttgart, Germany',
    currency: 'EUR',
    countryCode: 'DE',
    paymentTermsDays: 45,
    creditLimit: 150_000.0,
    bankDetails: { bank: 'Deutsche Bank', iban: 'DE44500105175407324931', swift: 'DEUTDEDB' },
  },
  {
    supplierCode: 'SUP-006',
    name: 'Great Lakes Polymers LLC',
    legalName: 'Great Lakes Polymers Limited Liability Company',
    supplierType: SupplierType.DISTRIBUTOR,
    status: SupplierStatus.ACTIVE,
    taxId: '77-3344556',
    email: 'ap@greatlakespolymers.com',
    phone: '+1-440-555-0606',
    address: '900 Resin Way, Cleveland, OH 44101, USA',
    currency: 'USD',
    countryCode: 'US',
    paymentTermsDays: 30,
    creditLimit: 75_000.0,
    bankDetails: { bank: 'PNC Bank', accountNumber: '****3392', routingNumber: '041000124', swift: 'PNCCUS33' },
  },
];

async function main() {
  const sequelize = new Sequelize({
    ...sequelizeConfig,
    models: [Supplier],
  });

  await sequelize.authenticate();
  await sequelize.sync();

  console.log('Seeding suppliers...\n');
  for (const sup of sampleSuppliers) {
    const existing = await Supplier.findOne({
      where: { supplierCode: sup.supplierCode },
    });
    if (existing) {
      await existing.update(sup);
      console.log(`~ Updated ${sup.supplierCode} - ${sup.name}`);
      continue;
    }
    const created = await Supplier.create({ ...sup, isActive: true } as Supplier);
    console.log(
      `+ Created ${created.supplierCode} - ${created.name} (${created.countryCode}, ${created.currency})`,
    );
  }

  console.log('\nDone.');
  await sequelize.close();
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
