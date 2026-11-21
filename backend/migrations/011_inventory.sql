-- 011  Inventory
CREATE TABLE IF NOT EXISTS inventory (
  item_id       SERIAL PRIMARY KEY,
  item_name     VARCHAR(100) NOT NULL UNIQUE,
  quantity      DECIMAL(10,2) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  unit          VARCHAR(20)  NOT NULL,
  minimum_stock DECIMAL(10,2) NOT NULL DEFAULT 0 CHECK (minimum_stock >= 0),
  supplier      VARCHAR(100),
  status        VARCHAR(20)  NOT NULL DEFAULT 'Active'
                CONSTRAINT inventory_status_check
                CHECK (status IN ('Active','Discontinued'))
);

-- There is deliberately no `needs_reorder` column. It is derivable from
-- quantity <= minimum_stock, and a stored copy of a derivable fact is a copy
-- that goes stale the first time someone updates one without the other.
CREATE INDEX IF NOT EXISTS idx_inventory_status ON inventory (status);
