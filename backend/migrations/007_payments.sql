-- 007  Payments   (depends on bookings)
CREATE TABLE IF NOT EXISTS payments (
  payment_id     SERIAL PRIMARY KEY,
  booking_id     INTEGER NOT NULL REFERENCES bookings(booking_id),
  amount         DECIMAL(10,2) NOT NULL CHECK (amount > 0),
  payment_method VARCHAR(20) NOT NULL
                 CONSTRAINT payments_method_check
                 CHECK (payment_method IN ('Cash','Card','UPI','NetBanking','Wallet')),
  payment_status VARCHAR(20) NOT NULL DEFAULT 'Completed'
                 CONSTRAINT payments_status_check
                 CHECK (payment_status IN ('Pending','Completed','Failed','Refunded')),
  transaction_id VARCHAR(100),
  paid_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  /**
   * AUDIT COLUMNS.
   *
   * payment_status alone cannot answer "who refunded this, when, and why" -
   * flipping a row to 'Refunded' destroys the fact that it was ever Completed.
   * These columns preserve the trail without a separate ledger table.
   *
   * Financial rows are never deleted. They are superseded.
   */
  status_changed_at TIMESTAMP,
  status_changed_by INTEGER,          -- users(user_id); FK added in 013
  status_reason     VARCHAR(300),
  recorded_by       INTEGER           -- users(user_id); FK added in 013
);

CREATE INDEX IF NOT EXISTS idx_payments_booking ON payments (booking_id);
CREATE INDEX IF NOT EXISTS idx_payments_status  ON payments (payment_status);
CREATE INDEX IF NOT EXISTS idx_payments_paid_at ON payments (paid_at);
