BEGIN;

-- Hotel-level public booking configuration.
ALTER TABLE hotels
  ADD COLUMN public_booking_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN public_confirmation_mode VARCHAR(20) NOT NULL DEFAULT 'Instant'
    CHECK (public_confirmation_mode IN ('Instant', 'Manual')),
  ADD COLUMN public_payment_mode VARCHAR(20) NOT NULL DEFAULT 'None'
    CHECK (public_payment_mode IN ('None', 'Deposit', 'Full')),
  ADD COLUMN public_deposit_percent NUMERIC(5,2) NOT NULL DEFAULT 20
    CHECK (public_deposit_percent BETWEEN 1 AND 100),
  ADD COLUMN public_booking_window_days INTEGER NOT NULL DEFAULT 365
    CHECK (public_booking_window_days BETWEEN 1 AND 730),
  ADD COLUMN public_max_rooms_per_booking INTEGER NOT NULL DEFAULT 10
    CHECK (public_max_rooms_per_booking BETWEEN 1 AND 20);

-- Rate plans must be explicitly published to the public booking engine.
ALTER TABLE rate_plans
  ADD COLUMN is_public BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX idx_rate_plans_public
  ON rate_plans (hotel_id, is_active, is_public);

COMMIT;
