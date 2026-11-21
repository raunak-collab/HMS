# Hotel Management System

A hotel front-desk system: bookings, check-in and check-out, billing, room
service, housekeeping, maintenance, inventory and staff accounts.

PostgreSQL + Express + React + Node, with the database doing the enforcing.

---

## What it does

| Module | What it covers |
|---|---|
| **Guests** | One record per person, with duplicate detection so a repeat visitor's history does not split in two |
| **Rooms** | Rooms, rates, capacity, and a status that follows the bookings rather than contradicting them |
| **Bookings** | Availability by date range, booking, check-in, check-out, cancellation |
| **Billing** | Invoices with configurable GST, payments, refunds, balances |
| **Restaurant** | Room-service orders charged to the stay |
| **Housekeeping** | Cleaning tasks — the loop that returns a room to sale |
| **Maintenance** | Fault tickets that take a room out of service |
| **Inventory** | Stock levels with a full movement ledger |
| **Employees** | Staff records by department |
| **Users** | Accounts and roles |

---

## Documents

- **`HMS-Functional-Report.docx`** (added 20 Sept 2026) — a client/end-user-facing functional report and user guide: every module explained for the person using it (not the code), the six-role permission matrix, core system behaviours, end-to-end workflows, the management reports catalogue, security notes and known limitations. Built the same way as StockPilot's inventory functional report.

## Architecture

```
frontend (React + Vite)     browser
        |
        |  /api/*   -- relative paths only; Vite proxies in dev,
        |              same origin in production
        v
backend (Express)
        |  routes -> controllers -> services -> SQL
        v
PostgreSQL 16 (Docker)
```

**The layering, and why.**

```
routes/       who may call this      (requireAuth, requireRole)
controllers/  request in, JSON out   (no SQL, no business rules)
validators/   is the request well formed
lib/          business rules that more than one service needs
services/     the SQL and the transactions
```

Three principles run through it:

**The database enforces truth.** Overlapping bookings are impossible because of
a Postgres `EXCLUDE` constraint, not because application code checks first — a
check-then-insert leaves a window, and that window is where the bug lives. The
API's job is to turn the database's refusal into a sentence a receptionist can
act on.

**Nothing derivable is stored.** Balances, low-stock flags and availability are
computed from the rows that already contain the answer. A stored copy is a
second version of the truth, and the two drift.

**Money never touches a JavaScript number.** Every amount is `DECIMAL` in
Postgres and a string in transit. JavaScript numbers are binary floats, where
`0.1 + 0.2` is `0.30000000000000004` — fine for a progress bar, wrong for a
bill.

---

## Prerequisites

- **Node.js 20+** (developed on 24)
- **Docker** — Postgres runs in a container; do not install it on Windows
- **git**

---

## Setup

### 1. PostgreSQL in Docker

```bash
docker run --name hotel-db \
  -e POSTGRES_USER=hoteladmin \
  -e POSTGRES_PASSWORD=<choose one> \
  -e POSTGRES_DB=hotel_db \
  -p 5433:5432 \
  -d postgres:16-alpine
```

Port **5433** on the host, so it does not collide with a local Postgres on 5432.

```bash
docker ps        # hotel-db should show 0.0.0.0:5433->5432/tcp
```

### 2. Environment

```bash
cd backend
cp .env.example .env          # Windows: copy .env.example .env
```

Fill in `.env`. Every variable is documented in `.env.example`; three are
required:

```
DATABASE_URL=postgresql://hoteladmin:<password>@localhost:5433/hotel_db
JWT_SECRET=<96 hex characters>
PORT=5000
```

Generate the secret:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

The server **refuses to start** without it, or with one under 32 characters.
That is deliberate: a server running on a default secret looks healthy and is
wide open, because anyone holding that secret can forge an Admin token.

### 3. Backend

```bash
cd backend
npm install
npm run migrate      # builds the whole schema
npm run seed         # optional: development data
npm run dev
```

`npm run migrate` works against a completely empty database — that is the point
of it, and `test-schema.js` checks it.

### 4. Frontend

```bash
cd frontend
npm install
npm run dev          # http://localhost:5173
```

Sign in with `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` from `.env`.

---

## Database

### Migrations

Numbered SQL files in `backend/migrations/`, applied in filename order. The
order is not decoration: foreign keys mean `rooms` must exist before
`bookings`, and `employees` before `users`.

```bash
npm run migrate          # apply everything pending
npm run migrate:status   # what is applied, what is not
```

Each file runs in its own transaction and is recorded in `schema_migrations`
with a checksum. Running twice is a no-op. **Editing a migration after it has
been applied is a hard error** — if the file on disk differs from what built
the schema, nothing you test afterwards means anything. Add a new numbered
file instead.

### Tables

```
employees   guests   rooms
bookings          -> guests, rooms          + EXCLUDE: no overlapping stays
housekeeping      -> rooms, employees
payments          -> bookings, users
invoices          -> bookings, users        one per booking (UNIQUE)
menu_categories                             the menu's sections
menu_items        -> menu_categories         the priced dishes; price NUMERIC > 0
food_orders       -> bookings, rooms
food_order_items  -> food_orders, menu_items ON DELETE CASCADE; stamps name+price
inventory
inventory_movements -> inventory, users     the stock ledger
maintenance       -> rooms
users             -> employees
```

14 primary keys, 16 foreign keys, 4 unique constraints, 40 CHECK constraints,
1 exclusion constraint.

### The double-booking guard

```sql
EXCLUDE USING gist (
    room_id WITH =,
    daterange(check_in, check_out, '[)') WITH &&
) WHERE (booking_status <> 'Cancelled')
```

`'[)'` is half-open — inclusive of check-in, exclusive of check-out — so a
guest leaving on the 13th and one arriving on the 13th do not collide. Which is
how hotels actually work.

### Seeding

```bash
npm run seed
```

Optional, development only. It refuses to run when `NODE_ENV=production`,
takes every password from the environment (there are no defaults), and is
idempotent — which means **it leaves an existing account alone, password
included.** To change a password:

```bash
npm run set-password admin@hotel.local
```

---

## Environment variables

Documented in full in `backend/.env.example`.

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection string |
| `JWT_SECRET` | yes | 32+ characters; the server will not start without it |
| `PORT` | | Default 5000 |
| `TOKEN_EXPIRY` | | Default `8h` |
| `BCRYPT_ROUNDS` | | Default 10 |
| `GST_PERCENT` | | Default 12; the rate used is stamped on each invoice |
| `MAX_FOOD_ITEM_PRICE` | | Sanity ceiling on a menu price |
| `CORS_ORIGIN` | | Comma-separated allow-list |
| `MAX_BODY_SIZE` | | Default `100kb` |
| `AUTH_RATE_MAX` | | Failed logins per window, default 20 |
| `API_RATE_MAX` | | Requests per window, default 2000 |
| `TRUST_PROXY` | | Set **only** behind a reverse proxy |
| `NODE_ENV` | | `production` hides error detail and blocks seeding |
| `SEED_ADMIN_*` | | Development seed only |

`.env` is gitignored and must stay that way. A secret that reaches git history
stays there after the file is deleted.

---

## Testing

The server must be running, in another terminal.

```bash
npm run dev          # terminal 1
npm run test:all     # terminal 2
```

**692 checks across eight suites:**

| Suite | Checks | Covers |
|---|---:|---|
| `test-schema.js` | 41 | Constraints at the SQL layer, bypassing the API entirely |
| `test-api.js` | 44 | CRUD across every module |
| `test-guests.js` | 30 | Duplicate detection |
| `test-bookings.js` | 57 | One complete stay, booking to clean room |
| `test-auth.js` | 56 | Login, roles, account administration |
| `test-fixes.js` | 78 | One or more per fixed defect |
| `test-authz.js` | 355 | 59 endpoints × 5 roles, plus Admin and no-token |
| `test-security.js` | 31 | Headers, CORS, body limits, token revocation |

`test-schema.js` talks to Postgres directly. That is the point: validators are
for humans, constraints are what is actually true, and a migration or a `psql`
session does not run our JavaScript.

Individually: `npm run test:schema`, `test:api`, `test:guests`, `test:bookings`,
`test:auth`, `test:fixes`, `test:authz`, `test:security`.

Frontend:

```bash
cd frontend
npm run lint
npm run build
```

---

## API overview

Everything under `/api` requires `Authorization: Bearer <token>` except
`/api/auth/login`. `/health` is public.

```
POST   /api/auth/login              public
POST   /api/auth/register           Admin (or the first account on an empty database)
GET    /api/auth/me
POST   /api/auth/change-password    returns a fresh token
GET    /api/auth/users              Manager+
PUT    /api/auth/users/:id          Admin

GET    /api/guests                  ?search= &page= &limit=
GET    /api/guests/duplicates       ?phone= &full_name= &email= &id_number=
POST   /api/guests                  409 + candidates if it looks like a duplicate; force:true overrides
GET    /api/guests/:id/history
GET    /api/guests/:id/overview     Guest 360: details, current stay, bookings, payments, invoices, food orders

GET    /api/rooms                   ?status= &room_type= &floor=
GET    /api/rooms/available         ?check_in= &check_out= &capacity= &room_type=
GET    /api/rooms/stats
PATCH  /api/rooms/:id/status        only the transitions a person may make

GET    /api/bookings                ?status= &guest_id= &room_id= &from= &to=
GET    /api/bookings/today
GET    /api/bookings/calendar        ?from=YYYY-MM-DD &to=YYYY-MM-DD  reservation timeline (non-cancelled, <=92 days)
GET    /api/reports/summary          ?from=YYYY-MM-DD &to=YYYY-MM-DD  management KPIs (Manager/Accountant, <=366 days)
GET    /api/reports/revenue          ?from= &to= &granularity=day|month  billed revenue per period bucket
GET    /api/reports/rooms            ?from= &to=                        room-night performance per room and type          arrivals and departures
GET    /api/reports/restaurant       ?from= &to=                        F&B sales: total, by category, top items (order_time)
GET    /api/reports/payments         ?from= &to=                        payments: collected, refunds, net, by method (paid_at)
POST   /api/bookings
PUT    /api/bookings/:id            same rules as create
POST   /api/bookings/:id/check-in
POST   /api/bookings/:id/check-out
POST   /api/bookings/:id/cancel

GET    /api/payments/balance/:bookingId
POST   /api/payments                capped at the outstanding balance
PATCH  /api/payments/:id/status     transitions only; a refund needs a reason

GET    /api/invoices/preview/:bookingId    ?gst_percent= &discount=
POST   /api/invoices/:bookingId
GET    /api/invoices/:bookingId

GET    /api/food-orders
POST   /api/food-orders             body is { booking_id, items:[{ menu_item_id, quantity }] };
                                    the server reads each item's price from the menu, stamps
                                    it on the line, and computes the total. No client price.
PATCH  /api/food-orders/:id/status

GET    /api/menu/categories         ?active=true    hides retired categories
POST   /api/menu/categories                         { name, description?, display_order? }
GET    /api/menu/categories/:id
PUT    /api/menu/categories/:id
PATCH  /api/menu/categories/:id/status              { is_active }  (also hides its items)
GET    /api/menu/items              ?category_id= &active= &available=
POST   /api/menu/items                              { category_id, name, description?, price, is_available? }
GET    /api/menu/items/:id
PUT    /api/menu/items/:id                          price change affects FUTURE orders only
PATCH  /api/menu/items/:id/availability             { is_available }  "Unavailable" toggle (out of stock today)
PATCH  /api/menu/items/:id/status                   { is_active }     retire / restore

GET    /api/housekeeping            ?status= &room_id= &employee_id=
PUT    /api/housekeeping/:id        completing it can release the room

GET    /api/inventory               ?status= &low_stock=
GET    /api/inventory/low-stock
GET    /api/inventory/:id/movements the ledger
PATCH  /api/inventory/:id/adjust    by a delta; a reason is required

GET    /api/maintenance             ?status= &room_id=
POST   /api/maintenance             any member of staff may report
PUT    /api/maintenance/:id         only maintenance and management may close

GET    /api/employees               Manager+
```

Errors are always `{ error, message }`, and `{ error, message, details }` where
the client can act on the detail — the duplicate-guest candidates, for example.
Stack traces, SQL, table names and connection strings never reach a client.

---

## Management reports (`GET /api/reports/summary`)

Read-only KPI aggregates for a period, all computed in Postgres `numeric` and
returned as strings. Window is half-open `[from, to)` (to is exclusive; a full
month is `from=2026-09-01&to=2026-10-01`), `from < to`, capped at **366 days**.
**Authorization:** Manager, Accountant (+Admin). Reception/Housekeeping/
Restaurant are refused (403); no token → 401.

**Revenue is BILLED revenue — invoices raised in the window — and food is never
double-counted.** An invoice's subtotal already includes food, so the split is
taken FROM it, never added on top:

```
room_revenue  = Σ (nights × price_per_night)
food_revenue  = Σ invoice.subtotal − room_revenue
tax           = Σ invoice.gst
discounts     = Σ invoice.discount
total_revenue = Σ invoice.grand_total
```

The database guarantees `grand_total = subtotal + gst − discount`, so
`total_revenue = room_revenue + food_revenue + tax − discounts` holds exactly —
food appears once, inside the invoiced subtotal. `payments_collected` is a cash
figure (Completed payments by `paid_at`), independent of invoices. `outstanding`
is a snapshot of receivables now (settlement definition from `lib/billing.js`).
`occupancy_percent`, `ADR` and `RevPAR` are the standard occupancy KPIs on the
room-night basis over the window.

**Response**

```jsonc
{
  "from", "to", "window_days",
  "room_revenue", "food_revenue", "total_revenue", "tax", "discounts",
  "payments_collected", "outstanding",
  "bookings_created", "arrivals", "departures", "cancellations",
  "occupancy_percent", "ADR", "RevPAR"
}
```

No schema change: aggregates over existing tables and indexes
(`idx_invoices_generated_at`, `idx_payments_paid_at`, `idx_bookings_dates`).

### Phase 2 — trend and room performance

`GET /api/reports/revenue?from=&to=&granularity=day|month` buckets the **same
billed revenue** as the summary (identical definition; `food_orders` are never
summed separately), grouped by `DATE_TRUNC(granularity, invoice.generated_at)`.
Buckets are zero-filled in SQL, so a chart gets one point per period across the
whole window. The identity holds in every bucket, and the buckets sum exactly to
`/reports/summary` for the same window — both asserted by tests.

```jsonc
{ "from", "to", "granularity", "window_days",
  "buckets": [ { "period", "room_revenue", "food_revenue",
                 "tax", "discounts", "total_revenue", "invoices" } ] }
```

`GET /api/reports/rooms?from=&to=` reports the **Phase 1 room-night occupancy
basis** per room and per room type. Every room appears even with zero nights, so
an empty period yields zeros rather than missing rows.

```jsonc
{ "from", "to", "window_days",
  "by_type": [ { "room_type", "room_count", "nights_available", "nights_sold",
                 "room_revenue", "occupancy_percent", "adr", "revpar" } ],
  "rooms":   [ { "room_id", "room_number", "room_type", "price_per_night",
                 "nights_available", "nights_sold", "room_revenue",
                 "occupancy_percent", "adr", "revpar" } ] }
```

Note the two revenue bases: the summary's `room_revenue` is **billed** (dated by
invoice), while `/reports/rooms.room_revenue` is the **stay** basis (nights sold
× rate) — the figure ADR and RevPAR are defined on. Both endpoints use the same
window rule and the same Manager/Accountant authorization as the summary.

**Metric bases** (what each figure is measured against):
- Revenue: `invoice.generated_at` in the period (billed revenue).
- Room/food split: reconstructed as room = nights × the room's *current*
  `price_per_night`, food = invoiced subtotal − room. The current rate is used
  because there is **no historical room-rate snapshot** in the schema; a stay's
  rate is not changed after its invoice is raised. (No schema change.)
- Payments collected: `payment.paid_at`, Completed payments only.
- Arrivals / departures / occupancy: stay dates (`check_in` / `check_out`).
- Cancellations: the booking's `check_in` in the period — there is no
  cancellation timestamp in the schema.
- Outstanding: a **current snapshot** of what is owed now, not period-bounded.

### Phase 3A — restaurant sales and payment summary

Two more read-only endpoints, with the **same window rule** (half-open
`[from, to)`, `to` exclusive, `from < to`, capped at **366 days**) and the
**same authorization** as above — **Manager, Accountant (+Admin)**; Reception/
Housekeeping/Restaurant are refused (403), no token → 401. Money is Postgres
`numeric` returned as strings; counts are integers. No schema change.

`GET /api/reports/restaurant?from=&to=` — food & beverage sales for the period.
It counts **non-cancelled** food orders by when the order was **placed**
(`order_time`), valuing each line at the price **stamped on it at order time**
(never a live menu lookup). `total_sales`, `by_category` and `top_items` all draw
on the same line rows, so `by_category` sums **exactly** to `total_sales`. A line
whose `menu_item_id` is null — orders placed before the menu feature, or an item
later deleted — is grouped under **`Unattributed`**, so the breakdown never
under-sums the headline. `order_count` is the number of distinct non-cancelled
orders. This **order-time** basis is deliberately different from the summary's
invoice-dated `food_revenue` and need not match it.

```jsonc
{ "from", "to", "window_days",
  "total_sales", "order_count",
  "by_category": [ { "category", "sales", "quantity" } ],
  "top_items":   [ { "menu_item_id", "name", "category", "quantity", "sales" } ] }
```

`GET /api/reports/payments?from=&to=` — cash collected and refunded in the
period, by `paid_at`. `collected_total` sums **Completed** payments (the same
definition as the summary's `payments_collected`, so the two reconcile);
`refunds_total` sums **Refunded** payments; `net_collected = collected_total −
refunds_total`. `by_method` breaks the collected figure down by
`payment_method` (amount + payment count), and its amounts sum to
`collected_total`. Pending and Failed payments never count.

```jsonc
{ "from", "to", "window_days",
  "collected_total", "refunds_total", "net_collected",
  "by_method": [ { "method", "amount", "count" } ] }
```

A refund **flips the payment row's status** to `Refunded` (there is no separate
refund row or refund date), so a payment refunded in a later period is
attributed to its **original** `paid_at`: it leaves `collected_total` and shows
in `refunds_total` on the original date. A separate refund-date basis would need
a schema change and is out of scope.

---

## Reservation calendar (`GET /api/bookings/calendar`)

A lean, read-only feed for a room-wise timeline. Returns every **non-cancelled**
booking overlapping the window `[from, to)`, using the same half-open
`[check_in, check_out)` overlap as `rooms/available` and the exclusion
constraint (a checkout day is a turnover day, not an occupied one). One query,
no N+1; the availability search itself is the existing `GET /api/rooms/available`.

**Query:** `from` and `to` are required `YYYY-MM-DD` dates; `from` must be before
`to`; the window is capped at **92 days** (otherwise 400).
**Authorization:** the existing bookings `canRead` — Admin, Manager,
Receptionist, Accountant, Restaurant. Unauthenticated → 401.

**Response** — an array ordered by `room_number, check_in`:

```jsonc
[
  { "booking_id", "room_id", "room_number", "check_in", "check_out",
    "booking_status", "guest_name" }
]
```

```json
[
  { "booking_id": 310, "room_id": 4, "room_number": "204",
    "check_in": "2026-09-15", "check_out": "2026-09-18",
    "booking_status": "CheckedIn", "guest_name": "Asha Menon" }
]
```

No schema change: it reads existing data over `idx_bookings_dates`,
`idx_bookings_room` and the exclusion constraint's range index.

---

## Guest 360 (`GET /api/guests/:id/overview`)

One read-only call that returns everything about a guest, assembled server-side
from the existing indexed relationships (`guest -> bookings -> payments /
invoices / food_orders`). No new tables or columns — it only reads what the
booking, payment, invoice and food-order features already store, and never
recomputes a stored amount in JavaScript.

**Authorization:** the existing guest `canRead` — **Admin, Manager,
Receptionist, Accountant**. Housekeeping and Restaurant are refused (403); an
unauthenticated request is 401. A guest that does not exist is 404; a guest that
simply has no history is 200 with empty arrays and `current_stay: null`.

**Response shape**

```jsonc
{
  "guest":        { "guest_id", "full_name", "phone", "email", "address",
                    "id_type", "id_number", "created_at" },
  "current_stay": { "booking_id", "room_number", "check_in", "check_out",
                    "booking_status" } | null,
  "bookings":     [ { "booking_id", "room_number", "room_type", "check_in",
                      "check_out", "booking_status", "adults", "children" } ],
  "payments":     [ { "payment_id", "booking_id", "amount", "payment_method",
                      "payment_status", "transaction_id", "paid_at" } ],
  "invoices":     [ { "invoice_id", "booking_id", "subtotal", "gst",
                      "gst_percent", "discount", "grand_total", "generated_at" } ],
  "food_orders":  [ { "order_id", "booking_id", "room_number", "order_time",
                      "status", "total_amount" } ]
}
```

**Example**

```json
{
  "guest": {
    "guest_id": 42, "full_name": "Asha Menon", "phone": "9876543210",
    "email": "asha@example.com", "address": "12 MG Road, Kochi",
    "id_type": "Aadhaar", "id_number": "XXXX-XXXX-1234",
    "created_at": "2026-01-08T09:15:00.000Z"
  },
  "current_stay": {
    "booking_id": 310, "room_number": "204", "check_in": "2026-09-15",
    "check_out": "2026-09-18", "booking_status": "CheckedIn"
  },
  "bookings": [
    { "booking_id": 310, "room_number": "204", "room_type": "Deluxe",
      "check_in": "2026-09-15", "check_out": "2026-09-18",
      "booking_status": "CheckedIn", "adults": 2, "children": 1 }
  ],
  "payments": [
    { "payment_id": 501, "booking_id": 310, "amount": "5000.00",
      "payment_method": "Card", "payment_status": "Completed",
      "transaction_id": "TXN-9912", "paid_at": "2026-09-15T11:02:00.000Z" }
  ],
  "invoices": [
    { "invoice_id": 88, "booking_id": 310, "subtotal": "9000.00",
      "gst": "1080.00", "gst_percent": "12.00", "discount": "0.00",
      "grand_total": "10080.00", "generated_at": "2026-09-15T11:05:00.000Z" }
  ],
  "food_orders": [
    { "order_id": 140, "booking_id": 310, "room_number": "204",
      "order_time": "2026-09-16T08:30:00.000Z", "status": "Served",
      "total_amount": "260.00" }
  ]
}
```

---

## Roles

| Role | Can do |
|---|---|
| **Admin** | Everything, including accounts and roles |
| **Manager** | Everything operational; staff records; view accounts |
| **Receptionist** | Guests, bookings, check-in/out, payments, invoices |
| **Housekeeping** | Cleaning tasks, room status, inventory, closing faults |
| **Restaurant** | Food orders, **menu management** (categories, items, prices, availability), and enough booking data to know who is in a room |
| **Accountant** | Invoices, payments, refunds; read-only elsewhere |

Any member of staff can **report** a fault — a waiter who sees a broken lamp
should not have to find a manager — but only maintenance and management close
one, because closing it puts the room back on sale.

Enforced by `requireRole()` on the server. The frontend hides links a role
cannot use, which is convenience, not security: anyone can edit JavaScript in
their own browser. `test-authz.js` checks all 59 endpoints against all 5
non-Admin roles.

---

## State machines

```
BOOKING    Confirmed -> CheckedIn -> CheckedOut
                \-> Cancelled

ROOM       Available -> Reserved -> Occupied -> Cleaning -> Available
                  ^                                            |
                  +--------------------------------------------+
           Maintenance -> Cleaning -> Available

HOUSEKEEPING   Pending -> InProgress -> Completed
MAINTENANCE    Open -> InProgress -> Resolved
FOOD ORDER     Pending -> Preparing -> Served   (Cancelled from either)
PAYMENT        Pending -> Completed -> Refunded
                      \-> Failed
```

`Occupied` and `Reserved` are never set by hand — they are consequences of
check-in and of booking. Letting a person assert them is how the room table and
the bookings table start contradicting each other.

Completing a housekeeping task is the only route from `Cleaning` back to
`Available`, and it is refused while a guest is checked in, a fault is open, or
another clean is outstanding.

---

## Known assumptions

These are real limits of the current implementation, not oversights:

- **Menu prices are authoritative and stamped.** A food order sends only
  `{ menu_item_id, quantity }`; the server reads the price from `menu_items`,
  writes it onto the order line, and totals from the lines. Changing a menu
  price later never reprices an order already placed — the line keeps the name
  and price it was charged. Menu management (categories, items, availability) is
  limited to Admin, Manager and Restaurant; Reception and Housekeeping can read
  the menu but cannot reprice it.
- **The token lives in `localStorage`**, readable by any JavaScript on the page,
  so one XSS bug leaks every session. An `httpOnly` cookie with CSRF protection
  is the upgrade. Mitigations in place: 8-hour expiry, immediate revocation on
  disable, and a password change invalidating every existing token.
- **One invoice per booking.** Amending a raised invoice means cancelling and
  re-raising.
- **No partial refunds.** A payment is refunded whole, or not at all.
- **Rates are per room, not seasonal.** No rate calendar.
- **Single property.** No chain or multi-hotel concept anywhere in the schema.
- **Dates are timezone-free.** `check_in` and `check_out` are `DATE` columns and
  cross the wire as `"2026-09-13"`, never as timestamps. Deliberate: a date has
  no time and no zone, and converting one to an instant is how a booking moves a
  day when the server and the front desk are in different timezones.
