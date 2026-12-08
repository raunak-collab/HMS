-- 025_invoice_charge_snapshots.sql
-- Freeze invoice component amounts at generation time.
-- Existing invoices remain NULL and retain legacy fallback behavior.

ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS room_charge DECIMAL(10,2),
  ADD COLUMN IF NOT EXISTS food_charge DECIMAL(10,2),
  ADD COLUMN IF NOT EXISTS additional_charge DECIMAL(10,2),
  ADD COLUMN IF NOT EXISTS charge_breakdown JSONB;

ALTER TABLE invoices
  ADD CONSTRAINT invoices_charge_components_non_negative
  CHECK (
    (room_charge IS NULL OR room_charge >= 0)
    AND (food_charge IS NULL OR food_charge >= 0)
    AND (additional_charge IS NULL OR additional_charge >= 0)
  );

ALTER TABLE invoices
  ADD CONSTRAINT invoices_charge_components_total_check
  CHECK (
    (
      room_charge IS NULL
      AND food_charge IS NULL
      AND additional_charge IS NULL
    )
    OR
    (
      room_charge IS NOT NULL
      AND food_charge IS NOT NULL
      AND additional_charge IS NOT NULL
      AND subtotal = room_charge + food_charge + additional_charge
    )
  );

ALTER TABLE invoices
  ADD CONSTRAINT invoices_charge_breakdown_object_check
  CHECK (
    charge_breakdown IS NULL
    OR jsonb_typeof(charge_breakdown) = 'object'
  );
