BEGIN;

-- ============================================================
-- 1. Reservation Groups
-- One group can contain multiple independent bookings.
-- ============================================================

CREATE TABLE IF NOT EXISTS reservation_groups (
  reservation_group_id SERIAL PRIMARY KEY,

  hotel_id INTEGER NOT NULL,

  group_reference VARCHAR(40) NOT NULL,

  guest_id INTEGER NOT NULL,

  check_in DATE NOT NULL,
  check_out DATE NOT NULL,

  source VARCHAR(20) NOT NULL DEFAULT 'WalkIn'
    CHECK (
      source IN (
        'WalkIn',
        'Phone',
        'Website',
        'BookingCom',
        'Expedia',
        'Other'
      )
    ),

  created_by INTEGER,

  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT reservation_groups_dates_check
    CHECK (check_out > check_in),

  CONSTRAINT reservation_groups_hotel_reference_unique
    UNIQUE (hotel_id, group_reference),

  -- Required for tenant-scoped composite FK from bookings.
  CONSTRAINT reservation_groups_hotel_group_unique
    UNIQUE (hotel_id, reservation_group_id)
);


-- ============================================================
-- 2. Link existing bookings to a reservation group.
-- NULL means an existing/independent single-room reservation.
-- ============================================================

ALTER TABLE bookings
ADD COLUMN IF NOT EXISTS reservation_group_id INTEGER;


-- ============================================================
-- 3. Tenant-safe relationship.
-- A booking can only reference a group belonging to its hotel.
-- ============================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'bookings_reservation_group_tenant_fk'
      AND conrelid = 'bookings'::regclass
  ) THEN
    ALTER TABLE bookings
    ADD CONSTRAINT bookings_reservation_group_tenant_fk
    FOREIGN KEY (hotel_id, reservation_group_id)
    REFERENCES reservation_groups (
      hotel_id,
      reservation_group_id
    )
    ON UPDATE CASCADE
    ON DELETE RESTRICT;
  END IF;
END $$;


-- ============================================================
-- 4. Indexes
-- ============================================================

CREATE INDEX IF NOT EXISTS idx_bookings_reservation_group
ON bookings (hotel_id, reservation_group_id)
WHERE reservation_group_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_reservation_groups_guest
ON reservation_groups (hotel_id, guest_id);

CREATE INDEX IF NOT EXISTS idx_reservation_groups_dates
ON reservation_groups (hotel_id, check_in, check_out);


COMMIT;
