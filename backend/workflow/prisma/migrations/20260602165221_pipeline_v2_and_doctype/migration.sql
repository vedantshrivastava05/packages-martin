-- =============================================================================
-- Migration: pipeline_v2_and_doctype
-- =============================================================================
-- Changes:
--   1. InvoiceStatus enum:
--      - Rename UPLOADED -> RECEIVED
--      - Rename OCR_COMPLETED -> COMPLETED
--      - Rename REVIEW_QUEUE -> PENDING_REVIEW
--      - Drop QUEUED (any rows are remapped to RECEIVED)
--      - Add PENDING_MATCH (reserved for future 3-way match feature)
--   2. AuditAction enum: ADD UPLOAD, REVIEW_REQUIRED, INVOICE_UPDATED,
--      INVOICE_DELETED (existing values preserved for historical rows)
--   3. New DocumentType enum (INVOICE, CFDI, RECEIPT, PURCHASE_ORDER)
--   4. New columns on invoices: document_type, language, cfdi_detected,
--      review_reason
--   5. New indexes: (supplier_name, invoice_number) for the v2 duplicate rule;
--      (document_type) for filtering.
--
-- Strategy notes:
--   PostgreSQL does NOT support DROP VALUE on an existing enum type, so the
--   removal of QUEUED uses the type-swap pattern: rename the existing type
--   aside, create the new type with the final value set, ALTER the column
--   with an explicit USING cast that maps every old value to a new one, then
--   drop the old type. This is the canonical PG idiom for enum value removal.
-- =============================================================================


-- ----------------------------------------------------------------------------
-- 1. InvoiceStatus rename + drop QUEUED + add PENDING_MATCH (type swap)
-- ----------------------------------------------------------------------------

ALTER TYPE "InvoiceStatus" RENAME TO "InvoiceStatus_old";

CREATE TYPE "InvoiceStatus" AS ENUM (
  'RECEIVED',
  'OCR_PROCESSING',
  'PENDING_REVIEW',
  'PENDING_MATCH',
  'COMPLETED',
  'FAILED',
  'REJECTED',
  'DUPLICATE_INVOICE'
);

ALTER TABLE "invoices"
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "InvoiceStatus"
    USING (
      CASE "status"::text
        WHEN 'UPLOADED'       THEN 'RECEIVED'
        WHEN 'QUEUED'         THEN 'RECEIVED'
        WHEN 'OCR_PROCESSING' THEN 'OCR_PROCESSING'
        WHEN 'OCR_COMPLETED'  THEN 'COMPLETED'
        WHEN 'REVIEW_QUEUE'   THEN 'PENDING_REVIEW'
        WHEN 'DUPLICATE_INVOICE' THEN 'DUPLICATE_INVOICE'
        WHEN 'REJECTED'       THEN 'REJECTED'
        WHEN 'FAILED'         THEN 'FAILED'
      END
    )::"InvoiceStatus",
  ALTER COLUMN "status" SET DEFAULT 'RECEIVED'::"InvoiceStatus";

DROP TYPE "InvoiceStatus_old";


-- ----------------------------------------------------------------------------
-- 2. AuditAction: add 4 new values (existing values preserved)
-- ----------------------------------------------------------------------------

ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'UPLOAD';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'REVIEW_REQUIRED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'INVOICE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'INVOICE_DELETED';


-- ----------------------------------------------------------------------------
-- 3. New DocumentType enum
-- ----------------------------------------------------------------------------

CREATE TYPE "DocumentType" AS ENUM (
  'INVOICE',
  'CFDI',
  'RECEIPT',
  'PURCHASE_ORDER'
);


-- ----------------------------------------------------------------------------
-- 4. New columns on invoices
-- ----------------------------------------------------------------------------

ALTER TABLE "invoices"
  ADD COLUMN "document_type"  "DocumentType" NOT NULL DEFAULT 'INVOICE',
  ADD COLUMN "language"       TEXT,
  ADD COLUMN "cfdi_detected"  BOOLEAN        NOT NULL DEFAULT false,
  ADD COLUMN "review_reason"  TEXT;


-- ----------------------------------------------------------------------------
-- 5. New indexes
-- ----------------------------------------------------------------------------

CREATE INDEX "invoices_supplier_name_invoice_number_idx"
  ON "invoices" ("supplier_name", "invoice_number");

CREATE INDEX "invoices_document_type_idx"
  ON "invoices" ("document_type");
