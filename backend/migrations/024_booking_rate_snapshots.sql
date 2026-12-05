
-- 024 Booking Rate Plan Snapshots
--
-- Stores the selected rate plan and its pricing terms at booking time.
-- Existing bookings remain unchanged and continue using room pricing.

ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS rate_plan_id INTEGER,
  ADD COLUMN IF NOT EXISTS rate_plan_snapshot JSONB;

-- Keep the rate plan reference within the same hotel.
-- If a rate plan is ever deleted, preserve the snapshot and clear only its ID.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'bookings_rate_plan_tenant_fkey'
      AND conrelid = 'bookings'::regclass
  ) THEN
    ALTER TABLE bookings
      ADD CONSTRAINT bookings_rate_plan_tenant_fkey
      FOREIGN KEY (hotel_id, rate_plan_id)
      REFERENCES rate_plans (hotel_id, rate_plan_id)
      ON DELETE SET NULL (rate_plan_id);
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_bookings_hotel_rate_plan
  ON bookings (hotel_id, rate_plan_id)
  WHERE rate_plan_id IS NOT NULL;
