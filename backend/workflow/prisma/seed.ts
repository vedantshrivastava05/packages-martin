/**
 * Prisma seed script.
 *
 * Populates the database with a deterministic set of demo rows that covers
 * every model in `prisma/schema.prisma` and most enum values for
 * `InvoiceStatus` and `AuditAction`.
 *
 * Idempotent: each row has a stable id (or a unique business key) and is
 * written via `upsert`, so this script can be re-run safely.
 *
 * Usage:
 *   npx prisma db seed
 *   (configured via the "prisma.seed" key in package.json)
 */

import {
  AuditAction,
  DocumentType,
  InvoiceStatus,
  Prisma,
  PrismaClient,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const ADMIN_USERNAME = process.env.ADMIN_USERNAME ?? 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'admin123';
const REVIEWER_USERNAME = 'reviewer';
const REVIEWER_PASSWORD = 'reviewer123';

const INVOICE_IDS = {
  completedHighConfidence: '11111111-1111-1111-1111-111111111111',
  completedAcmeCopy: '22222222-2222-2222-2222-222222222222',
  reviewLowConfidence: '33333333-3333-3333-3333-333333333333',
  duplicate: '44444444-4444-4444-4444-444444444444',
  rejected: '55555555-5555-5555-5555-555555555555',
  failed: '66666666-6666-6666-6666-666666666666',
} as const;

async function seedUsers(): Promise<void> {
  const adminHash = await bcrypt.hash(ADMIN_PASSWORD, 10);
  const reviewerHash = await bcrypt.hash(REVIEWER_PASSWORD, 10);

  await prisma.user.upsert({
    where: { username: ADMIN_USERNAME },
    update: { password: adminHash, role: 'admin' },
    create: { username: ADMIN_USERNAME, password: adminHash, role: 'admin' },
  });

  await prisma.user.upsert({
    where: { username: REVIEWER_USERNAME },
    update: { password: reviewerHash, role: 'reviewer' },
    create: { username: REVIEWER_USERNAME, password: reviewerHash, role: 'reviewer' },
  });

  console.log(`  users: ${ADMIN_USERNAME} (admin), ${REVIEWER_USERNAME} (reviewer)`);
}

interface SeedInvoice {
  id: string;
  status: InvoiceStatus;
  documentType: DocumentType;
  language: string | null;
  cfdiDetected: boolean;
  supplierName: string;
  invoiceNumber: string;
  invoiceDate: Date;
  poNumber?: string;
  currency: string;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  confidenceScore: number;
  requiresReview: boolean;
  reviewReason?: string | null;
  filePath: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  ocrRetryCount?: number;
  errorMessage?: string | null;
  rawOcrText?: string | null;
  lines?: Array<{
    description: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
}

const SEED_INVOICES: SeedInvoice[] = [
  {
    id: INVOICE_IDS.completedHighConfidence,
    status: InvoiceStatus.COMPLETED,
    documentType: DocumentType.INVOICE,
    language: 'ENGLISH',
    cfdiDetected: false,
    supplierName: 'Acme Industrial Supply',
    invoiceNumber: 'INV-2026-0001',
    invoiceDate: new Date('2026-05-01'),
    poNumber: 'PO-77821',
    currency: 'USD',
    subtotal: 1200.0,
    taxAmount: 96.0,
    totalAmount: 1296.0,
    confidenceScore: 94.5,
    requiresReview: false,
    filePath: 'uploads/processed/seed-acme-001.pdf',
    originalFilename: 'acme-invoice-may-2026.pdf',
    mimeType: 'application/pdf',
    fileSize: 184_320,
    rawOcrText: 'Acme Industrial Supply\nInvoice INV-2026-0001\n...',
    lines: [
      { description: 'Steel bracket, 50mm', quantity: 40, unitPrice: 12.5, lineTotal: 500.0 },
      { description: 'Hex bolt M10 (box of 100)', quantity: 10, unitPrice: 35.0, lineTotal: 350.0 },
      { description: 'Industrial adhesive, 1L', quantity: 5, unitPrice: 70.0, lineTotal: 350.0 },
    ],
  },
  {
    id: INVOICE_IDS.completedAcmeCopy,
    status: InvoiceStatus.COMPLETED,
    documentType: DocumentType.INVOICE,
    language: 'ENGLISH',
    cfdiDetected: false,
    supplierName: 'Globex Components Ltd.',
    invoiceNumber: 'GLX-9912',
    invoiceDate: new Date('2026-05-14'),
    poNumber: 'PO-77855',
    currency: 'EUR',
    subtotal: 845.5,
    taxAmount: 169.1,
    totalAmount: 1014.6,
    confidenceScore: 88.2,
    requiresReview: false,
    filePath: 'uploads/processed/seed-globex-002.pdf',
    originalFilename: 'globex-may.pdf',
    mimeType: 'application/pdf',
    fileSize: 92_810,
    lines: [
      { description: 'Capacitor 10uF (reel)', quantity: 2, unitPrice: 220.0, lineTotal: 440.0 },
      { description: 'Resistor pack assorted', quantity: 3, unitPrice: 135.16667, lineTotal: 405.5 },
    ],
  },
  {
    id: INVOICE_IDS.reviewLowConfidence,
    status: InvoiceStatus.PENDING_REVIEW,
    documentType: DocumentType.INVOICE,
    language: 'ENGLISH',
    cfdiDetected: false,
    supplierName: 'Pinnacle Logistics',
    invoiceNumber: 'PL-2026-0473',
    invoiceDate: new Date('2026-05-20'),
    currency: 'USD',
    subtotal: 540.0,
    taxAmount: 43.2,
    totalAmount: 583.2,
    confidenceScore: 62.4,
    requiresReview: true,
    reviewReason: 'Missing required fields: PO Number. Low OCR confidence detected.',
    filePath: 'uploads/review/seed-pinnacle-003.pdf',
    originalFilename: 'pinnacle-scan.pdf',
    mimeType: 'application/pdf',
    fileSize: 612_400,
    rawOcrText: '(scanned with noise — several fields uncertain)',
    lines: [
      { description: 'Freight charge - LTL', quantity: 1, unitPrice: 540.0, lineTotal: 540.0 },
    ],
  },
  {
    id: INVOICE_IDS.duplicate,
    status: InvoiceStatus.DUPLICATE_INVOICE,
    documentType: DocumentType.INVOICE,
    language: 'ENGLISH',
    cfdiDetected: false,
    supplierName: 'Acme Industrial Supply',
    invoiceNumber: 'INV-2026-0001',
    invoiceDate: new Date('2026-05-01'),
    poNumber: 'PO-77821',
    currency: 'USD',
    subtotal: 1200.0,
    taxAmount: 96.0,
    totalAmount: 1296.0,
    confidenceScore: 91.0,
    requiresReview: true,
    reviewReason: `Duplicate of invoice ${INVOICE_IDS.completedHighConfidence}`,
    filePath: 'uploads/review/seed-acme-001-dup.pdf',
    originalFilename: 'acme-may-resend.pdf',
    mimeType: 'application/pdf',
    fileSize: 184_990,
  },
  {
    id: INVOICE_IDS.rejected,
    status: InvoiceStatus.REJECTED,
    documentType: DocumentType.INVOICE,
    language: null,
    cfdiDetected: false,
    supplierName: 'Unknown',
    invoiceNumber: '',
    invoiceDate: new Date('2026-05-22'),
    currency: 'USD',
    subtotal: 0,
    taxAmount: 0,
    totalAmount: 0,
    confidenceScore: 0,
    requiresReview: false,
    filePath: 'uploads/rejected/seed-rejected-004.bin',
    originalFilename: 'totally-not-an-invoice.exe',
    mimeType: 'application/octet-stream',
    fileSize: 4_096,
    errorMessage: 'Unsupported MIME type "application/octet-stream"',
  },
  {
    id: INVOICE_IDS.failed,
    status: InvoiceStatus.FAILED,
    documentType: DocumentType.INVOICE,
    language: 'ENGLISH',
    cfdiDetected: false,
    supplierName: 'Vertex Engineering',
    invoiceNumber: 'VE-2026-118',
    invoiceDate: new Date('2026-05-18'),
    currency: 'USD',
    subtotal: 2_400.0,
    taxAmount: 192.0,
    totalAmount: 2_592.0,
    confidenceScore: 0,
    requiresReview: false,
    filePath: 'uploads/raw/seed-vertex-failed-005.pdf',
    originalFilename: 'vertex-may.pdf',
    mimeType: 'application/pdf',
    fileSize: 271_004,
    ocrRetryCount: 3,
    errorMessage: 'Exceeded max retries (3): OCR engine timed out',
  },
];

function toDecimal(n: number): Prisma.Decimal {
  return new Prisma.Decimal(n);
}

async function seedInvoices(): Promise<void> {
  for (const inv of SEED_INVOICES) {
    const data: Prisma.InvoiceUncheckedCreateInput = {
      id: inv.id,
      supplierName: inv.supplierName,
      invoiceNumber: inv.invoiceNumber,
      invoiceDate: inv.invoiceDate,
      poNumber: inv.poNumber ?? null,
      currency: inv.currency,
      subtotal: toDecimal(inv.subtotal),
      taxAmount: toDecimal(inv.taxAmount),
      totalAmount: toDecimal(inv.totalAmount),
      confidenceScore: inv.confidenceScore,
      requiresReview: inv.requiresReview,
      reviewReason: inv.reviewReason ?? null,
      status: inv.status,
      documentType: inv.documentType,
      language: inv.language,
      cfdiDetected: inv.cfdiDetected,
      filePath: inv.filePath,
      originalFilename: inv.originalFilename,
      mimeType: inv.mimeType,
      fileSize: inv.fileSize,
      rawOcrText: inv.rawOcrText ?? null,
      ocrRetryCount: inv.ocrRetryCount ?? 0,
      errorMessage: inv.errorMessage ?? null,
    };

    await prisma.$transaction(async (tx) => {
      await tx.invoice.upsert({
        where: { id: inv.id },
        update: data,
        create: data,
      });

      await tx.invoiceLine.deleteMany({ where: { invoiceId: inv.id } });
      if (inv.lines && inv.lines.length > 0) {
        await tx.invoiceLine.createMany({
          data: inv.lines.map((l) => ({
            invoiceId: inv.id,
            description: l.description,
            quantity: toDecimal(l.quantity),
            unitPrice: toDecimal(l.unitPrice),
            lineTotal: toDecimal(l.lineTotal),
          })),
        });
      }
    });
  }

  console.log(`  invoices: ${SEED_INVOICES.length} rows across ${new Set(SEED_INVOICES.map((i) => i.status)).size} statuses`);
}

interface SeedAuditLog {
  id: string;
  invoiceId: string | null;
  action: AuditAction;
  message: string;
  newValue?: Prisma.InputJsonValue;
  oldValue?: Prisma.InputJsonValue;
}

const SEED_AUDIT_LOGS: SeedAuditLog[] = [
  {
    id: 'aaaaaaaa-0001-0000-0000-000000000001',
    invoiceId: INVOICE_IDS.completedHighConfidence,
    action: AuditAction.FILE_UPLOADED,
    message: 'File uploaded to uploads/raw/seed-acme-001.pdf',
    newValue: { originalFilename: 'acme-invoice-may-2026.pdf', size: 184_320 },
  },
  {
    id: 'aaaaaaaa-0001-0000-0000-000000000002',
    invoiceId: INVOICE_IDS.completedHighConfidence,
    action: AuditAction.OCR_STARTED,
    message: 'OCR started (attempt 1)',
  },
  {
    id: 'aaaaaaaa-0001-0000-0000-000000000003',
    invoiceId: INVOICE_IDS.completedHighConfidence,
    action: AuditAction.OCR_COMPLETED,
    message: 'OCR completed with confidence 94.5',
    newValue: { confidence_score: 94.5, status: 'COMPLETED' },
  },
  {
    id: 'aaaaaaaa-0001-0000-0000-000000000004',
    invoiceId: INVOICE_IDS.completedHighConfidence,
    action: AuditAction.MOVED_TO_PROCESSED,
    message: 'File moved to processed',
    newValue: { filePath: 'uploads/processed/seed-acme-001.pdf' },
  },
  {
    id: 'aaaaaaaa-0003-0000-0000-000000000001',
    invoiceId: INVOICE_IDS.reviewLowConfidence,
    action: AuditAction.MOVED_TO_REVIEW,
    message: 'Low-confidence invoice routed to review queue',
    newValue: { filePath: 'uploads/review/seed-pinnacle-003.pdf', confidence_score: 62.4 },
  },
  {
    id: 'aaaaaaaa-0004-0000-0000-000000000001',
    invoiceId: INVOICE_IDS.duplicate,
    action: AuditAction.DUPLICATE_DETECTED,
    message: `Duplicate of invoice ${INVOICE_IDS.completedHighConfidence}`,
    newValue: { duplicateOfInvoiceId: INVOICE_IDS.completedHighConfidence },
  },
  {
    id: 'aaaaaaaa-0005-0000-0000-000000000001',
    invoiceId: INVOICE_IDS.rejected,
    action: AuditAction.FILE_REJECTED,
    message: 'File rejected: Unsupported MIME type "application/octet-stream"',
    newValue: { originalFilename: 'totally-not-an-invoice.exe', size: 4_096 },
  },
  {
    id: 'aaaaaaaa-0006-0000-0000-000000000001',
    invoiceId: INVOICE_IDS.failed,
    action: AuditAction.OCR_FAILED,
    message: 'OCR attempt 3 failed: OCR engine timed out',
  },
  {
    id: 'aaaaaaaa-0006-0000-0000-000000000002',
    invoiceId: INVOICE_IDS.failed,
    action: AuditAction.OCR_RETRIED,
    message: 'Manual OCR retry requested',
  },
  {
    id: 'aaaaaaaa-0006-0000-0000-000000000003',
    invoiceId: INVOICE_IDS.failed,
    action: AuditAction.STATUS_CHANGED,
    message: 'Exceeded max retries (3)',
    oldValue: { status: 'OCR_PROCESSING' },
    newValue: { status: 'FAILED' },
  },
  {
    id: 'aaaaaaaa-0001-0000-0000-000000000005',
    invoiceId: INVOICE_IDS.completedHighConfidence,
    action: AuditAction.MANUAL_UPDATE,
    message: 'Supplier name normalized by reviewer',
    oldValue: { supplierName: 'ACME INDUSTRIAL SUPPLY' },
    newValue: { supplierName: 'Acme Industrial Supply' },
  },
];

async function seedAuditLogs(): Promise<void> {
  for (const log of SEED_AUDIT_LOGS) {
    await prisma.auditLog.upsert({
      where: { id: log.id },
      update: {
        invoiceId: log.invoiceId,
        action: log.action,
        message: log.message,
        oldValue: log.oldValue ?? Prisma.JsonNull,
        newValue: log.newValue ?? Prisma.JsonNull,
      },
      create: {
        id: log.id,
        invoiceId: log.invoiceId,
        action: log.action,
        message: log.message,
        oldValue: log.oldValue ?? Prisma.JsonNull,
        newValue: log.newValue ?? Prisma.JsonNull,
      },
    });
  }

  console.log(`  audit logs: ${SEED_AUDIT_LOGS.length} rows across ${new Set(SEED_AUDIT_LOGS.map((l) => l.action)).size} actions`);
}

async function main(): Promise<void> {
  console.log('Seeding database...');
  await seedUsers();
  await seedInvoices();
  await seedAuditLogs();
  console.log('Done.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
