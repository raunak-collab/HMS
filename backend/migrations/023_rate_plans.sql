-- 023 Rate Plan Management
--
-- Adds hotel-scoped rate plans and date-specific price overrides.
-- Existing rooms and bookings are deliberately untouched.

CREATE TABLE rate_plans (
  rate_plan_id SERIAL PRIMARY KEY,

  hotel_id INTEGER NOT NULL
    REFERENCES hotels(hotel_id),

  name VARCHAR(80) NOT NULL
    CHECK (length(trim(name)) > 0),

  code VARCHAR(30) NOT NULL
    CHECK (length(trim(code)) > 0),

  room_type VARCHAR(30) NOT NULL
    CHECK (room_type IN ('Standard', 'Deluxe', 'Suite')),

  description TEXT,

  meal_plan VARCHAR(20) NOT NULL DEFAULT 'RoomOnly'
    CHECK (
      meal_plan IN (
        'RoomOnly',
        'Breakfast',
        'HalfBoard',
        'FullBoard',
        'AllInclusive'
      )
    ),

  cancellation_type VARCHAR(20) NOT NULL DEFAULT 'Flexible'
    CHECK (
      cancellation_type IN (
        'Flexible',
        'Moderate',
        'Strict',
        'NonRefundable'
      )
    ),

  cancellation_hours INTEGER NOT NULL DEFAULT 24
    CHECK (cancellation_hours BETWEEN 0 AND 720),

  base_rate NUMERIC(10,2) NOT NULL
    CHECK (base_rate > 0),

  min_stay INTEGER NOT NULL DEFAULT 1
    CHECK (min_stay BETWEEN 1 AND 365),

  max_stay INTEGER
    CHECK (max_stay IS NULL OR max_stay BETWEEN 1 AND 365),

  is_active BOOLEAN NOT NULL DEFAULT TRUE,

  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT rate_plans_hotel_code_unique
    UNIQUE (hotel_id, code),

  CONSTRAINT rate_plans_hotel_id_rate_plan_id_unique
    UNIQUE (hotel_id, rate_plan_id),

  CONSTRAINT rate_plans_stay_range_check
    CHECK (max_stay IS NULL OR max_stay >= min_stay)
);

CREATE INDEX idx_rate_plans_hotel
  ON rate_plans(hotel_id);

CREATE INDEX idx_rate_plans_hotel_room_type
  ON rate_plans(hotel_id, room_type);

CREATE INDEX idx_rate_plans_active
  ON rate_plans(hotel_id, is_active);


-- Date-specific pricing.
-- If a date has no override, the rate plan's base_rate is used.

CREATE TABLE rate_plan_daily_rates (
  daily_rate_id SERIAL PRIMARY KEY,

  hotel_id INTEGER NOT NULL,
  rate_plan_id INTEGER NOT NULL,

  stay_date DATE NOT NULL,

  rate NUMERIC(10,2) NOT NULL
    CHECK (rate > 0),

  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT rate_plan_daily_rates_plan_fkey
    FOREIGN KEY (hotel_id, rate_plan_id)
    REFERENCES rate_plans(hotel_id, rate_plan_id)
    ON DELETE CASCADE,

  CONSTRAINT rate_plan_daily_rates_unique
    UNIQUE (hotel_id, rate_plan_id, stay_date)
);

CREATE INDEX idx_rate_plan_daily_rates_date
  ON rate_plan_daily_rates(hotel_id, stay_date);

CREATE INDEX idx_rate_plan_daily_rates_plan
  ON rate_plan_daily_rates(hotel_id, rate_plan_id);
