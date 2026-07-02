-- =============================================================================
-- Martinrea AP Phase 1 - PO line remaining qty/amount for 2-way line matching
-- =============================================================================

ALTER TABLE purchase_order_lines
  ADD COLUMN IF NOT EXISTS remaining_quantity numeric(14,3),
  ADD COLUMN IF NOT EXISTS remaining_amount numeric(16,2);

UPDATE purchase_order_lines SET
  remaining_quantity = COALESCE(
    remaining_quantity,
    GREATEST(0, COALESCE(order_quantity, 0) - COALESCE(consumed_quantity, 0))
  ),
  remaining_amount = COALESCE(
    remaining_amount,
    GREATEST(
      0,
      COALESCE(line_total, 0)
        - COALESCE(consumed_quantity, 0) * COALESCE(unit_price, 0)
    )
  )
WHERE remaining_quantity IS NULL OR remaining_amount IS NULL;
