# HMS — Management Reports (Phase 1) — Implementation Report

Phase 1 only: one read-only `GET /api/reports/summary` endpoint + a Reports
page. No database change, no migration, no change to booking/payment/invoice
rules, no change to the existing operational Dashboard. Phase 2 (revenue chart /
room performance) intentionally NOT built.

## The revenue definition (and the no-double-count proof)

Revenue is **billed revenue** — the invoices whose `generated_at` falls in the
window. An invoice's `subtotal` **already includes food** (`lib/billing.js`
`chargesFor`: `subtotal = room_charge + food_total`), so the split is taken
**from** that subtotal, never added on top of it:

```
room_revenue  = Σ (nights × price_per_night)        -- room part
food_revenue  = Σ invoice.subtotal − room_revenue   -- the remainder
tax           = Σ invoice.gst
discounts     = Σ invoice.discount
total_revenue = Σ invoice.grand_total
```

The DB enforces `grand_total = subtotal + gst − discount`
(`invoices_total_check`), so this identity holds **exactly**:

```
total_revenue = room_revenue + food_revenue + tax − discounts
```

Food therefore appears **once**, inside the invoiced subtotal, and is never
summed a second time from `food_orders`. That is the proof it is not
double-counted — and it is asserted by an automated test on the live aggregate.

`payments_collected` is a **cash** figure — Completed payments by `paid_at` —
independent of invoice totals. `outstanding` is a **snapshot** of receivables
now, using the exact `settlementFor` definition. `occupancy_percent`, `ADR`,
`RevPAR` are the standard occupancy KPIs on the room-night basis over the
window. All money is Postgres `numeric` returned as strings; nothing is added in
JavaScript.

## Changed files

**Backend (new)**
- `backend/src/services/report.service.js` — `summary({from,to})`: six
  independent aggregates in `Promise.all` + one ratios query; window `[from,to)`,
  `from < to`, ≤ 366 days; no N+1; reuses the billing definitions.
- `backend/src/controllers/report.controller.js` — validates `from`/`to` via the
  existing `dateOnly`.
- `backend/src/routes/report.routes.js` — `GET /summary` under
  `requireRole("Manager","Accountant")` (Admin implicit).
- `backend/test-reports.js` — **new suite, 39 checks**.

**Backend (edited)**
- `backend/src/routes/index.js` — mounts `/reports`.
- `backend/test-authz.js` — reports row in the authorization matrix.
- `backend/package.json` — `test:reports` + included in `test:all`.
- `README.md` — documented the endpoint and the revenue rule.

**Frontend**
- `frontend/src/pages/Reports.jsx` — **new**. Date-range picker + KPI cards
  (total/room/food revenue, tax, discounts; payments collected, outstanding;
  occupancy, ADR, RevPAR) + activity counts (bookings created, arrivals,
  departures, cancellations). Existing UI kit; `money`/`date` helpers.
- `frontend/src/lib/permissions.js` — NAV entry `/reports` (Admin, Manager,
  Accountant).
- `frontend/src/App.jsx` — Reports import + route.
- `frontend/uitest.mjs` — Admin sidebar count 13 → 14.
- `frontend/uitest2.mjs` — Reports in the module sweep + a Reports block.

The operational Dashboard (`Dashboard.jsx`) was **not touched**.

## API

```
GET /api/reports/summary?from=YYYY-MM-DD&to=YYYY-MM-DD
```
Allowed: Admin, Manager, Accountant. Denied (403): Receptionist, Housekeeping,
Restaurant. No token → 401. Missing/invalid dates, `from >= to`, or a window
> 366 days → 400. Returns: `room_revenue, food_revenue, total_revenue, tax,
discounts, payments_collected, outstanding, bookings_created, arrivals,
departures, cancellations, occupancy_percent, ADR, RevPAR` (+ `from`, `to`,
`window_days`).

## Test results

Run on a freshly migrated + seeded database, server live.

| | Baseline | New | Failures |
|---|---|---|---|
| Backend | 860 | **905** | 0 |
| Browser | 86 | **95** | 0 |

Backend breakdown (new): schema 45, api 44, guests 63, bookings 57, auth 56,
fixes 77, **authz 439** (+6), security 31, menu 33, calendar 21,
**reports 39** (new). Browser: uitest 24, **uitest2 71** (+9). Frontend `eslint`
clean, `vite build` clean.

`test-reports.js` proves, using **before/after deltas** (so shared-DB data can't
skew the numbers): room/food/total revenue rise by exactly a known stay's
charges; the **identity** `total = room + food + tax − discounts` holds on the
full aggregate (no double-count); payments_collected rises by the actual payment
(cash basis); outstanding rises by `grand_total − payment` (settlement basis);
booking/arrival/departure/cancellation counts move correctly (a cancelled stay
counts as a cancellation, not an arrival); occupancy ∈ [0,100], ADR/RevPAR ≥ 0,
and RevPAR ≤ ADR; an **empty period returns zeros**; and every guard
(missing/invalid dates, `from>=to`, > 366 days) plus authorization
(401 no-token, 403 Housekeeping/Receptionist, 200 Accountant) is enforced.

## Regression

Every existing suite stayed green — schema, api, guests, bookings, auth, fixes,
authz, security, menu, calendar — plus the new reports suite. No existing test
was removed or weakened. Existing booking/payment/invoice business rules,
authentication, and the operational Dashboard are unchanged.

## Database

**No schema change.** No migration, table, column, index, or constraint. The
endpoint aggregates existing data over existing indexes
(`idx_invoices_generated_at`, `idx_payments_paid_at`, `idx_bookings_dates`).

## Notes / limitations (honest)

- **Window is half-open `[from, to)`** — `to` is exclusive. The UI labels this
  ("To — excluded; e.g. 1 Oct for all of September").
- **`outstanding` is a snapshot** (what is owed as of now), not a
  period-bounded figure — the standard meaning of receivables. Documented in the
  code and on the page.
- **`cancellations`** are counted by the cancelled booking's `check_in` in the
  window (there is no cancellation timestamp in the schema); a true cancellation
  timeline would need a schema change and is out of Phase 1.
- **`room_revenue`** uses the room's current `price_per_night`; the system has
  no flow that edits a rate after an invoice is raised, so the room/food split
  is stable. Documented in `report.service.js`.
- Phase 2 (revenue time-series chart, room-type performance) is **not** built,
  as instructed.

Phase 1 implemented, tested, and verified. Stopping here.
