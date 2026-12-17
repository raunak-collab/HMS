BEGIN;

-- Independent single-room bookings need a source of their own.
-- Multi-room bookings continue to use reservation_groups.source (canonical).
ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS source VARCHAR(20);

-- Existing single-room rows have no reliable channel history. Keep them
-- explicitly classified as Other instead of assuming they were WalkIn.
UPDATE bookings
   SET source = 'Other'
 WHERE source IS NULL
   AND reservation_group_id IS NULL;

-- Group child rows intentionally keep source NULL; their source is read from
-- the tenant-scoped reservation_groups row.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conname = 'bookings_source_check'
       AND conrelid = 'bookings'::regclass
  ) THEN
    ALTER TABLE bookings
      ADD CONSTRAINT bookings_source_check
      CHECK (
        source IS NULL
        OR source IN ('WalkIn', 'Phone', 'Website', 'BookingCom', 'Expedia', 'Other')
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_bookings_hotel_source
  ON bookings (hotel_id, source)
  WHERE reservation_group_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_reservation_groups_hotel_source
  ON reservation_groups (hotel_id, source);

COMMIT;
