# HMS — Restaurant Menu & Pricing System

Final implementation report.

---

## IMPLEMENTED

A real, server-owned restaurant menu, and a food-order flow that trusts it for
every rupee.

- Two new tables — `menu_categories` and `menu_items` — holding the sections of
  the menu and the priced dishes within them.
- A full set of menu-management APIs (categories and items: list, read, create,
  update, activate/deactivate, and an availability toggle for items), following
  the existing Route → Controller → Service → DB architecture.
- Food orders reworked so the **client sends only `{ booking_id, items:[{ menu_item_id, quantity }] }`**.
  The server reads the authoritative price from the menu, stamps it onto the
  order line, and computes the total itself. The client cannot send a price, a
  name, or a total.
- Historical pricing preserved: an order line keeps a stamped copy of the name
  and unit price it was charged. Repricing a dish later never touches an order
  already placed. This is the mandatory invariant and it is proven by an
  automated test.
- Two new frontend screens: a menu-driven room-service order form (category →
  dish → quantity → cart → review → send) and a Menu management page
  (categories tab + items tab), both built from the existing design system.
- Menu management restricted to Admin, Manager and Restaurant. Reception and
  Housekeeping can read the menu but cannot reprice it.

## DATABASE

Two new tables, added by migration, never by editing an applied one.

`menu_categories`
- `category_id` PK, `name`, `description`, `display_order`, `is_active`,
  `created_at`, `updated_at`.
- Partial unique index on `LOWER(name) WHERE is_active` — a retired category's
  name can be reused; two live categories cannot share one.

`menu_items`
- `menu_item_id` PK, `category_id` FK → `menu_categories`, `name`,
  `description`, `price NUMERIC(10,2) NOT NULL CHECK (price > 0)`,
  `is_available`, `is_active`, `created_at`, `updated_at`.
- Two independent flags: `is_active` (exists on the menu at all) vs
  `is_available` (orderable right now — the "Unavailable" switch for dishes out of stock today).
- Indexes on `category_id` and on `(is_active, is_available)` for the ordering
  path, plus a partial unique index on `(category_id, LOWER(name)) WHERE is_active`.

`food_order_items` — extended, not rewritten
- New nullable column `menu_item_id INTEGER REFERENCES menu_items(menu_item_id)`,
  with an index.
- `price` (the historical unit price) and `food_name` are **kept, not renamed
  or dropped**. The order line still stamps the name and price at order time;
  `menu_item_id` records which menu item it came from, where one applies.
- Money is `NUMERIC` throughout and crosses the wire as a string — it never
  becomes a JavaScript float.

Table count after migration: **16 tables**.

## BACKEND

New files:
- `migrations/016_menu.sql` — the two menu tables, constraints and indexes.
- `migrations/017_food_order_items_menu.sql` — the nullable `menu_item_id`
  column and its index (staged separately so it can be applied to a populated
  table without touching existing rows).
- `src/validators/menu.validator.js` — validates category and item bodies;
  price is a positive, capped decimal validated as a string.
- `src/services/menu.service.js` — all menu reads/writes, plus
  `resolveOrderableItem()`, the gate the order service passes through: it
  refuses a missing / retired / unavailable item and returns the authoritative
  price, inside the caller's transaction.
- `src/controllers/menu.controller.js` and `src/routes/menu.routes.js` — thin
  controllers and the route table with role guards.

Changed files:
- `src/services/food.service.js` — `createOrder` now resolves each line against
  the menu, stamps name + price, and totals from the stored lines in one
  transaction; `getOrder` exposes `unit_price`, `line_total` and `category_name`.
- `src/validators/food.validator.js` — an order line is now `{ menu_item_id, quantity }`;
  no client price is accepted.
- `src/routes/index.js` — mounts `/api/menu`.
- `src/middleware/error.js` — friendly messages for the new menu constraints
  (duplicate name, non-positive price, bad category FK, bad menu-item FK).
- `scripts/seed.js` — seeds 5 categories and 9 realistic items, idempotently
  (guarded by name checks), and stays disabled in production.

Endpoints (all under `/api`, all requiring a valid token):

```
GET   /menu/categories            read    ?active=true
POST  /menu/categories            manage
GET   /menu/categories/:id        read
PUT   /menu/categories/:id        manage
PATCH /menu/categories/:id/status manage   { is_active } (also hides its items)
GET   /menu/items                 read    ?category_id= &active= &available=
POST  /menu/items                 manage
GET   /menu/items/:id             read
PUT   /menu/items/:id             manage   price change affects FUTURE orders only
PATCH /menu/items/:id/availability manage  { is_available }
PATCH /menu/items/:id/status      manage   { is_active }
POST  /food-orders                order    { booking_id, items:[{ menu_item_id, quantity }] }
```

`read` = Admin, Manager, Restaurant, Receptionist, Accountant.
`manage` = Admin, Manager, Restaurant.
Reception and Housekeeping are deliberately absent from `manage`.

## FRONTEND

- `src/pages/Restaurant.jsx` — order form rebuilt around the menu: choose a
  checked-in room, filter by category, pick a dish (its price shown), set a
  quantity, add to a cart, review with a running estimate, and send. The form
  submits only item ids and quantities; the estimate is clearly labelled as an
  estimate, because the server computes the figure that reaches the bill. The
  order detail view shows the stamped unit price and category per line.
- `src/pages/Menu.jsx` — new management screen with an Items tab and a
  Categories tab. Categories can be created, edited, retired and restored; items
  can be created, edited (price included), marked available/unavailable, and
  retired/restored. Built entirely from the existing `ui.jsx` components
  (Card, Table, Modal, Field, Button, Badge…).
- `src/lib/permissions.js` and `src/App.jsx` — one new NAV entry and one route,
  `/menu`, visible to Admin, Manager and Restaurant.

Frontend `eslint` and `vite build` both pass clean.

## TESTS

- `backend/test-menu.js` — **33 checks**: category CRUD and duplicate rejection;
  item CRUD, invalid price, invalid category, duplicate name, availability and
  active toggles; and the ordering path — total computed from the menu, a
  client-supplied price/total ignored, and refusal of a nonexistent, inactive,
  unavailable, zero-quantity or negative-quantity line.
- **Mandatory historical-price integrity test (passes):** an item priced ₹100
  is ordered; the item is then repriced to ₹150; the original order still reads
  ₹100 and a new order reads ₹150.
- `backend/test-schema.js` — menu block added: FK to a real category, price > 0
  enforced, food-order-line FK to a real menu item, and a null `menu_item_id`
  allowed (so historical rows remain valid).
- `backend/test-authz.js` — menu endpoints added to the authorization matrix:
  read allowed for Manager/Restaurant/Receptionist/Accountant, manage limited to
  Manager/Restaurant, everyone else refused.
- `backend/test-bookings.js`, `test-fixes.js` — food-order sections updated to
  order by `menu_item_id` and compute the expected total from menu prices.
- `frontend/uitest.mjs` / `uitest2.mjs` — Menu link and page, the menu-driven
  order form (no price field), the Categories tab, and the Menu module in the
  render sweep.

## MIGRATION

- Two new migrations, both **after** the current latest (015): `016_menu.sql`
  and `017_food_order_items_menu.sql`. No applied migration was modified.
- Verified on a **fresh, empty database**: all 17 migrations apply cleanly in
  order, producing 16 tables, and the checksum-tracking mechanism records all
  17.
- Verified against **existing data**: `menu_item_id` is added nullable, so
  existing `food_order_items` rows are untouched and keep their stamped
  `food_name` and `price`. No column dropped, no history deleted.
- The seed adds the menu idempotently — re-running it does not duplicate
  categories or items.

## KNOWN LIMITATIONS

- An order line links to a menu item by nullable FK. Historical rows (placed
  before the menu existed) carry a null `menu_item_id` and simply show no
  category; their stamped name and price are intact. This is intentional
  backward compatibility, not a defect.
- Retiring a category takes its items off the orderable menu (sets them
  unavailable) but leaves each item's own `is_active` flag alone, so restoring
  the category brings back exactly what was there. Restoring a *retired item*
  makes it available again by design.
- Menu prices have a sanity ceiling (₹100,000) to catch typos; there is no
  per-item minimum beyond "> 0".
- No menu-item images, modifiers/variants, or per-time-of-day availability —
  out of scope for this feature.

## REGRESSION STATUS

- **Backend: 794 checks, 0 failures** — schema 45, api 44, guests 30,
  bookings 57, auth 56, fixes 77, authz 421, security 31, menu 33 — run against
  a freshly migrated (from empty) and seeded database.
- **Browser: 70 checks, 0 failures** — `uitest.mjs` 24 (login, auth, dashboard,
  navigation, role-based menu, forbidden-URL refusal, and the new menu screens
  and menu-driven order form) and `uitest2.mjs` 46 (every module renders and
  finishes loading, including Menu; booking, guest-search, availability and
  inventory flows; no console errors; no horizontal overflow at phone width).
- No change to authentication, booking, room-state, payment, invoicing,
  housekeeping, inventory or maintenance behaviour. The only touch to existing
  code was the food-order path, which the menu integration genuinely required.
