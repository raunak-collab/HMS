BEGIN;

ALTER TABLE reservation_groups
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS cancellation_source VARCHAR(20),
  ADD COLUMN IF NOT EXISTS cancellation_reason VARCHAR(500),
  ADD COLUMN IF NOT EXISTS cancellation_refund_eligible BOOLEAN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'reservation_groups_cancellation_source_check'
      AND conrelid = 'reservation_groups'::regclass
  ) THEN
    ALTER TABLE reservation_groups
      ADD CONSTRAINT reservation_groups_cancellation_source_check
      CHECK (
        cancellation_source IS NULL
        OR cancellation_source IN ('Website', 'FrontDesk', 'System')
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_reservation_groups_cancelled
  ON reservation_groups (hotel_id, cancelled_at)
  WHERE cancelled_at IS NOT NULL;

COMMIT;
