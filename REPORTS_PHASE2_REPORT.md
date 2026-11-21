# HMS — Management Reports (Phase 2) — Implementation Report

Phase 2 only: revenue trend + room performance. Phase 1 was not redesigned, no
business rules changed, no schema change, no migration. Phase 3 not started.

## Files changed

**Backend**
- `backend/src/services/report.service.js` — extracted the shared `parseWindow()`
  guard (from < to, ≤ 366 days) out of `summary()`, then added
  `revenueSeries({from,to,granularity})` and `roomPerformance({from,to})`.
  `summary()` itself is untouched apart from calling the extracted helper.
- `backend/src/controllers/report.controller.js` — added `revenue` and `rooms`
  handlers sharing one `window(req)` date validator.
- `backend/src/routes/report.routes.js` — two routes under the existing
  `requireRole("Manager","Accountant")` guard (Admin implicit).
- `backend/test-reports.js` — Phase 2 block appended; Phase 1 block untouched
  and now acts as regression.
- `backend/test-authz.js` — matrix rows for both new endpoints.

**Frontend**
- `frontend/src/pages/Reports.jsx` — extended only. Added a stacked revenue
  trend chart with a day/month selector and the room-performance tables
  (by type and by room), each with its own loading / empty / error state. The
  Phase 1 KPI cards are unchanged.
- `frontend/uitest2.mjs` — five browser checks for the chart, legend,
  granularity selector, tables, and month re-query.

**Docs**
- `README.md` — both endpoints, response shapes, and the two revenue bases.

## API response shapes

```
GET /api/reports/revenue?from=YYYY-MM-DD&to=YYYY-MM-DD&granularity=day|month
```
```jsonc
{
  "from": "2026-09-18", "to": "2026-09-21",
  "granularity": "day", "window_days": 3,
  "buckets": [
    { "period": "2026-09-18", "room_revenue": "28000.00", "food_revenue": "560.00",
      "tax": "3357.20", "discounts": "0.00", "total_revenue": "31917.20", "invoices": 6 },
    { "period": "2026-09-19", "room_revenue": "0", "food_revenue": "0",
      "tax": "0", "discounts": "0", "total_revenue": "0", "invoices": 0 }
  ]
}
```
`granularity` defaults to `day`; anything other than `day`/`month` is a 400.
Month buckets are labelled by the first of the month.

```
GET /api/reports/rooms?from=YYYY-MM-DD&to=YYYY-MM-DD
```
```jsonc
{
  "from": "2026-09-01", "to": "2026-09-19", "window_days": 18,
  "by_type": [
    { "room_type": "Deluxe", "room_count": 8, "nights_available": 144,
      "nights_sold": 5, "room_revenue": "13000.00",
      "occupancy_percent": "3.47", "adr": "2600.00", "revpar": "90.28" }
  ],
  "rooms": [
    { "room_id": 4, "room_number": "201", "room_type": "Suite",
      "price_per_night": "5000.00", "nights_available": 18, "nights_sold": 1,
      "room_revenue": "4000.00", "occupancy_percent": "5.56",
      "adr": "4000.00", "revpar": "222.22" }
  ]
}
```
Money and ratios are Postgres `numeric` serialised as strings; counts are
integers. Both endpoints: Admin/Manager/Accountant allowed; Receptionist,
Housekeeping and Restaurant get 403; no token gets 401.

## Revenue definition — unchanged from Phase 1

Buckets use the identical billed-revenue definition: room = Σ(nights × rate),
food = Σ(invoice.subtotal) − room, tax/discounts from the invoice, total =
Σ(grand_total). `food_orders` is **never** summed separately, so
`total = room + food + tax − discounts` holds in **every bucket**, and the
buckets **sum exactly** to `/reports/summary` for the same window. Both are
asserted by tests.

## Test results

| | Before Phase 2 | After | Failures |
|---|---|---|---|
| Backend | 905 | **971** | 0 |
| Browser | 95 | **100** | 0 |

Backend: schema 45, api 44, guests 63, bookings 57, auth 56, fixes 77,
**authz 451** (+12, two endpoint rows), security 31, menu 33, calendar 21,
**reports 93** (+54). Browser: uitest 24, **uitest2 76** (+5). `eslint` clean,
`vite build` clean. Run on a freshly migrated + seeded database.

Phase 2 test coverage: daily and monthly aggregation; bucket count / ordering /
zero-fill; per-bucket identity; buckets reconcile to Phase 1 (room, food, tax,
discounts, total); one-day window; future window zero-filled; room
nights_available = window_days; nights_sold ≤ available; occupancy, ADR and
RevPAR each recomputed from the raw numbers; RevPAR ≤ ADR; by_type reconciles
with the per-room rows; room-nights match the Phase 1 occupancy basis; empty
period; every date/window/granularity guard; and authorization for both
endpoints. The Phase 1 block runs unchanged as regression.

## Bug found and fixed during testing

The first run failed 4 of the new assertions and exposed a **real bug**, not a
test problem: in the room-performance query, a `LEFT JOIN` miss leaves every
`b.*` column NULL, and **Postgres's `LEAST`/`GREATEST` ignore NULLs** — so
`LEAST(NULL, to) - GREATEST(NULL, from)` silently returned the whole window and
**every room with no bookings read as 100% occupied**. It inflated occupancy from
a true 25.56% to 75.56% (23 real nights + 45 phantom). Fixed by guarding the
measurement with `CASE WHEN b.booking_id IS NULL THEN 0 ELSE …`, with a comment
explaining why the CASE is load-bearing. Phase 1's summary was never affected —
it uses an INNER JOIN. After the fix the two agree exactly.

## Remaining limitations

- **Two revenue bases coexist, by design.** The summary's `room_revenue` is
  *billed* (dated by `invoice.generated_at`); `/reports/rooms.room_revenue` is
  the *stay* basis (nights sold × rate), which is what ADR/RevPAR are defined on.
  They will not match for the same window, and shouldn't. Both the README and
  the page state this.
- **Month buckets are whole calendar months.** A window starting mid-month puts
  those days into that month's bucket, so the first/last bucket of a partial
  window is not a full month.
- The Phase 1 caveats still apply unchanged: the room/food split is
  reconstructed from the room's *current* `price_per_night` (no historical rate
  snapshot); `outstanding` is a live snapshot; cancellations are dated by
  `check_in`.
- The chart has no CSV/table export and no dark mode (the app is light-only).
  Not requested; noted for completeness.
- Phase 3 not started.
