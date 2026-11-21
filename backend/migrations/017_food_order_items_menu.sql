-- 017  Link food order items to the menu, WITHOUT losing history
--
-- The rule that governs this whole migration: an order line records what was
-- actually charged, at the time it was charged. So we ADD a reference to the
-- menu; we do NOT replace the stamped name and price with a live lookup.
--
--   food_name  - already the name AS CHARGED, stamped at order time. Kept.
--   price      - already the unit price AS CHARGED, stamped at order time.
--                This IS the "unit_price" the spec describes; it is not renamed
--                because three consumers (the food service, the invoice, a
--                named CHECK constraint) read it, and a rename buys nothing.
--   menu_item_id (NEW) - which catalogue item this line came from, WHEN it came
--                from the catalogue. Nullable on purpose:
--                  * every pre-existing order line predates the menu and has
--                    none - those rows are left exactly as they were;
--                  * a future line whose item is later deleted keeps its
--                    stamped name and price and simply loses the back-link.
--
-- Because the historical columns already exist and already hold the right
-- values, there is nothing to back-fill and no staged rewrite: the change is a
-- single additive, nullable column. Existing order history is untouched.
ALTER TABLE food_order_items
  ADD COLUMN IF NOT EXISTS menu_item_id INTEGER REFERENCES menu_items(menu_item_id);

CREATE INDEX IF NOT EXISTS idx_food_order_items_menu_item
  ON food_order_items (menu_item_id);
