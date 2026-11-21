-- 014  Inventory movements   (depends on inventory, users)
--
-- Fixes the bug where /inventory/:id/adjust accepted a `reason` and then threw
-- it away. Every stock change now writes a row here, inside the same
-- transaction that changes the quantity - so the ledger can never disagree
-- with the balance.
CREATE TABLE IF NOT EXISTS inventory_movements (
  movement_id  SERIAL PRIMARY KEY,
  item_id      INTEGER NOT NULL REFERENCES inventory(item_id) ON DELETE CASCADE,

  -- The balance before and after, recorded rather than recomputed. Reading the
  -- history must not depend on replaying every row since the beginning, and a
  -- stored pair makes a gap or a tamper immediately visible.
  quantity_before DECIMAL(10,2) NOT NULL CHECK (quantity_before >= 0),
  change          DECIMAL(10,2) NOT NULL CHECK (change <> 0),
  quantity_after  DECIMAL(10,2) NOT NULL CHECK (quantity_after  >= 0),

  reason     VARCHAR(300),
  -- Nullable only so historical rows (and system adjustments) remain writable;
  -- the service always supplies it.
  created_by INTEGER REFERENCES users(user_id),
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  -- The arithmetic must hold, enforced by the database.
  CONSTRAINT inventory_movements_math_check
    CHECK (quantity_after = quantity_before + change)
);

CREATE INDEX IF NOT EXISTS idx_inventory_movements_item
  ON inventory_movements (item_id, created_at DESC);
