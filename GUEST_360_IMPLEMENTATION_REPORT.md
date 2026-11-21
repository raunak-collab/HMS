# HMS — Guest 360 / Guest Profile — Implementation Report

Implemented exactly as scoped: one read-only guest overview endpoint plus an
extension of the existing guest detail view. No schema change, no migration, no
change to auth/booking/payment/invoice/restaurant business rules.

## IMPLEMENTED

**Backend**
- `guestOverview(id)` in the existing `src/services/guest.service.js`: verifies
  the guest exists (404 if not), then runs four `guest_id`-scoped reads **in
  parallel** (`Promise.all`) over the existing indexed foreign keys — bookings,
  payments, invoices, food orders — and derives `current_stay` from the
  `CheckedIn` booking already in hand. No per-booking loop (no N+1), and no
  money is added or converted in JavaScript — stored NUMERIC amounts are passed
  through as the strings Postgres returns.
- `overview` controller in `src/controllers/guest.controller.js` (thin).
- Route `GET /api/guests/:id/overview` in `src/routes/guest.routes.js`, placed
  before `/:id` and guarded by the existing `canRead`.

**Frontend**
- Extended the existing `GuestDetail` modal in `src/pages/Guests.jsx` (did not
  build a new architecture). It now makes one call to `/guests/:id/overview` and
  renders: Details, a prominent **Current Stay** panel (or "No active stay"),
  Booking History (now with **Adults/Children**), Payment History, Invoice
  History and Food Order History — each with its own empty state. Built entirely
  from the existing UI components (`Card`, `Table`, `Badge`, `Detail`, `money`).

**Tests**
- `test-guests.js`: +33 checks — shape (all six sections), current stay,
  associated history, empty-guest (200 with empty arrays + `current_stay:null`),
  missing-guest 404, and **isolation** (guest A's overview contains none of
  guest B's bookings/payments/invoices/food orders).
- `test-authz.js`: +1 endpoint row for `/api/guests/:id/overview` (allow
  Manager/Receptionist/Accountant; 403 Housekeeping/Restaurant; 401 no token).
- `uitest2.mjs`: +8 browser checks — open a guest, verify all six sections and
  empty states render, no error banner, no console errors.
- Two pre-existing flaky assertions in last session's *menu* block of
  `uitest.mjs` were made deterministic (added explicit waits for the async
  content instead of racing it). No check was removed or weakened.

**Docs**
- README: added the route to the guests group and a full "Guest 360" section —
  authorization, response shape, and a worked example response.

## API

```
GET /api/guests/:id/overview
```

**Authorization:** existing guest `canRead` — Admin, Manager, Receptionist,
Accountant. Denied: Housekeeping, Restaurant (403). Unauthenticated: 401.
Missing guest: 404 (normal `{error, message}` shape, no SQL leaked). Guest with
no history: 200 with empty arrays and `current_stay: null`.

**Response**

```jsonc
{
  "guest":        { guest_id, full_name, phone, email, address, id_type, id_number, created_at },
  "current_stay": { booking_id, room_number, check_in, check_out, booking_status } | null,
  "bookings":     [ { booking_id, room_number, room_type, check_in, check_out, booking_status, adults, children } ],
  "payments":     [ { payment_id, booking_id, amount, payment_method, payment_status, transaction_id, paid_at } ],
  "invoices":     [ { invoice_id, booking_id, subtotal, gst, gst_percent, discount, grand_total, generated_at } ],
  "food_orders":  [ { order_id, booking_id, room_number, order_time, status, total_amount } ]
}
```

## TEST RESULTS

Run on a freshly migrated + seeded database (Postgres 16), server live.

| | Previous | New | Failures |
|---|---|---|---|
| Backend checks | 794 | **833** | 0 |
| Browser checks | 70 | **78** | 0 |

Backend breakdown (new): schema 45, api 44, **guests 63** (was 30, +33),
bookings 57, auth 56, fixes 77, **authz 427** (was 421, +6), security 31,
menu 33. Browser: uitest 24, **uitest2 54** (was 46, +8). Frontend `eslint`
clean, `vite build` clean.

The new Guest 360 checks that pass include the two the spec stressed most:
**empty guest** (found, 200, empty arrays, `current_stay: null` — not a 404) and
**isolation** (guest A's overview provably contains none of guest B's data).

## REGRESSION

Every existing HMS module still passes: schema, guests, rooms, bookings,
check-in/out, payments, invoices, housekeeping, restaurant/menu, inventory,
maintenance, auth, authorization and security — all green, 0 failures, at or
above the prior baseline. No existing test was removed or weakened; the only
edits to existing tests were race-hardening two menu-flow browser assertions and
adding the new coverage above.

## DATABASE

**No schema change of any kind.** No migration was created; the schema remains
17 migrations. No table, column, index or constraint was added. The endpoint
reads existing data over existing indexed foreign keys
(`idx_bookings_guest`, `idx_payments_booking`, `invoices.booking_id` UNIQUE,
`idx_food_orders_booking`).

## KNOWN LIMITATIONS

- The overview returns full history arrays with no pagination. Fine at current
  scale; a guest with an unusually long history returns proportionally more
  rows. If that ever matters, cap or paginate the payments/food arrays — no
  schema change needed.
- Test-harness note (pre-existing, not introduced here): `test-schema.js` runs
  first in `test:all` and assumes the database already contains at least one
  guest, booking and food order (it reads existing rows to probe constraints).
  On a *pristine* seed — which creates no guests/bookings — it reports NOT-NULL
  errors until some booking data exists. Real databases and any DB where the
  other suites have run already satisfy this. It is unrelated to Guest 360 and
  was left untouched per the "don't modify unrelated tests" constraint.

No other limitations. The feature is complete and verified.
