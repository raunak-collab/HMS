-- 010  Food order items   (depends on food_orders)
CREATE TABLE IF NOT EXISTS food_order_items (
  item_id   SERIAL PRIMARY KEY,

  -- ON DELETE CASCADE: an order line has no meaning without its order. This is
  -- the one place a cascade is right - the child is part of the parent, not a
  -- record in its own right.
  order_id  INTEGER NOT NULL REFERENCES food_orders(order_id) ON DELETE CASCADE,

  food_name VARCHAR(100) NOT NULL,

  -- The price CHARGED, stamped at order time. Menu prices change; a bill from
  -- last Tuesday must not move because the kitchen repriced the dosa today.
  price     DECIMAL(10,2) NOT NULL CHECK (price >= 0),
  quantity  INTEGER      NOT NULL CHECK (quantity > 0)
);

CREATE INDEX IF NOT EXISTS idx_food_order_items_order ON food_order_items (order_id);
