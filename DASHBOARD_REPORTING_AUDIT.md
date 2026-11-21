# HMS — Management Dashboard & Reporting Audit (no code changed)

Audit only, ahead of a Management Dashboard & Reporting feature. Nothing was
modified. The existing booking/room/payment/invoice/food/inventory/maintenance/
housekeeping implementation is the source of truth.

**Headline.** HMS already has a strong *operational* dashboard — a live "right
now" snapshot (room status, today's arrivals/departures, outstanding invoices,
low stock, open faults, pending cleans), every figure from a real endpoint. What
is missing is *analytical reporting over a time period*: revenue for a date
range and over time, occupancy rate / ADR / RevPAR, room performance, restaurant
sales, and cash collected in a window. **All of it is derivable from existing
tables with existing indexes — no schema change is required.** The gap is a
small set of read-only aggregate endpoints, not new data.

The only standing aggregate endpoint today is `GET /api/rooms/stats` (room
status counts). Two list endpoints already accept a date range
(`/api/invoices?from&to`); most others do not, and none pre-aggregate.

---

## Area-by-area

Format per area: **exists · API/query · missing · schema? · useful for Mgr/Admin**

### Dashboard metrics (the "now" board)
- **Exists:** the frontend `Dashboard.jsx` composes a live board and every tile
  comes from a real endpoint (no mocked numbers).
- **API/query:** `/rooms/stats`, `/bookings/today`, `/invoices`,
  `/inventory/low-stock`, `/maintenance?status=Open`, `/housekeeping?status=Pending`.
- **Missing:** nothing operational. There is no *reporting* layer (periods,
  trends, KPIs over time).
- **Schema?** No.
- **Useful:** keep the operational board as-is; add a separate **Reports** view.

### Revenue
- **Exists:** per-booking charges (room-nights + food, pre-tax) and grand totals
  via `lib/billing.js` (`chargesFor`, `applyTax`) and raised invoices
  (`invoices.grand_total`, `subtotal`, `gst`, `discount`). Invoices are listable
  by date: `GET /api/invoices?from&to` returns each invoice with `paid`/`balance`.
- **API/query:** `/api/invoices?from&to` (per-invoice; a client could sum);
  `billing.js` for per-booking math; `food_orders.total_amount` for F&B.
- **Missing:** a **revenue total for a period** and a **revenue time series**
  (daily/monthly), split room vs food; nothing aggregates it server-side.
- **Schema?** No — `SUM`/`DATE_TRUNC` over `invoices`/`bookings`/`food_orders`.
- **Useful:** yes — the single highest-value report.

### Occupancy
- **Exists:** occupancy **right now** — `rooms/stats` gives Occupied/total, and
  the dashboard shows "Occupancy today %" (Occupied ÷ total, computed client-side).
- **API/query:** `/rooms/stats`.
- **Missing:** occupancy **rate over a period** (room-nights sold ÷ available
  room-nights), and a trend line. ADR (avg daily rate) and RevPAR are not
  computed anywhere.
- **Schema?** No — `generate_series(from, to)` joined to overlapping bookings,
  divided by room count; ADR/RevPAR from booking nights × `price_per_night`.
- **Useful:** yes — occupancy %, ADR and RevPAR are the core hotel KPIs.

### Bookings
- **Exists:** full list with filters — `status`, `guest_id`, `room_id`, and a
  date window `from/to` (overlap); paginated with a `total_count`.
- **API/query:** `GET /api/bookings?status=&from=&to=` (+ `/bookings/calendar`).
- **Missing:** **counts by status over a period**, bookings *created* per day,
  and a **cancellation rate**. The list can be counted client-side but there is
  no aggregate.
- **Schema?** No — `GROUP BY booking_status` / `DATE_TRUNC(check_in)`.
- **Useful:** moderate — booking volume and cancellation rate.

### Check-ins / check-outs
- **Exists:** **today's** arrivals and departures (`todayMovements`).
- **API/query:** `GET /api/bookings/today` → `{ arrivals, departures }`.
- **Missing:** arrival/departure **counts over a period** (throughput), and
  historical check-in/out volume. `booking_status` records the current state but
  there is **no timestamped audit** of when a check-in/out happened — so
  "check-ins on the 12th" can only be approximated by `check_in`/`check_out`
  *dates*, not the actual action time.
- **Schema?** Counts by scheduled date: **no**. A true check-in/out *event log*
  (who/when) **would** need a new column/table — out of scope; approximate with
  the booking dates instead.
- **Useful:** moderate — daily arrival/departure counts for staffing.

### Payments / outstanding balances
- **Exists:** payment list (filter by `booking_id`, `payment_status`,
  `payment_method`), per-booking balance (`/payments/balance/:id`,
  `settlementFor`), and the dashboard's **outstanding total** (summed
  client-side over raised invoices with `balance > 0`).
- **API/query:** `/api/payments`, `/api/payments/balance/:id`, `/api/invoices`.
- **Missing:** **payments collected in a period** (there is *no date filter on
  payments*, though `paid_at` is indexed), a breakdown **by method**, and a
  single **total receivables** aggregate (the dashboard's client-side sum only
  covers *raised* invoices, not all unbilled stays).
- **Schema?** No — `SUM(amount) … WHERE paid_at BETWEEN …`, `GROUP BY payment_method`.
- **Useful:** yes — cash collected and total outstanding are management figures.

### Room performance
- **Exists:** the raw material — bookings carry `room_id`, nights and
  `price_per_night`; rooms carry `room_type`.
- **API/query:** none dedicated; derivable from `bookings` + `rooms`.
- **Missing:** per-room / per-room-type **nights sold, revenue, and occupancy**,
  and a ranking of best/worst performers.
- **Schema?** No — `GROUP BY r.room_id` (or `room_type`) over bookings in range.
- **Useful:** yes — which room types earn their keep.

### Restaurant sales
- **Exists:** per-order totals and item counts (`food_orders.total_amount`,
  `listOrders`), and line items with stamped price/quantity (`food_order_items`).
- **API/query:** `GET /api/food-orders` (filter by `status`, `booking_id`; **no
  date filter, no aggregate**).
- **Missing:** **F&B sales totals for a period**, and **top items / sales by
  category** (from `food_order_items` joined to `menu_items`/`menu_categories`).
- **Schema?** No — `SUM(total_amount)` by `DATE_TRUNC(order_time)`; item ranking
  by `SUM(quantity*price)`.
- **Useful:** moderate–high — F&B revenue and best-selling dishes.

### Inventory / low stock
- **Exists:** low-stock report (`needs_reorder` computed as
  `quantity <= minimum_stock`), full item list, and a **movement ledger**
  (`inventory_movements`: before/after/change/reason/actor/time).
- **API/query:** `/api/inventory/low-stock`, `/api/inventory`,
  `/api/inventory/:id/movements`.
- **Missing:** **consumption over a period** (from the ledger) and a simple
  **stock valuation** — no aggregate exists.
- **Schema?** No — `SUM(change) … WHERE change < 0` over `inventory_movements`.
- **Useful:** low — operational list already covers the daily need.

### Maintenance
- **Exists:** tickets listable by `status`; the dashboard shows Open faults.
- **API/query:** `/api/maintenance?status=`.
- **Missing:** **throughput** (reported vs resolved over a period) and
  time-to-resolve. `reported_date` and `resolved_date` exist, so time-to-resolve
  is derivable.
- **Schema?** No — `COUNT`/`AVG(resolved_date - reported_date)`.
- **Useful:** low–moderate.

### Housekeeping
- **Exists:** tasks listable by `status`; the dashboard shows Pending tasks;
  tasks carry `start_time`/`end_time` stamps.
- **API/query:** `/api/housekeeping?status=`.
- **Missing:** **tasks completed over a period** and average turnaround
  (`end_time - start_time`).
- **Schema?** No.
- **Useful:** low–moderate.

---

## Cross-cutting findings

**Schema changes needed?** **None** for any report above. Every figure is a
`SUM`/`COUNT`/`AVG`/`GROUP BY`/`DATE_TRUNC` or a `generate_series` join over data
already stored, over columns already indexed: `idx_payments_paid_at`,
`idx_invoices_generated_at`, `idx_bookings_dates`, `idx_food_orders_booking`,
the inventory-movements item index. The **one** thing that would need a schema
change is a true **check-in/out event log** (actual action timestamps, not
scheduled dates) — that is optional and explicitly out of scope; scheduled-date
counts cover the useful case without it.

**Existing authorization.** The report audience already has the reads it needs:
- Money (payments, invoices): Manager, Accountant, Receptionist (+Admin).
- Rooms/stats, bookings, food, inventory, maintenance, housekeeping reads:
  Manager (+Admin) at minimum, most broader.
A new `/api/reports/*` group should be gated to **Manager + Admin** (add
**Accountant** for the financial reports), which is a subset of every underlying
read — no escalation. Do **not** widen management reports to Reception/
Housekeeping/Restaurant. The backend stays authoritative, as everywhere in HMS.

**Existing test coverage.** No report-specific tests exist, because no report
endpoints exist. `rooms/stats` is covered (`test-api`: "room status counts");
the per-booking billing math is heavily covered (`test-bookings`, `test-fixes`:
subtotal, GST, balance, one-invoice-per-booking); payment/invoice reads are in
`test-authz`. The dashboard itself is frontend-only and exercised by the browser
suite (`uitest2` visits it; `uitest` checks the room tiles and occupancy).

**Performance concerns.**
- Aggregates over `bookings`/`payments`/`invoices`/`food_orders` are trivial at
  hotel scale and hit the date indexes above. Fine.
- **Occupancy over a range** is the one non-trivial query: it needs a per-day
  count of occupied rooms (`generate_series(from, to)` left-joined to overlapping
  bookings). Do it **in one SQL statement**, never a per-day loop in JS, and
  **cap the window** (e.g. ≤ 366 days) so the series is bounded — the same
  discipline as the calendar's 92-day cap.
- **Avoid the client-side sum pattern for money.** The dashboard currently sums
  invoice balances in JavaScript; a real receivables/revenue total must be a
  single server `SUM` in `numeric` (money never re-added as a JS float), returned
  as a string, consistent with the rest of HMS.
- One report request should be a handful of aggregate queries (run in parallel),
  not N+1 per booking/room/day.

---

## Reports genuinely useful for Manager / Admin (ranked)

1. **Revenue summary for a period** — room revenue, F&B revenue, total, tax,
   discounts; the single most valuable number. *(reuses `billing.js`,
   `invoices`, `food_orders`)*
2. **Payments collected & outstanding** — cash in for the period (by method) and
   total receivables now. *(reuses `payments`, `settlementFor` logic)*
3. **Occupancy %, ADR, RevPAR** — the core hotel KPIs, for a period and as a
   trend. *(bookings × rooms)*
4. **Revenue trend (time series)** — daily/monthly, for a chart.
5. **Room-type performance** — nights sold, revenue, occupancy per type.
6. **Restaurant sales** — F&B total for the period + top items.
7. *(lower)* Booking volume & cancellation rate; maintenance/housekeeping
   throughput; inventory consumption.

---

## Recommended minimal new APIs / UI

**APIs — one small read-only `/api/reports` group, gated to Manager/Admin
(+Accountant for financial):**

- `GET /api/reports/summary?from=&to=` — the KPI set in one response: room
  revenue, food revenue, total revenue, tax, discounts, payments collected,
  total outstanding, bookings created, arrivals, departures, cancellations,
  occupancy %, ADR, RevPAR. A handful of parallel aggregates; window-capped.
- `GET /api/reports/revenue?from=&to=&granularity=day|month` — a time series
  `[{ period, room_revenue, food_revenue, total }]` for the chart.
- `GET /api/reports/rooms?from=&to=` — per room-type: nights sold, revenue,
  occupancy % (best/worst at a glance).
- *(optional)* `GET /api/reports/restaurant?from=&to=` — F&B total + top items.

Each: required valid `from`/`to`, `from < to`, a sane max window, existing
error format, no schema change, no N+1.

**UI — a new Reports page (Manager/Admin):** a date-range picker at the top, a
KPI row (revenue, occupancy, ADR, RevPAR, cash collected, outstanding), a
revenue trend chart, and a room-type performance table — all from the endpoints
above, built with the existing UI kit and `money`/`date` helpers (and a small
chart; see the dataviz guidance). Leave the current operational Dashboard as-is;
Reports is the analytical sibling.

---

## Recommended scope for the next implementation

Ship the **80/20** first, reusing existing data and math:

**Phase 1 (highest value, smallest surface):**
1. `GET /api/reports/summary?from&to` — revenue (room + food + total), payments
   collected, total outstanding, occupancy %, ADR, RevPAR, and booking/arrival/
   departure/cancellation counts, computed as parallel SQL aggregates reusing the
   `billing.js` definitions. Manager/Admin (+Accountant).
2. A **Reports** page: date-range picker + KPI row from `/reports/summary`.
3. Tests: aggregate correctness against known fixtures (a booking with a known
   room charge + food + payment produces the expected totals), empty period
   returns zeros not nulls, window guards (missing/invalid dates, `from>=to`,
   over-max), and an authz row (Manager/Admin/Accountant allow; Reception/
   Housekeeping/Restaurant 403; 401 no token).

**Phase 2 (the chart + room mix):**
4. `GET /api/reports/revenue?from&to&granularity` time series + a trend chart.
5. `GET /api/reports/rooms?from&to` room-type performance table.

**Defer:** restaurant top-items, inventory consumption, maintenance/housekeeping
throughput, and any true check-in/out event log (the only item that would need a
schema change).

This delivers the reports a manager actually opens first — money and occupancy —
with **no database change**, one new read-only endpoint in Phase 1, and full
reuse of the existing billing logic, indexes and authorization. Stopping at the
audit.
