# HMS — Guest 360 Audit (no code changed)

Audit only, ahead of the Guest 360 / Guest Profile feature. Nothing was
modified. The goal: know exactly what the system can already return for a guest,
so the new view reuses existing code instead of duplicating (or breaking) it.

**Headline:** almost everything Guest 360 needs is already stored and already
retrievable. Every field in the spec exists in the schema today, and every
relationship (guest → bookings → payments / invoices / food orders) is already
a foreign key **and already indexed**. The only real gap is that three of those
histories can currently be fetched *per booking* but not *per guest* in one
call — so the feature is one thin read-only aggregation endpoint, not a data
model change.

---

## Data-group availability at a glance

| Guest 360 section | Stored? | Retrievable today? | How |
|---|---|---|---|
| Guest details (name, phone, email, address, id_type, id_number, created) | ✅ all 7 | ✅ directly | `GET /api/guests/:id` |
| Current stay (active booking, room, dates, status) | ✅ | ✅ (derive) | `GET /api/bookings?guest_id=:id`, filter `CheckedIn` |
| Booking history (room, dates, status, adults/children) | ✅ | ✅ directly | `GET /api/bookings?guest_id=:id` |
| Payment history (amount, method, status, ref, date) | ✅ | ⚠️ per-booking only | `GET /api/payments?booking_id=…` (no guest filter) |
| Invoice history (subtotal, gst, discount, grand total, date) | ✅ | ⚠️ per-booking only | `GET /api/invoices/:bookingId` (no guest/list filter) |
| Food-order history (date, room, status, total) | ✅ | ⚠️ per-booking only | `GET /api/food-orders?booking_id=…` (no guest filter) |

"⚠️ per-booking only" = the data is fully reachable, but keyed by `booking_id`,
so assembling it for a guest means first listing the guest's bookings, then one
call per booking. That is the N+1 the new endpoint should remove.

---

## 1. What already exists

**Schema (`migrations/003_guests.sql`)** — the `guests` table already has every
detail field the spec lists:

```
guest_id, full_name, phone, email, address, id_type, id_number, created_at
```

Indexed on `phone`, `LOWER(full_name)`, `LOWER(email)`. Phone is deliberately
**not** unique (families/switchboards share numbers; duplicates are surfaced,
not blocked).

**Guest service (`src/services/guest.service.js`)**
- `getGuest(id)` → the full detail row.
- `listGuests({search, page, limit})` → paginated list with `COUNT(*) OVER ()`.
- `guestHistory(id)` → **already a mini stay-history**: per booking it returns
  `booking_id, check_in, check_out, booking_status, room_number, room_type`, and
  `paid` (sum of Completed payments). 404s early if the guest doesn't exist.
- `searchDuplicates` / `createGuest` (with `force`) / `updateGuest` /
  `deleteGuest` (refuses if the guest has any booking — history is protected).

**Bookings (`src/services/booking.service.js`)**
- `listBookings(query)` **already accepts `guest_id`** (`AND ($2::int IS NULL OR
  b.guest_id = $2)`) and returns, per booking: `booking_id, check_in,
  check_out, booking_status, adults, children, special_request, guest_name,
  guest_phone, room_number, room_type`. → This alone covers **Current stay** and
  **Booking history** including adults/children.
- `getBooking(id)` **already assembles a per-booking 360**: the booking plus its
  `payments[]`, its `invoice`, and its `food_orders[]`. Guest 360 is essentially
  this rolled up across all of a guest's bookings.

**Payments (`src/services/payment.service.js`)**
- Table columns: `payment_id, booking_id, amount, payment_method,
  payment_status, transaction_id, paid_at, status_changed_at, status_changed_by,
  status_reason, recorded_by` — every payment field the spec wants is stored.
- `listPayments({booking_id})` joins guest + room and returns amount, method,
  status, guest_name, room_number (+ recorder). Filter is `booking_id` only.

**Invoices (`src/services/invoice.service.js`)**
- Columns: `invoice_id, booking_id, subtotal, gst, gst_percent, discount,
  grand_total, generated_at, generated_by` — every invoice field the spec wants.
- `getInvoiceByBooking(bookingId)` returns the invoice + guest + room + its food
  orders. `listInvoices` exists but filters by **date**, not guest/booking.

**Food orders (`src/services/food.service.js`)**
- `listOrders({status, booking_id})` returns `order_id, booking_id, room_id,
  order_time, total_amount, status, room_number, guest_name, item_count`. Filter
  is `booking_id` (and status) only.

**Frontend (`src/pages/Guests.jsx`)** — a `GuestDetail` modal **already exists**
and already shows a partial Guest 360: a Details card (phone, email, id_type +
id_number, address, created_at) and a Stay-history table (booking #, dates,
room, status) sourced from `/guests/:id/history`. It does **not** yet show
payments, invoices, food orders, or a highlighted current stay.

**Authorization (`src/routes/guest.routes.js` + middleware)**
- Guest reads (`canRead`) = **Manager, Receptionist, Accountant** (+Admin
  implicitly). Writes = Manager, Receptionist. Delete = Manager. Admin passes
  every guard by design.

**Tests**
- `test-guests.js` (30 checks): create/update/validation, §14 duplicate
  detection, search-before-create, **stay history**, and delete-protection
  (a guest with bookings cannot be deleted).
- `test-bookings.js`: asserts a completed stay "appears in guest history" and
  exercises the `guest_id` booking filter path.
- `test-authz.js`: guests + bookings + payments + invoices + food-orders all
  covered per role.

---

## 2. What is missing

Nothing at the data layer. What's missing is **guest-scoped retrieval** and a
**single assembled response**:

- No `guest_id` filter on `listPayments` (only `booking_id`).
- No `guest_id`/`booking_id` filter on `listInvoices` (only a date filter).
- No `guest_id` filter on `listOrders` (only `booking_id`/status).
- No single "everything about this guest" endpoint. Today the client would do:
  `GET /bookings?guest_id` → then, per booking, `GET /payments?booking_id`,
  `GET /invoices/:bookingId`, `GET /food-orders?booking_id`. That's the N+1.
- Frontend: `GuestDetail` lacks payment/invoice/food sections and a
  current-stay highlight; its history table omits adults/children (the data is
  already available from the bookings API, just not shown).

No missing **fields**, no missing **tables**, no missing **relationships**.

---

## 3. Which existing APIs can be reused

| Need | Reuse |
|---|---|
| Guest details | `GET /api/guests/:id` (`getGuest`) |
| Booking history + adults/children + room/dates/status | `GET /api/bookings?guest_id=:id` (`listBookings`) |
| Current stay | same call, filter `booking_status = 'CheckedIn'` |
| Stay history w/ paid total | `GET /api/guests/:id/history` (`guestHistory`) |
| Per-booking payments/invoice/food rollup (reference implementation) | `getBooking(id)` in `booking.service.js` |
| Payments for a booking | `GET /api/payments?booking_id=…` |
| Invoice for a booking | `GET /api/invoices/:bookingId` |
| Food orders for a booking | `GET /api/food-orders?booking_id=…` |

The join patterns for all three histories already exist in the services above —
the new work is re-keying them from `booking_id` to `guest_id`, which the
bookings service already demonstrates.

---

## 4. Which new API, if any, is actually needed

**One read-only endpoint**, and it belongs on the guest resource:

```
GET /api/guests/:id/overview        (a.k.a. /360)
```

Returning a single object:

```jsonc
{
  "guest":       { ...detail fields... },
  "current_stay": { booking_id, room_number, check_in, check_out, booking_status } | null,
  "bookings":    [ { booking_id, room_number, room_type, check_in, check_out,
                     booking_status, adults, children } ],
  "payments":    [ { payment_id, booking_id, amount, payment_method,
                     payment_status, transaction_id, paid_at } ],
  "invoices":    [ { invoice_id, booking_id, subtotal, gst, discount,
                     grand_total, generated_at } ],
  "food_orders": [ { order_id, booking_id, room_number, order_time,
                     status, total_amount } ]
}
```

Implement it as a new `guestOverview(id)` in `guest.service.js` that runs a
handful of `guest_id`-scoped queries and shapes the result — mirroring how
`getBooking` already bundles a single booking. Wire it through
`guest.controller.js` and add the route with the existing `canRead` guard.

**Lighter alternative** (also valid): add optional `guest_id` filters to
`listPayments`, `listInvoices`, and `listOrders`, and let the frontend make 4
parallel calls. This is less code but keeps the N+1 shape (4 round-trips vs 1)
and spreads the "what is a guest owed" logic across the client. **Recommendation:
the single `guestOverview` endpoint** — one round-trip, one place for the
authorization decision, and it matches the existing `getBooking` precedent.

Either way: **no new write endpoints**, and nothing that changes existing
guest/booking/payment/invoice/food behaviour.

---

## 5. Recommended database queries / joins

All keyed off `guest_id`, all over existing indexed FKs. Four small reads inside
one service call (parameter `$1` = guest_id):

```sql
-- guest
SELECT guest_id, full_name, phone, email, address, id_type, id_number, created_at
  FROM guests WHERE guest_id = $1;

-- bookings (history + current stay in one; current = WHERE booking_status='CheckedIn')
SELECT b.booking_id, b.check_in, b.check_out, b.booking_status,
       b.adults, b.children, r.room_number, r.room_type
  FROM bookings b
  JOIN rooms r ON r.room_id = b.room_id
 WHERE b.guest_id = $1
 ORDER BY b.check_in DESC;

-- payments (join through bookings)
SELECT p.payment_id, p.booking_id, p.amount, p.payment_method,
       p.payment_status, p.transaction_id, p.paid_at
  FROM payments p
  JOIN bookings b ON b.booking_id = p.booking_id
 WHERE b.guest_id = $1
 ORDER BY p.paid_at DESC;

-- invoices (join through bookings)
SELECT i.invoice_id, i.booking_id, i.subtotal, i.gst, i.gst_percent,
       i.discount, i.grand_total, i.generated_at
  FROM invoices i
  JOIN bookings b ON b.booking_id = i.booking_id
 WHERE b.guest_id = $1
 ORDER BY i.generated_at DESC;

-- food orders (join through bookings)
SELECT fo.order_id, fo.booking_id, fo.room_id, fo.order_time,
       fo.status, fo.total_amount, r.room_number
  FROM food_orders fo
  JOIN bookings b ON b.booking_id = fo.booking_id
  JOIN rooms    r ON r.room_id    = fo.room_id
 WHERE b.guest_id = $1
 ORDER BY fo.order_time DESC;
```

A single `bookings`-anchored `LEFT JOIN` fan-out is possible but would multiply
rows (a booking with 3 payments × 2 food orders = 6 rows) and need
de-duplication in JS — so separate scoped reads are cleaner and, given the
indexes, cheaper.

---

## 6. Authorization requirements

Gate the new endpoint with the **existing guest `canRead`**: Manager,
Receptionist, Accountant (+Admin). This is safe because it is a subset of every
sub-section's own read permission:

| Data in the 360 | Roles allowed to read it today |
|---|---|
| Guests | Manager, Receptionist, Accountant |
| Bookings | Manager, Receptionist, Accountant, Restaurant |
| Payments | Manager, Accountant, Receptionist |
| Invoices | Manager, Accountant, Receptionist |
| Food orders | Manager, Restaurant, Receptionist, Accountant |

The intersection is exactly {Manager, Receptionist, Accountant} — so any role
allowed to open the 360 is already independently allowed to read every part of
it. **No privilege escalation.** Do **not** widen it to Housekeeping (no guest
access) or Restaurant (no guest/payment/invoice access); doing so would leak
financial data. Keep the backend as the authority — the frontend hiding a tab is
not authorization, exactly as the rest of HMS already treats it.

---

## 7. Test coverage already present

- `test-guests.js` (30): CRUD + validation, §14 duplicate detection, search,
  **stay history**, delete-protection.
- `test-bookings.js`: stay appears in guest history; `guest_id` booking filter.
- `test-authz.js`: guests/bookings/payments/invoices/food-orders × every role.

**Gap:** nothing tests a guest-scoped payment/invoice/food aggregation, because
no such endpoint exists yet. When `GET /api/guests/:id/overview` is built it will
need: (a) a shape test (all six sections present, current stay correct), (b) an
authz row (allow = Manager/Receptionist/Accountant; 403 for Housekeeping/
Restaurant), and (c) a "no bookings" guest returns empty arrays, not a 404 on
the sub-sections.

---

## 8. Performance concerns

- The chain is **fully indexed**: `idx_bookings_guest (guest_id)`,
  `idx_payments_booking (booking_id)`, `invoices.booking_id` UNIQUE,
  `idx_food_orders_booking (booking_id)`. The four scoped reads are index scans
  over a handful of rows per guest — negligible.
- The concern to avoid is the **N+1** in the alternative (client loops bookings
  and fires per-booking calls). The single `guestOverview` endpoint fixes this
  with a fixed 4–5 queries regardless of how many bookings the guest has.
- A guest with a very long history returns proportionally more rows; if that
  ever matters, cap or paginate the payments/food arrays. Not needed at current
  scale.
- Money stays `NUMERIC` and crosses the wire as strings (existing convention) —
  the 360 must not sum amounts in JavaScript floats; let Postgres total, exactly
  as billing already does.

---

## 9. Can it be implemented without schema changes?

**Yes — no schema change of any kind.** Every field the spec lists is already
stored, every relationship already exists as a foreign key, and every join the
feature needs is already indexed. Guest 360 is a **read-only presentation
layer** over data the system already captures: one new aggregation endpoint
(reusing patterns already in `booking.service.js`) plus frontend sections added
to the existing `GuestDetail` modal. No migration, no new table, no new column,
no new index.

---

### Suggested scope when implementation is approved (not done here)

1. `guestOverview(id)` in `guest.service.js` (the five queries above).
2. `overview` controller + `GET /api/guests/:id/overview` route under `canRead`.
3. Extend the frontend `GuestDetail` modal: current-stay highlight + Payments,
   Invoices, Food-orders sections; add adults/children to the history table.
4. Tests: shape, authz row, empty-guest case.
5. Docs: one API section in the README.

Stopping here — audit only.
