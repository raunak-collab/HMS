BEGIN;

-- ============================================================
-- 1. Booking-level pricing overrides
-- Original rate_plan_snapshot remains untouched.
-- This column stores only the pricing override details.
-- ============================================================

ALTER TABLE bookings
ADD COLUMN IF NOT EXISTS pricing_override_snapshot JSONB;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'bookings_pricing_override_object_check'
      AND conrelid = 'bookings'::regclass
  ) THEN
    ALTER TABLE bookings
    ADD CONSTRAINT bookings_pricing_override_object_check
    CHECK (
      pricing_override_snapshot IS NULL
      OR jsonb_typeof(pricing_override_snapshot) = 'object'
    );
  END IF;
END $$;


-- ============================================================
-- 2. Additional charges attached to a booking
-- Examples:
-- Extra adult, extra child, early check-in, late checkout,
-- day use and custom charges.
-- ============================================================

CREATE TABLE IF NOT EXISTS booking_additional_charges (
  charge_id SERIAL PRIMARY KEY,

  booking_id INTEGER NOT NULL
    REFERENCES bookings(booking_id),

  charge_type VARCHAR(30) NOT NULL
    CHECK (
      charge_type IN (
        'ExtraAdult',
        'ExtraChild',
        'EarlyCheckIn',
        'LateCheckout',
        'DayUse',
        'Custom'
      )
    ),

  description VARCHAR(255) NOT NULL,

  charge_date DATE,

  quantity NUMERIC(10,2) NOT NULL DEFAULT 1
    CHECK (quantity > 0),

  unit_price NUMERIC(12,2) NOT NULL
    CHECK (unit_price >= 0),

  total_amount NUMERIC(12,2) NOT NULL
    CHECK (total_amount >= 0),

  charge_status VARCHAR(15) NOT NULL DEFAULT 'Active'
    CHECK (charge_status IN ('Active', 'Voided')),

  notes TEXT,

  created_by INTEGER,
  updated_by INTEGER,

  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT booking_additional_charges_total_check
    CHECK (
      total_amount = ROUND(quantity * unit_price, 2)
    )
);

CREATE INDEX IF NOT EXISTS idx_booking_additional_charges_booking
ON booking_additional_charges (booking_id);

CREATE INDEX IF NOT EXISTS idx_booking_additional_charges_status
ON booking_additional_charges (booking_id, charge_status);


-- ============================================================
-- 3. Pricing audit history
-- Records who changed pricing, what changed and why.
-- ============================================================

CREATE TABLE IF NOT EXISTS booking_pricing_audit (
  audit_id SERIAL PRIMARY KEY,

  booking_id INTEGER NOT NULL
    REFERENCES bookings(booking_id),

  action VARCHAR(30) NOT NULL
    CHECK (
      action IN (
        'RateOverride',
        'DiscountApplied',
        'DiscountUpdated',
        'AdditionalChargeAdded',
        'AdditionalChargeUpdated',
        'AdditionalChargeVoided',
        'PricingReset'
      )
    ),

  previous_data JSONB,
  new_data JSONB,

  reason TEXT NOT NULL,

  changed_by INTEGER,

  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT booking_pricing_audit_previous_object_check
    CHECK (
      previous_data IS NULL
      OR jsonb_typeof(previous_data) = 'object'
    ),

  CONSTRAINT booking_pricing_audit_new_object_check
    CHECK (
      new_data IS NULL
      OR jsonb_typeof(new_data) = 'object'
    )
);

CREATE INDEX IF NOT EXISTS idx_booking_pricing_audit_booking
ON booking_pricing_audit (booking_id, created_at DESC);


COMMIT;
