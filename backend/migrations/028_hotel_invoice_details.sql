-- Hotel business details used on official invoices.
ALTER TABLE hotels
  ADD COLUMN hotel_address TEXT,
  ADD COLUMN hotel_phone VARCHAR(30),
  ADD COLUMN gstin VARCHAR(15),
  ADD COLUMN state VARCHAR(100);

-- Freeze seller details when an invoice is raised.
-- Historical invoices must not silently change when hotel settings change.
ALTER TABLE invoices
  ADD COLUMN hotel_name_snapshot VARCHAR(150),
  ADD COLUMN hotel_address_snapshot TEXT,
  ADD COLUMN hotel_phone_snapshot VARCHAR(30),
  ADD COLUMN hotel_gstin_snapshot VARCHAR(15),
  ADD COLUMN hotel_state_snapshot VARCHAR(100),
  ADD COLUMN hotel_logo_url_snapshot TEXT;
