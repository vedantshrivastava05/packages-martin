-- =============================================================================
-- PRD DAT-04: the OCR pipeline's audit_logs table (ocr schema) must be
-- append-only, matching the guarantee already enforced on public.audit_logs
-- (db/migrations/V2). UPDATE/DELETE raise an exception at the database level so
-- the audit trail is tamper-evident regardless of which service writes to it.
--
-- Runs in the `ocr` schema (Prisma sets the schema search_path), so the
-- unqualified "audit_logs" resolves to ocr.audit_logs.
-- =============================================================================

CREATE OR REPLACE FUNCTION ocr_audit_logs_no_mutate()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only: % is not permitted', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ocr_audit_logs_block_update ON "audit_logs";
CREATE TRIGGER trg_ocr_audit_logs_block_update
  BEFORE UPDATE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION ocr_audit_logs_no_mutate();

DROP TRIGGER IF EXISTS trg_ocr_audit_logs_block_delete ON "audit_logs";
CREATE TRIGGER trg_ocr_audit_logs_block_delete
  BEFORE DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION ocr_audit_logs_no_mutate();
