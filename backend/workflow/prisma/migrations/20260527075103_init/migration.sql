-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('UPLOADED', 'QUEUED', 'OCR_PROCESSING', 'OCR_COMPLETED', 'REVIEW_QUEUE', 'DUPLICATE_INVOICE', 'REJECTED', 'FAILED');

-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('FILE_UPLOADED', 'FILE_REJECTED', 'OCR_STARTED', 'OCR_COMPLETED', 'OCR_FAILED', 'OCR_RETRIED', 'MOVED_TO_REVIEW', 'MOVED_TO_PROCESSED', 'DUPLICATE_DETECTED', 'STATUS_CHANGED', 'MANUAL_UPDATE');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'user',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" TEXT NOT NULL,
    "supplier_name" TEXT,
    "invoice_number" TEXT,
    "invoice_date" TIMESTAMP(3),
    "po_number" TEXT,
    "currency" TEXT DEFAULT 'USD',
    "subtotal" DECIMAL(14,2),
    "tax_amount" DECIMAL(14,2),
    "total_amount" DECIMAL(14,2),
    "confidence_score" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "requires_review" BOOLEAN NOT NULL DEFAULT false,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'UPLOADED',
    "file_path" TEXT NOT NULL,
    "original_filename" TEXT,
    "mime_type" TEXT,
    "file_size" INTEGER,
    "raw_ocr_text" TEXT,
    "ocr_retry_count" INTEGER NOT NULL DEFAULT 0,
    "error_message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_lines" (
    "id" TEXT NOT NULL,
    "invoice_id" TEXT NOT NULL,
    "description" TEXT,
    "quantity" DECIMAL(14,4),
    "unit_price" DECIMAL(14,4),
    "line_total" DECIMAL(14,2),

    CONSTRAINT "invoice_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "invoice_id" TEXT,
    "action" "AuditAction" NOT NULL,
    "old_value" JSONB,
    "new_value" JSONB,
    "message" TEXT,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");

-- CreateIndex
CREATE INDEX "invoices_supplier_name_invoice_number_total_amount_idx" ON "invoices"("supplier_name", "invoice_number", "total_amount");

-- CreateIndex
CREATE INDEX "invoices_status_idx" ON "invoices"("status");

-- CreateIndex
CREATE INDEX "invoices_requires_review_idx" ON "invoices"("requires_review");

-- CreateIndex
CREATE INDEX "invoice_lines_invoice_id_idx" ON "invoice_lines"("invoice_id");

-- CreateIndex
CREATE INDEX "audit_logs_invoice_id_idx" ON "audit_logs"("invoice_id");

-- CreateIndex
CREATE INDEX "audit_logs_action_idx" ON "audit_logs"("action");

-- CreateIndex
CREATE INDEX "audit_logs_timestamp_idx" ON "audit_logs"("timestamp");

-- AddForeignKey
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;
