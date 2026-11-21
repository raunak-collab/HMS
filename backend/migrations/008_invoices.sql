-- 008  Invoices   (depends on bookings)
CREATE TABLE IF NOT EXISTS invoices (
  invoice_id  SERIAL PRIMARY KEY,

  -- UNIQUE is the business rule "one invoice per booking", enforced by the
  -- database rather than by hoping two clicks never land at once.
  booking_id  INTEGER NOT NULL UNIQUE REFERENCES bookings(booking_id),

  subtotal    DECIMAL(10,2) NOT NULL CHECK (subtotal    >= 0),
  gst         DECIMAL(10,2) NOT NULL DEFAULT 0 CHECK (gst      >= 0),
  discount    DECIMAL(10,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  grand_total DECIMAL(10,2) NOT NULL CHECK (grand_total >= 0),

  -- The rate actually applied, stamped at the time. A tax rate that changes
  -- next year must not silently rewrite last year's invoices.
  gst_percent DECIMAL(5,2)  NOT NULL DEFAULT 0 CHECK (gst_percent >= 0 AND gst_percent <= 100),

  generated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  generated_by INTEGER,               -- users(user_id); FK added in 013

  -- The arithmetic itself, guaranteed by the database.
  CONSTRAINT invoices_total_check
    CHECK (grand_total = subtotal + gst - discount),
  CONSTRAINT invoices_discount_within_total_check
    CHECK (discount <= subtotal + gst)
);

CREATE INDEX IF NOT EXISTS idx_invoices_generated_at ON invoices (generated_at);
