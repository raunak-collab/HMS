-- 018  Inventory units   (depends on users)
--
-- The `unit` column on `inventory` (VARCHAR(20)) is untouched, and every
-- existing row's value is preserved exactly - this migration only ADDS a
-- lookup table so `unit` stops being free text typed fresh each time.
--
-- Predefined units cover the common cases. Manager/Admin can add a custom
-- one (is_custom = TRUE) for anything the predefined list does not cover,
-- without a code change or another migration.
CREATE TABLE IF NOT EXISTS inventory_units (
  unit_id    SERIAL PRIMARY KEY,
  unit_name  VARCHAR(20) NOT NULL UNIQUE,
  is_custom  BOOLEAN NOT NULL DEFAULT FALSE,
  created_by INTEGER REFERENCES users(user_id),
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO inventory_units (unit_name, is_custom) VALUES
  ('pieces', FALSE),
  ('bottles', FALSE),
  ('kg', FALSE),
  ('g', FALSE),
  ('litre', FALSE),
  ('ml', FALSE),
  ('box', FALSE),
  ('pack', FALSE),
  ('roll', FALSE),
  ('set', FALSE),
  ('dozen', FALSE),
  ('pair', FALSE)
ON CONFLICT (unit_name) DO NOTHING;

-- Preserve any unit already in use on an existing inventory row, even if it
-- is not one of the predefined names above (e.g. a hotel that had typed
-- "sheets" or "cartons" before this migration ran). Marked custom so it
-- shows up in the picker instead of silently disappearing.
INSERT INTO inventory_units (unit_name, is_custom)
SELECT DISTINCT unit, TRUE FROM inventory
ON CONFLICT (unit_name) DO NOTHING;
