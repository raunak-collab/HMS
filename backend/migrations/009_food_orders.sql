-- 009  Food orders   (depends on bookings, rooms)
CREATE TABLE IF NOT EXISTS food_orders (
  order_id     SERIAL PRIMARY KEY,
  booking_id   INTEGER NOT NULL REFERENCES bookings(booking_id),
  room_id      INTEGER NOT NULL REFERENCES rooms(room_id),
  order_time   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  -- Always recalculated from food_order_items by the server. Never accepted
  -- from a client. See 010 for why that matters.
  total_amount DECIMAL(10,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),

  status       VARCHAR(20) NOT NULL DEFAULT 'Pending'
               CONSTRAINT food_orders_status_check
               CHECK (status IN ('Pending','Preparing','Served','Cancelled'))
);

CREATE INDEX IF NOT EXISTS idx_food_orders_booking ON food_orders (booking_id);
CREATE INDEX IF NOT EXISTS idx_food_orders_status  ON food_orders (status);
