-- 003  Guests
CREATE TABLE IF NOT EXISTS guests (
  guest_id   SERIAL PRIMARY KEY,
  full_name  VARCHAR(100) NOT NULL CHECK (length(trim(full_name)) > 0),
  phone      VARCHAR(15)  NOT NULL CHECK (length(trim(phone)) > 0),
  email      VARCHAR(100),
  address    TEXT,
  id_type    VARCHAR(30),
  id_number  VARCHAR(50),
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Duplicate detection (see the guest search endpoint) looks people up by phone
-- and by lowercased name. Index what we actually search on.
CREATE INDEX IF NOT EXISTS idx_guests_phone      ON guests (phone);
CREATE INDEX IF NOT EXISTS idx_guests_name_lower ON guests (LOWER(full_name));
CREATE INDEX IF NOT EXISTS idx_guests_email_lower ON guests (LOWER(email));

-- Deliberately NOT a unique constraint on phone. Families share numbers, hotels
-- reuse a company switchboard, and a hard block would stop a real check-in at
-- the desk. Duplicates are surfaced to the receptionist to judge, not refused.
