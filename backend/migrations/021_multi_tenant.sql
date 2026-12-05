
-- 021  Multi-tenant hotel ownership
--
-- Every operational record belongs to exactly one hotel.
--
-- EXISTING DATA:
-- The database currently contains the original hotel's records. Create one
-- Default Hotel and attach every existing record to it before enforcing
-- NOT NULL. No existing business data is deleted or rewritten.
--
-- TENANT ISOLATION:
-- hotel_id is stored on every tenant-owned table. Composite foreign keys
-- prevent a record belonging to one hotel from referencing another hotel's
-- records, even if a future service accidentally supplies the wrong ID.
--
-- IMPORTANT:
-- There is intentionally NO DEFAULT hotel_id on tenant-owned tables.
-- Every application insert must explicitly use the authenticated user's
-- hotel_id. Never trust a hotel_id supplied by the frontend.
--
-- GLOBAL IDENTITY:
-- users.email remains globally UNIQUE because login identifies a user by
-- email across all hotels.
--
-- Existing primary keys, business checks, audit history and booking overlap
-- protection remain in place.

-- ---------------------------------------------------------------------------
-- 1. Hotels
-- ---------------------------------------------------------------------------

CREATE TABLE hotels (
  hotel_id       SERIAL PRIMARY KEY,
  hotel_name     VARCHAR(150) NOT NULL
                 CHECK (length(trim(hotel_name)) > 0),
  slug           VARCHAR(180) NOT NULL UNIQUE,
  logo_url       TEXT,
  theme_preset   VARCHAR(40) NOT NULL DEFAULT 'default',
  primary_color  VARCHAR(7),
  accent_color   VARCHAR(7),
  created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Existing records belong to the original hotel.
INSERT INTO hotels (hotel_name, slug)
VALUES ('Default Hotel', 'default-hotel');

-- ---------------------------------------------------------------------------
-- 2. Add hotel_id to every tenant-owned table
-- ---------------------------------------------------------------------------
-- Add nullable first so existing rows can be backfilled safely.

ALTER TABLE users
  ADD COLUMN hotel_id INTEGER;

ALTER TABLE employees
  ADD COLUMN hotel_id INTEGER;

ALTER TABLE guests
  ADD COLUMN hotel_id INTEGER;

ALTER TABLE rooms
  ADD COLUMN hotel_id INTEGER;

ALTER TABLE bookings
  ADD COLUMN hotel_id INTEGER;

ALTER TABLE housekeeping
  ADD COLUMN hotel_id INTEGER;

ALTER TABLE payments
  ADD COLUMN hotel_id INTEGER;

ALTER TABLE invoices
  ADD COLUMN hotel_id INTEGER;

ALTER TABLE food_orders
  ADD COLUMN hotel_id INTEGER;

ALTER TABLE food_order_items
  ADD COLUMN hotel_id INTEGER;

ALTER TABLE inventory
  ADD COLUMN hotel_id INTEGER;

ALTER TABLE inventory_movements
  ADD COLUMN hotel_id INTEGER;

ALTER TABLE inventory_units
  ADD COLUMN hotel_id INTEGER;

ALTER TABLE maintenance
  ADD COLUMN hotel_id INTEGER;

ALTER TABLE menu_categories
  ADD COLUMN hotel_id INTEGER;

ALTER TABLE menu_items
  ADD COLUMN hotel_id INTEGER;

-- ---------------------------------------------------------------------------
-- 3. Backfill existing records
-- ---------------------------------------------------------------------------
-- All existing records belong to the Default Hotel created above.

UPDATE users
   SET hotel_id = (SELECT hotel_id FROM hotels WHERE slug = 'default-hotel');

UPDATE employees
   SET hotel_id = (SELECT hotel_id FROM hotels WHERE slug = 'default-hotel');

UPDATE guests
   SET hotel_id = (SELECT hotel_id FROM hotels WHERE slug = 'default-hotel');

UPDATE rooms
   SET hotel_id = (SELECT hotel_id FROM hotels WHERE slug = 'default-hotel');

UPDATE bookings
   SET hotel_id = (SELECT hotel_id FROM hotels WHERE slug = 'default-hotel');

UPDATE housekeeping
   SET hotel_id = (SELECT hotel_id FROM hotels WHERE slug = 'default-hotel');

UPDATE payments
   SET hotel_id = (SELECT hotel_id FROM hotels WHERE slug = 'default-hotel');

UPDATE invoices
   SET hotel_id = (SELECT hotel_id FROM hotels WHERE slug = 'default-hotel');

UPDATE food_orders
   SET hotel_id = (SELECT hotel_id FROM hotels WHERE slug = 'default-hotel');

UPDATE food_order_items
   SET hotel_id = (SELECT hotel_id FROM hotels WHERE slug = 'default-hotel');

UPDATE inventory
   SET hotel_id = (SELECT hotel_id FROM hotels WHERE slug = 'default-hotel');

UPDATE inventory_movements
   SET hotel_id = (SELECT hotel_id FROM hotels WHERE slug = 'default-hotel');

UPDATE inventory_units
   SET hotel_id = (SELECT hotel_id FROM hotels WHERE slug = 'default-hotel');

UPDATE maintenance
   SET hotel_id = (SELECT hotel_id FROM hotels WHERE slug = 'default-hotel');

UPDATE menu_categories
   SET hotel_id = (SELECT hotel_id FROM hotels WHERE slug = 'default-hotel');

UPDATE menu_items
   SET hotel_id = (SELECT hotel_id FROM hotels WHERE slug = 'default-hotel');

-- ---------------------------------------------------------------------------
-- 4. Make hotel_id mandatory and reference hotels
-- ---------------------------------------------------------------------------

ALTER TABLE users
  ALTER COLUMN hotel_id SET NOT NULL,
  ADD CONSTRAINT users_hotel_fkey
    FOREIGN KEY (hotel_id) REFERENCES hotels(hotel_id);

ALTER TABLE employees
  ALTER COLUMN hotel_id SET NOT NULL,
  ADD CONSTRAINT employees_hotel_fkey
    FOREIGN KEY (hotel_id) REFERENCES hotels(hotel_id);

ALTER TABLE guests
  ALTER COLUMN hotel_id SET NOT NULL,
  ADD CONSTRAINT guests_hotel_fkey
    FOREIGN KEY (hotel_id) REFERENCES hotels(hotel_id);

ALTER TABLE rooms
  ALTER COLUMN hotel_id SET NOT NULL,
  ADD CONSTRAINT rooms_hotel_fkey
    FOREIGN KEY (hotel_id) REFERENCES hotels(hotel_id);

ALTER TABLE bookings
  ALTER COLUMN hotel_id SET NOT NULL,
  ADD CONSTRAINT bookings_hotel_fkey
    FOREIGN KEY (hotel_id) REFERENCES hotels(hotel_id);

ALTER TABLE housekeeping
  ALTER COLUMN hotel_id SET NOT NULL,
  ADD CONSTRAINT housekeeping_hotel_fkey
    FOREIGN KEY (hotel_id) REFERENCES hotels(hotel_id);

ALTER TABLE payments
  ALTER COLUMN hotel_id SET NOT NULL,
  ADD CONSTRAINT payments_hotel_fkey
    FOREIGN KEY (hotel_id) REFERENCES hotels(hotel_id);

ALTER TABLE invoices
  ALTER COLUMN hotel_id SET NOT NULL,
  ADD CONSTRAINT invoices_hotel_fkey
    FOREIGN KEY (hotel_id) REFERENCES hotels(hotel_id);

ALTER TABLE food_orders
  ALTER COLUMN hotel_id SET NOT NULL,
  ADD CONSTRAINT food_orders_hotel_fkey
    FOREIGN KEY (hotel_id) REFERENCES hotels(hotel_id);

ALTER TABLE food_order_items
  ALTER COLUMN hotel_id SET NOT NULL,
  ADD CONSTRAINT food_order_items_hotel_fkey
    FOREIGN KEY (hotel_id) REFERENCES hotels(hotel_id);

ALTER TABLE inventory
  ALTER COLUMN hotel_id SET NOT NULL,
  ADD CONSTRAINT inventory_hotel_fkey
    FOREIGN KEY (hotel_id) REFERENCES hotels(hotel_id);

ALTER TABLE inventory_movements
  ALTER COLUMN hotel_id SET NOT NULL,
  ADD CONSTRAINT inventory_movements_hotel_fkey
    FOREIGN KEY (hotel_id) REFERENCES hotels(hotel_id);

ALTER TABLE inventory_units
  ALTER COLUMN hotel_id SET NOT NULL,
  ADD CONSTRAINT inventory_units_hotel_fkey
    FOREIGN KEY (hotel_id) REFERENCES hotels(hotel_id);

ALTER TABLE maintenance
  ALTER COLUMN hotel_id SET NOT NULL,
  ADD CONSTRAINT maintenance_hotel_fkey
    FOREIGN KEY (hotel_id) REFERENCES hotels(hotel_id);

ALTER TABLE menu_categories
  ALTER COLUMN hotel_id SET NOT NULL,
  ADD CONSTRAINT menu_categories_hotel_fkey
    FOREIGN KEY (hotel_id) REFERENCES hotels(hotel_id);

ALTER TABLE menu_items
  ALTER COLUMN hotel_id SET NOT NULL,
  ADD CONSTRAINT menu_items_hotel_fkey
    FOREIGN KEY (hotel_id) REFERENCES hotels(hotel_id);

-- ---------------------------------------------------------------------------
-- 5. Composite unique keys
-- ---------------------------------------------------------------------------
-- These keys allow foreign keys to verify both the record ID and its hotel.

ALTER TABLE users
  ADD CONSTRAINT users_hotel_user_unique UNIQUE (hotel_id, user_id);

ALTER TABLE employees
  ADD CONSTRAINT employees_hotel_employee_unique UNIQUE (hotel_id, employee_id);

ALTER TABLE guests
  ADD CONSTRAINT guests_hotel_guest_unique UNIQUE (hotel_id, guest_id);

ALTER TABLE rooms
  ADD CONSTRAINT rooms_hotel_room_unique UNIQUE (hotel_id, room_id);

ALTER TABLE bookings
  ADD CONSTRAINT bookings_hotel_booking_unique UNIQUE (hotel_id, booking_id);

ALTER TABLE housekeeping
  ADD CONSTRAINT housekeeping_hotel_task_unique UNIQUE (hotel_id, housekeeping_id);

ALTER TABLE payments
  ADD CONSTRAINT payments_hotel_payment_unique UNIQUE (hotel_id, payment_id);

ALTER TABLE invoices
  ADD CONSTRAINT invoices_hotel_invoice_unique UNIQUE (hotel_id, invoice_id);

ALTER TABLE food_orders
  ADD CONSTRAINT food_orders_hotel_order_unique UNIQUE (hotel_id, order_id);

ALTER TABLE food_order_items
  ADD CONSTRAINT food_order_items_hotel_item_unique UNIQUE (hotel_id, item_id);

ALTER TABLE inventory
  ADD CONSTRAINT inventory_hotel_item_unique UNIQUE (hotel_id, item_id);

ALTER TABLE inventory_movements
  ADD CONSTRAINT inventory_movements_hotel_movement_unique
    UNIQUE (hotel_id, movement_id);

ALTER TABLE inventory_units
  ADD CONSTRAINT inventory_units_hotel_unit_unique UNIQUE (hotel_id, unit_id);

ALTER TABLE maintenance
  ADD CONSTRAINT maintenance_hotel_maintenance_unique
    UNIQUE (hotel_id, maintenance_id);

ALTER TABLE menu_categories
  ADD CONSTRAINT menu_categories_hotel_category_unique
    UNIQUE (hotel_id, category_id);

ALTER TABLE menu_items
  ADD CONSTRAINT menu_items_hotel_menu_item_unique
    UNIQUE (hotel_id, menu_item_id);

-- ---------------------------------------------------------------------------
-- 6. Tenant-safe relationships
-- ---------------------------------------------------------------------------
-- Keep the original foreign keys as well. These composite foreign keys add
-- the missing hotel ownership check while preserving the original delete
-- behaviour.

-- Users -> Employees
ALTER TABLE users
  ADD CONSTRAINT users_employee_tenant_fkey
    FOREIGN KEY (hotel_id, employee_id)
    REFERENCES employees(hotel_id, employee_id);

-- Bookings -> Guests and Rooms
ALTER TABLE bookings
  ADD CONSTRAINT bookings_guest_tenant_fkey
    FOREIGN KEY (hotel_id, guest_id)
    REFERENCES guests(hotel_id, guest_id);

ALTER TABLE bookings
  ADD CONSTRAINT bookings_room_tenant_fkey
    FOREIGN KEY (hotel_id, room_id)
    REFERENCES rooms(hotel_id, room_id);

-- Housekeeping -> Rooms and Employees
ALTER TABLE housekeeping
  ADD CONSTRAINT housekeeping_room_tenant_fkey
    FOREIGN KEY (hotel_id, room_id)
    REFERENCES rooms(hotel_id, room_id);

ALTER TABLE housekeeping
  ADD CONSTRAINT housekeeping_employee_tenant_fkey
    FOREIGN KEY (hotel_id, employee_id)
    REFERENCES employees(hotel_id, employee_id);

-- Payments -> Bookings and audit users
ALTER TABLE payments
  ADD CONSTRAINT payments_booking_tenant_fkey
    FOREIGN KEY (hotel_id, booking_id)
    REFERENCES bookings(hotel_id, booking_id);

ALTER TABLE payments
  ADD CONSTRAINT payments_recorded_by_tenant_fkey
    FOREIGN KEY (hotel_id, recorded_by)
    REFERENCES users(hotel_id, user_id);

ALTER TABLE payments
  ADD CONSTRAINT payments_status_changed_by_tenant_fkey
    FOREIGN KEY (hotel_id, status_changed_by)
    REFERENCES users(hotel_id, user_id);

-- Invoices -> Bookings and generating user
ALTER TABLE invoices
  ADD CONSTRAINT invoices_booking_tenant_fkey
    FOREIGN KEY (hotel_id, booking_id)
    REFERENCES bookings(hotel_id, booking_id);

ALTER TABLE invoices
  ADD CONSTRAINT invoices_generated_by_tenant_fkey
    FOREIGN KEY (hotel_id, generated_by)
    REFERENCES users(hotel_id, user_id);

-- Food orders -> Bookings and Rooms
ALTER TABLE food_orders
  ADD CONSTRAINT food_orders_booking_tenant_fkey
    FOREIGN KEY (hotel_id, booking_id)
    REFERENCES bookings(hotel_id, booking_id);

ALTER TABLE food_orders
  ADD CONSTRAINT food_orders_room_tenant_fkey
    FOREIGN KEY (hotel_id, room_id)
    REFERENCES rooms(hotel_id, room_id);

-- Food order items -> Orders and optional Menu item
-- ON DELETE CASCADE is retained for order lines, as in the original schema.
ALTER TABLE food_order_items
  ADD CONSTRAINT food_order_items_order_tenant_fkey
    FOREIGN KEY (hotel_id, order_id)
    REFERENCES food_orders(hotel_id, order_id)
    ON DELETE CASCADE;

ALTER TABLE food_order_items
  ADD CONSTRAINT food_order_items_menu_item_tenant_fkey
    FOREIGN KEY (hotel_id, menu_item_id)
    REFERENCES menu_items(hotel_id, menu_item_id);

-- Inventory movements -> Inventory and optional creating user
-- ON DELETE CASCADE is retained for inventory movement rows.
ALTER TABLE inventory_movements
  ADD CONSTRAINT inventory_movements_item_tenant_fkey
    FOREIGN KEY (hotel_id, item_id)
    REFERENCES inventory(hotel_id, item_id)
    ON DELETE CASCADE;

ALTER TABLE inventory_movements
  ADD CONSTRAINT inventory_movements_created_by_tenant_fkey
    FOREIGN KEY (hotel_id, created_by)
    REFERENCES users(hotel_id, user_id);

-- Inventory units -> optional creating user
ALTER TABLE inventory_units
  ADD CONSTRAINT inventory_units_created_by_tenant_fkey
    FOREIGN KEY (hotel_id, created_by)
    REFERENCES users(hotel_id, user_id);

-- Maintenance -> Rooms
ALTER TABLE maintenance
  ADD CONSTRAINT maintenance_room_tenant_fkey
    FOREIGN KEY (hotel_id, room_id)
    REFERENCES rooms(hotel_id, room_id);

-- Menu items -> Menu categories
ALTER TABLE menu_items
  ADD CONSTRAINT menu_items_category_tenant_fkey
    FOREIGN KEY (hotel_id, category_id)
    REFERENCES menu_categories(hotel_id, category_id);

-- ---------------------------------------------------------------------------
-- 7. Convert global business uniqueness to hotel-level uniqueness
-- ---------------------------------------------------------------------------

-- Room numbers are unique within a hotel, not across every hotel.
ALTER TABLE rooms
  DROP CONSTRAINT rooms_room_number_key;

ALTER TABLE rooms
  ADD CONSTRAINT rooms_hotel_room_number_unique
    UNIQUE (hotel_id, room_number);

-- Inventory item names are unique within a hotel.
ALTER TABLE inventory
  DROP CONSTRAINT inventory_item_name_key;

ALTER TABLE inventory
  ADD CONSTRAINT inventory_hotel_item_name_unique
    UNIQUE (hotel_id, item_name);

-- Inventory unit names are unique within a hotel.
ALTER TABLE inventory_units
  DROP CONSTRAINT inventory_units_unit_name_key;

ALTER TABLE inventory_units
  ADD CONSTRAINT inventory_units_hotel_unit_name_unique
    UNIQUE (hotel_id, unit_name);

-- Active category names are unique within a hotel.
DROP INDEX uniq_menu_category_active_name;

CREATE UNIQUE INDEX uniq_menu_category_active_name
  ON menu_categories (hotel_id, LOWER(name))
  WHERE is_active;

-- Active menu item names remain unique within their category.
-- hotel_id is included explicitly so the index is tenant-aware.
DROP INDEX uniq_menu_item_active_name;

CREATE UNIQUE INDEX uniq_menu_item_active_name
  ON menu_items (hotel_id, category_id, LOWER(name))
  WHERE is_active;

-- ---------------------------------------------------------------------------
-- 8. Tenant query indexes
-- ---------------------------------------------------------------------------
-- These support the common WHERE hotel_id = $1 access pattern.

CREATE INDEX idx_users_hotel_id ON users (hotel_id);
CREATE INDEX idx_employees_hotel_id ON employees (hotel_id);
CREATE INDEX idx_guests_hotel_id ON guests (hotel_id);
CREATE INDEX idx_rooms_hotel_id ON rooms (hotel_id);
CREATE INDEX idx_bookings_hotel_id ON bookings (hotel_id);
CREATE INDEX idx_housekeeping_hotel_id ON housekeeping (hotel_id);
CREATE INDEX idx_payments_hotel_id ON payments (hotel_id);
CREATE INDEX idx_invoices_hotel_id ON invoices (hotel_id);
CREATE INDEX idx_food_orders_hotel_id ON food_orders (hotel_id);
CREATE INDEX idx_food_order_items_hotel_id ON food_order_items (hotel_id);
CREATE INDEX idx_inventory_hotel_id ON inventory (hotel_id);
CREATE INDEX idx_inventory_movements_hotel_id ON inventory_movements (hotel_id);
CREATE INDEX idx_inventory_units_hotel_id ON inventory_units (hotel_id);
CREATE INDEX idx_maintenance_hotel_id ON maintenance (hotel_id);
CREATE INDEX idx_menu_categories_hotel_id ON menu_categories (hotel_id);
CREATE INDEX idx_menu_items_hotel_id ON menu_items (hotel_id);
