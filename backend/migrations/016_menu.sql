-- 016  Restaurant menu: categories and items
--
-- The authoritative source of truth for what the kitchen sells and what it
-- costs. Before this, a food order carried a client-supplied name and price -
-- the server recalculated the total honestly, but had nothing to check the
-- price AGAINST. This table is that missing "against".

CREATE TABLE IF NOT EXISTS menu_categories (
  category_id   SERIAL PRIMARY KEY,
  name          VARCHAR(60) NOT NULL CHECK (length(trim(name)) > 0),
  description   TEXT,
  display_order INTEGER   NOT NULL DEFAULT 0,
  is_active     BOOLEAN   NOT NULL DEFAULT true,
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Uniqueness applies to ACTIVE categories only. Deactivating "Snacks" must not
-- forever forbid a new "Snacks" - a UNIQUE column would do exactly that. The
-- partial index enforces "no two live categories share a name" and nothing
-- more, case-insensitively so "Snacks" and "snacks" collide.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_menu_category_active_name
  ON menu_categories (LOWER(name)) WHERE is_active;

CREATE INDEX IF NOT EXISTS idx_menu_categories_order
  ON menu_categories (display_order, name);


CREATE TABLE IF NOT EXISTS menu_items (
  menu_item_id SERIAL PRIMARY KEY,
  category_id  INTEGER NOT NULL REFERENCES menu_categories(category_id),
  name         VARCHAR(100) NOT NULL CHECK (length(trim(name)) > 0),
  description  TEXT,

  -- NUMERIC, never float. And strictly greater than zero: a free item does not
  -- belong on a bill, and a zero here is far more likely a mistake than a gift.
  price        NUMERIC(10,2) NOT NULL CHECK (price > 0),

  -- Two independent switches, because they answer different questions:
  --   is_available - can it be ordered RIGHT NOW (kitchen ran out of paneer)
  --   is_active    - does it still exist in the catalogue at all
  -- An item can be active-but-unavailable (temporarily 86'd); an inactive item
  -- is retired and should not appear in the menu, available or not.
  is_available BOOLEAN NOT NULL DEFAULT true,
  is_active    BOOLEAN NOT NULL DEFAULT true,

  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- No two LIVE items in the same category share a name. Same reasoning as
-- categories: a retired "Cold Coffee" must not block a new one.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_menu_item_active_name
  ON menu_items (category_id, LOWER(name)) WHERE is_active;

CREATE INDEX IF NOT EXISTS idx_menu_items_category ON menu_items (category_id);

-- The query the order form runs constantly: "what can I actually sell?"
CREATE INDEX IF NOT EXISTS idx_menu_items_orderable
  ON menu_items (is_active, is_available);
