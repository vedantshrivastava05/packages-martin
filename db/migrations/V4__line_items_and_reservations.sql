-- =============================================================================
-- Martinrea AP Phase 1 - Line items, reservations, OCR results (V4)
-- Backs Sequelize entities used by the zip seed scripts.
-- =============================================================================

-- Finance_Manager role (zip seeds use fm@ with this role)
INSERT INTO roles (name, description) VALUES
  ('Finance_Manager', 'Finance approver for WF-03 routing and escalation demos')
ON CONFLICT (name) DO NOTHING;

-- ----------------------------------------------------------------------------
-- Purchase order header extensions
-- ----------------------------------------------------------------------------
ALTER TABLE purchase_orders
  ADD COLUMN IF NOT EXISTS reserved_amount numeric(16,2),
  ADD COLUMN IF NOT EXISTS consumed_amount numeric(16,2);

-- ----------------------------------------------------------------------------
-- Purchase order lines
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS purchase_order_lines (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_order_id uuid NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  line_number       integer NOT NULL,
  item_code         varchar(120),
  description       varchar(500),
  order_quantity    numeric(14,3),
  reserved_quantity numeric(14,3),
  consumed_quantity numeric(14,3),
  unit_of_measure   varchar(20),
  unit_price        numeric(16,4),
  line_total        numeric(16,2),
  status            varchar(30) NOT NULL DEFAULT 'OPEN',
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (purchase_order_id, line_number)
);
CREATE INDEX IF NOT EXISTS idx_po_lines_po_id ON purchase_order_lines(purchase_order_id);

-- ----------------------------------------------------------------------------
-- Goods receipt header extensions
-- ----------------------------------------------------------------------------
ALTER TABLE goods_receipts
  ADD COLUMN IF NOT EXISTS purchase_order_id uuid REFERENCES purchase_orders(id),
  ADD COLUMN IF NOT EXISTS purchase_order_line_id uuid REFERENCES purchase_order_lines(id),
  ADD COLUMN IF NOT EXISTS po_line_number integer,
  ADD COLUMN IF NOT EXISTS accepted_quantity numeric(14,3),
  ADD COLUMN IF NOT EXISTS rejected_quantity numeric(14,3);

-- ----------------------------------------------------------------------------
-- Goods receipt lines
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS goods_receipt_lines (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  goods_receipt_id       uuid NOT NULL REFERENCES goods_receipts(id) ON DELETE CASCADE,
  purchase_order_line_id uuid REFERENCES purchase_order_lines(id),
  received_quantity      numeric(14,3),
  accepted_quantity      numeric(14,3),
  rejected_quantity      numeric(14,3),
  unit_price             numeric(16,4),
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_gr_lines_gr_id ON goods_receipt_lines(goods_receipt_id);

-- ----------------------------------------------------------------------------
-- Invoice line items (canonical line table; V1 invoice_lines is legacy)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS invoice_line_items (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id         uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  line_number        integer NOT NULL,
  description        varchar(500),
  sku_or_part_number varchar(120),
  quantity           numeric(14,3),
  unit_of_measure    varchar(20),
  unit_price         numeric(16,4),
  line_total         numeric(16,2),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (invoice_id, line_number)
);
CREATE INDEX IF NOT EXISTS idx_invoice_line_items_invoice_id ON invoice_line_items(invoice_id);

-- ----------------------------------------------------------------------------
-- Invoice PO line reservations
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS invoice_po_line_reservations (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id             uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  invoice_line_id        uuid REFERENCES invoice_line_items(id),
  purchase_order_id      uuid NOT NULL REFERENCES purchase_orders(id),
  purchase_order_line_id uuid REFERENCES purchase_order_lines(id),
  reserved_quantity      numeric(14,3),
  reserved_amount        numeric(16,2),
  status                 varchar(20) NOT NULL DEFAULT 'RESERVED',
  reserved_at            timestamptz,
  consumed_at            timestamptz,
  released_at            timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ipr_invoice_id ON invoice_po_line_reservations(invoice_id);
CREATE INDEX IF NOT EXISTS idx_ipr_po_id ON invoice_po_line_reservations(purchase_order_id);

-- ----------------------------------------------------------------------------
-- OCR results (one per invoice)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ocr_results (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id               uuid NOT NULL UNIQUE REFERENCES invoices(id) ON DELETE CASCADE,
  extraction_engine        varchar(120),
  model_version            varchar(120),
  raw_response             jsonb,
  extracted_invoice_number varchar(100),
  extracted_supplier_name  varchar(255),
  extracted_po_number      varchar(60),
  extracted_total_amount   numeric(16,2),
  extracted_tax_amount     numeric(16,2),
  extracted_invoice_date   date,
  extracted_line_items     jsonb,
  confidence_invoice_num   double precision,
  confidence_supplier      double precision,
  confidence_po_number     double precision,
  confidence_amount        double precision,
  overall_confidence       double precision,
  requires_human_review    boolean NOT NULL DEFAULT false,
  language_detected        varchar(10),
  document_type            varchar(40),
  human_verified           boolean NOT NULL DEFAULT false,
  human_verified_at        timestamptz,
  human_verified_by        uuid,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ocr_results_invoice_id ON ocr_results(invoice_id);
