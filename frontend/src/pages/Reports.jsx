
/**
 * Management Reports — Phase 1: the period summary.
 *
 * A read-only KPI board for a chosen date range, every figure straight from
 * GET /api/reports/summary (the server does all the arithmetic in NUMERIC; this
 * page only formats). The window is half-open `[from, to)` — `to` is the
 * exclusive end, so a full month is 1 Sep → 1 Oct.
 *
 * This is the analytical sibling of the operational Dashboard, which is left
 * exactly as it was.
 */
import { useState } from "react";
import { useResource } from "../hooks/useResource.js";
import { date, money, today } from "../lib/format.js";
import Spinner from "../components/Spinner.jsx";
import ErrorBanner from "../components/ErrorBanner.jsx";
import { Card, Field, Input, PageHeader, Select, Table } from "../components/ui.jsx";

/**
 * Chart palette — validated for colour-vision deficiency against the light
 * chart surface (adjacent-pair ΔE 24.7 protan / 33.6 normal, both well above
 * the floor). Identity is never colour-alone: a legend is always present and
 * every value is reachable from the tooltip.
 */
const SERIES = [
  { key: "room_revenue", label: "Room", fill: "#2a78d6" },
  { key: "food_revenue", label: "Food", fill: "#eb6834" },
];

/** Compact axis money, en-IN style. Full precision stays in the tooltip. */
function compactMoney(value) {
  const n = Number(value) || 0;
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(1)}Cr`;
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  if (n >= 1000) return `₹${Math.round(n / 1000)}k`;
  return `₹${Math.round(n)}`;
}

/** A bar with only its top corners rounded, anchored to the baseline. */
function barPath(x, y, w, h, r) {
  const rr = Math.min(r, h, w / 2);
  if (h <= 0) return "";
  return `M${x},${y + h} L${x},${y + rr} Q${x},${y} ${x + rr},${y} L${x + w - rr},${y} Q${x + w},${y} ${x + w},${y + rr} L${x + w},${y + h} Z`;
}

/** "2026-09-18" -> "18"; month granularity -> "Sep". */
function bucketLabel(period, granularity) {
  const [y, m, d] = String(period).slice(0, 10).split("-").map(Number);
  if (granularity === "month") {
    return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" });
  }
  return String(d);
}

/** First day of the current month, as YYYY-MM-DD (local parts, no TZ shift). */
function monthStart() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
}

export default function Reports() {
  // Default: this month so far — from the 1st, up to (but not including)
  // tomorrow, so today's activity is counted.
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(today(1));
  const [granularity, setGranularity] = useState("day");

  const valid = from && to && from < to;
  const report = useResource(
    valid ? `/reports/summary?from=${from}&to=${to}` : null,
    { enabled: valid }
  );
  // Phase 2: the trend and the room-performance breakdown, each loading and
  // failing independently of the KPI cards above.
  const series = useResource(
    valid ? `/reports/revenue?from=${from}&to=${to}&granularity=${granularity}` : null,
    { enabled: valid }
  );
  const perf = useResource(
    valid ? `/reports/rooms?from=${from}&to=${to}` : null,
    { enabled: valid }
  );
  // Phase 3A: restaurant (F&B) sales and the payment summary, each loading and
  // failing independently of the cards above.
  const restaurant = useResource(
    valid ? `/reports/restaurant?from=${from}&to=${to}` : null,
    { enabled: valid }
  );
  const payments = useResource(
    valid ? `/reports/payments?from=${from}&to=${to}` : null,
    { enabled: valid }
  );
  const d = report.data;

  return (
    <div className="space-y-6 pb-8">
      <PageHeader
        title="Reports"
        subtitle="Revenue, occupancy and activity for a period."
      />

      {/* --- period filter ------------------------------------------------ */}
      <Card title="Reporting period">
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="From" hint="Included.">
              <Input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </Field>

            <Field
              label="To"
              hint="Excluded — e.g. 1 Oct for all of September."
              error={from && to && from >= to ? "`To` must be after `From`." : undefined}
            >
              <Input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </Field>
          </div>

          {valid && d && (
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
              <span className="inline-flex h-7 items-center rounded-lg bg-indigo-50 px-2.5 text-xs font-semibold text-indigo-700">
                Selected period
              </span>
              <p className="text-xs font-medium text-slate-500">
                {date(from)} up to {date(to)} · {d.window_days} day{d.window_days === 1 ? "" : "s"}.
              </p>
            </div>
          )}
        </div>
      </Card>

      {!valid ? (
        <Card>
          <div className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
              <span className="text-lg">!</span>
            </span>
            <div>
              <p className="text-sm font-semibold text-amber-900">Invalid date range</p>
              <p className="mt-0.5 text-xs text-amber-700">
                Choose a valid date range. The end date must be after the start date.
              </p>
            </div>
          </div>
        </Card>
      ) : report.loading ? (
        <Spinner label="Building the report..." />
      ) : !d ? (
        <ErrorBanner message={report.error} onRetry={report.reload} />
      ) : (
        <>
          {/* --- revenue ---------------------------------------------------- */}
          <Card
            title="Revenue (billed)"
            actions={
              <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-500">
                Invoices raised in the period
              </span>
            }
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <Kpi label="Total revenue" value={money(d.total_revenue)} strong />
              <Kpi label="Room revenue" value={money(d.room_revenue)} />
              <Kpi label="Food revenue" value={money(d.food_revenue)} />
              <Kpi label="Tax (GST)" value={money(d.tax)} />
              <Kpi label="Discounts" value={money(d.discounts)} />
            </div>

            <div className="mt-4 flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2.5">
              <span className="mt-0.5 text-xs text-slate-400">ⓘ</span>
              <p className="text-xs leading-relaxed text-slate-500">
                Total = room + food + tax − discounts. Food is counted once, inside the
                invoiced subtotal — never added twice.
              </p>
            </div>
          </Card>

          {/* --- cash & occupancy ------------------------------------------- */}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Cash & receivables">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Kpi
                  label="Payments collected"
                  value={money(d.payments_collected)}
                  note="Completed payments in the period"
                  strong
                />
                <Kpi
                  label="Outstanding"
                  value={money(d.outstanding)}
                  note="Owed as of now (all stays)"
                />
              </div>
            </Card>

            <Card title="Occupancy">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Kpi label="Occupancy" value={`${Number(d.occupancy_percent)}%`} strong />
                <Kpi label="ADR" value={money(d.ADR)} note="Avg daily rate" />
                <Kpi label="RevPAR" value={money(d.RevPAR)} note="Revenue per available room" />
              </div>
            </Card>
          </div>

          {/* --- activity --------------------------------------------------- */}
          <Card title="Activity">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Kpi label="Bookings created" value={d.bookings_created} />
              <Kpi label="Arrivals" value={d.arrivals} />
              <Kpi label="Departures" value={d.departures} />
              <Kpi label="Cancellations" value={d.cancellations} />
            </div>
          </Card>
        </>
      )}

      {/* --- PHASE 2: revenue trend ---------------------------------------- */}
      {valid && (
        <Card
          title="Revenue trend"
          actions={
            <div className="w-36">
              <Select value={granularity} onChange={(e) => setGranularity(e.target.value)}>
                <option value="day">By day</option>
                <option value="month">By month</option>
              </Select>
            </div>
          }
        >
          {series.loading ? (
            <Spinner label="Loading the trend..." />
          ) : series.error ? (
            <ErrorBanner message={series.error} onRetry={series.reload} />
          ) : (
            <RevenueChart buckets={series.data?.buckets ?? []} granularity={granularity} />
          )}
        </Card>
      )}

      {/* --- PHASE 2: room performance -------------------------------------- */}
      {valid && (
        <Card
          title="Room performance"
          actions={
            <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-500">
              Room-nights in the period
            </span>
          }
        >
          {perf.loading ? (
            <Spinner label="Loading room performance..." />
          ) : perf.error ? (
            <ErrorBanner message={perf.error} onRetry={perf.reload} />
          ) : (
            <div className="space-y-6">
              <div>
                <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  By room type
                </p>
                <div className="overflow-x-auto rounded-xl border border-slate-100">
                  <Table
                    columns={[
                      { key: "room_type", header: "Type", nowrap: true,
                        render: (r) => <span className="font-semibold text-slate-800">{r.room_type}</span> },
                      { key: "room_count", header: "Rooms", align: "right" },
                      { key: "nights_available", header: "Nights avail.", align: "right" },
                      { key: "nights_sold", header: "Nights sold", align: "right" },
                      { key: "occupancy_percent", header: "Occupancy", align: "right",
                        render: (r) => `${Number(r.occupancy_percent)}%` },
                      { key: "room_revenue", header: "Room revenue", align: "right",
                        render: (r) => money(r.room_revenue) },
                      { key: "adr", header: "ADR", align: "right", render: (r) => money(r.adr) },
                      { key: "revpar", header: "RevPAR", align: "right", render: (r) => money(r.revpar) },
                    ]}
                    rows={perf.data?.by_type ?? []}
                    keyOf={(r) => r.room_type}
                    empty="No rooms to report on."
                  />
                </div>
              </div>

              <div>
                <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  By room
                </p>
                <div className="overflow-x-auto rounded-xl border border-slate-100">
                  <Table
                    columns={[
                      { key: "room_number", header: "Room", nowrap: true,
                        render: (r) => (
                          <span>
                            <span className="font-semibold text-slate-800">{r.room_number}</span>
                            <span className="block text-xs text-slate-500">{r.room_type}</span>
                          </span>
                        ) },
                      { key: "nights_available", header: "Nights avail.", align: "right" },
                      { key: "nights_sold", header: "Nights sold", align: "right" },
                      { key: "occupancy_percent", header: "Occupancy", align: "right",
                        render: (r) => `${Number(r.occupancy_percent)}%` },
                      { key: "room_revenue", header: "Room revenue", align: "right",
                        render: (r) => money(r.room_revenue) },
                      { key: "adr", header: "ADR", align: "right", render: (r) => money(r.adr) },
                      { key: "revpar", header: "RevPAR", align: "right", render: (r) => money(r.revpar) },
                    ]}
                    rows={perf.data?.rooms ?? []}
                    keyOf={(r) => r.room_id}
                    empty="No rooms to report on."
                  />
                </div>
              </div>

              <div className="flex items-start gap-2 rounded-lg bg-blue-50/70 px-3 py-3">
                <span className="mt-0.5 text-xs text-blue-500">ⓘ</span>
                <p className="text-xs leading-relaxed text-slate-600">
                  Room revenue here is the <em>stay</em> basis — nights sold in the period ×
                  the room's rate — which is what ADR and RevPAR are defined on. It is a
                  different basis from the billed revenue in the cards above.
                </p>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* --- PHASE 3A: restaurant sales ----------------------------------- */}
      {valid && (
        <Card
          title="Restaurant sales"
          actions={
            <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-500">
              Orders placed in the period
            </span>
          }
        >
          {restaurant.loading ? (
            <Spinner label="Loading restaurant sales..." />
          ) : restaurant.error ? (
            <ErrorBanner message={restaurant.error} onRetry={restaurant.reload} />
          ) : (
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:max-w-xl">
                <Kpi label="Total sales" value={money(restaurant.data?.total_sales)} strong />
                <Kpi label="Orders" value={restaurant.data?.order_count ?? 0} note="Non-cancelled" />
              </div>

              <div className="grid gap-6 lg:grid-cols-2">
                <div>
                  <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    By category
                  </p>
                  <div className="overflow-x-auto rounded-xl border border-slate-100">
                    <Table
                      columns={[
                        { key: "category", header: "Category", nowrap: true,
                          render: (r) => <span className="font-semibold text-slate-800">{r.category}</span> },
                        { key: "quantity", header: "Qty", align: "right" },
                        { key: "sales", header: "Sales", align: "right", render: (r) => money(r.sales) },
                      ]}
                      rows={restaurant.data?.by_category ?? []}
                      keyOf={(r) => r.category}
                      empty="No food orders in this period."
                    />
                  </div>
                </div>

                <div>
                  <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Top items
                  </p>
                  <div className="overflow-x-auto rounded-xl border border-slate-100">
                    <Table
                      columns={[
                        { key: "name", header: "Item", nowrap: true,
                          render: (r) => (
                            <span>
                              <span className="font-semibold text-slate-800">{r.name}</span>
                              <span className="block text-xs text-slate-500">{r.category}</span>
                            </span>
                          ) },
                        { key: "quantity", header: "Qty", align: "right" },
                        { key: "sales", header: "Sales", align: "right", render: (r) => money(r.sales) },
                      ]}
                      rows={restaurant.data?.top_items ?? []}
                      keyOf={(r) => `${r.menu_item_id ?? "x"}-${r.name}`}
                      empty="No food orders in this period."
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-2 rounded-lg bg-amber-50/70 px-3 py-3">
                <span className="mt-0.5 text-xs text-amber-600">ⓘ</span>
                <p className="text-xs leading-relaxed text-slate-600">
                  Sales are counted by when the order was <em>placed</em>{" "}
                  (<code>order_time</code>), excluding cancelled orders, at the price
                  charged on each line. Lines with no linked menu item show as{" "}
                  <em>Unattributed</em>. This is a different basis from the billed food
                  revenue in the cards above, so the two need not match.
                </p>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* --- PHASE 3A: payment summary ------------------------------------ */}
      {valid && (
        <Card
          title="Payment summary"
          actions={
            <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-500">
              By payment date
            </span>
          }
        >
          {payments.loading ? (
            <Spinner label="Loading payment summary..." />
          ) : payments.error ? (
            <ErrorBanner message={payments.error} onRetry={payments.reload} />
          ) : (
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Kpi
                  label="Collected"
                  value={money(payments.data?.collected_total)}
                  note="Completed payments"
                  strong
                />
                <Kpi label="Refunds" value={money(payments.data?.refunds_total)} />
                <Kpi
                  label="Net collected"
                  value={money(payments.data?.net_collected)}
                  note="Collected − refunds"
                  strong
                />
              </div>

              <div>
                <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  By method
                </p>
                <div className="overflow-x-auto rounded-xl border border-slate-100">
                  <Table
                    columns={[
                      { key: "method", header: "Method", nowrap: true,
                        render: (r) => <span className="font-semibold text-slate-800">{r.method}</span> },
                      { key: "count", header: "Payments", align: "right" },
                      { key: "amount", header: "Amount", align: "right", render: (r) => money(r.amount) },
                    ]}
                    rows={payments.data?.by_method ?? []}
                    keyOf={(r) => r.method}
                    empty="No payments collected in this period."
                  />
                </div>
              </div>

              <div className="flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-3">
                <span className="mt-0.5 text-xs text-slate-400">ⓘ</span>
                <p className="text-xs leading-relaxed text-slate-500">
                  Collected and refunds are summed by each payment's{" "}
                  <code>paid_at</code> date. A refunded payment is counted as a refund
                  on its original payment date (the schema keeps no separate refund
                  date), so net = collected − refunds. Only <em>Completed</em> payments
                  count as collected; the by-method amounts sum to Collected.
                </p>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* --- how the figures are calculated (documentation) --------------- */}
      <Card title="How these figures are calculated">
        <div className="mb-4 flex items-start gap-2 rounded-lg bg-indigo-50/70 px-3 py-3">
          <span className="mt-0.5 text-sm text-indigo-600">ⓘ</span>
          <p className="text-xs leading-relaxed text-indigo-800">
            A breakdown of the calculation basis behind each metric in this report.
          </p>
        </div>

        <ul className="space-y-3 text-xs leading-relaxed text-slate-500">
          <li className="border-b border-slate-100 pb-3">
            <span className="font-semibold text-slate-700">Revenue</span> (total,
            room, food, tax, discounts) is <em>billed</em> revenue — the invoices
            whose <code>generated_at</code> falls in the period. Food is counted
            once, inside the invoiced subtotal, so total = room + food + tax −
            discounts and food is never double-counted.
          </li>

          <li className="border-b border-slate-100 pb-3">
            The <span className="font-semibold text-slate-700">room / food split</span> is
            reconstructed as room = nights × the room's <em>current</em>{" "}
            <code>price_per_night</code>, food = the remainder of the invoiced
            subtotal. The current rate is used because the system keeps no
            historical room-rate snapshot; a stay's rate is not changed after its
            invoice is raised.
          </li>

          <li className="border-b border-slate-100 pb-3">
            <span className="font-semibold text-slate-700">Payments collected</span> is
            a cash figure — Completed payments by their <code>paid_at</code>{" "}
            timestamp — not derived from invoice totals.
          </li>

          <li className="border-b border-slate-100 pb-3">
            <span className="font-semibold text-slate-700">Arrivals, departures and
            occupancy</span> use the stay dates (<code>check_in</code> /{" "}
            <code>check_out</code>), and occupancy is room-nights sold ÷ available
            room-nights over the period.
          </li>

          <li className="border-b border-slate-100 pb-3">
            <span className="font-semibold text-slate-700">Cancellations</span> are
            counted by the booking's <code>check_in</code> in the period, because
            the schema has no cancellation timestamp.
          </li>

          <li className="border-b border-slate-100 pb-3">
            <span className="font-semibold text-slate-700">Outstanding</span> is a
            current snapshot of what is owed as of now (all stays), not bounded to
            the selected period.
          </li>

          <li className="border-b border-slate-100 pb-3">
            <span className="font-semibold text-slate-700">Restaurant sales</span> count
            non-cancelled food orders by when they were <em>placed</em>{" "}
            (<code>order_time</code>), at the price charged on each line. Lines not
            linked to a menu item show as <em>Unattributed</em>. This order-time basis
            differs from the invoice-dated food revenue above.
          </li>

          <li>
            <span className="font-semibold text-slate-700">Payment summary</span> sums
            Completed payments as collected and Refunded payments as refunds, both by{" "}
            <code>paid_at</code>; net = collected − refunds. A refund is attributed to
            the original payment's date, as the schema stores no separate refund date.
          </li>
        </ul>
      </Card>
    </div>
  );
}

/**
 * Revenue trend — room and food stacked per period.
 *
 * Stacked bars because the question is "how much, and of what" over discrete
 * periods. One y-axis only. Identity is carried by the legend and the tooltip,
 * never by colour alone; a 2px surface gap separates the two segments.
 */
function RevenueChart({ buckets, granularity }) {
  const [hover, setHover] = useState(null);

  if (!buckets.length) {
    return <p className="py-10 text-center text-sm text-slate-500">No periods in this range.</p>;
  }

  const totals = buckets.map((b) => SERIES.reduce((s, x) => s + Math.max(0, Number(b[x.key]) || 0), 0));
  const peak = Math.max(...totals, 0);
  const hasRevenue = peak > 0;

  const W = 760, H = 240;
  const PAD = { top: 14, right: 10, bottom: 30, left: 62 };
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const slot = plotW / buckets.length;
  const barW = Math.min(30, slot * 0.66);
  const scale = (v) => (hasRevenue ? (v / peak) * plotH : 0);

  // Show at most ~12 x labels so they never collide.
  const labelEvery = Math.ceil(buckets.length / 12);
  const ticks = [0, 0.5, 1].map((f) => peak * f);

  return (
    <div className="relative">
      <div className="rounded-xl border border-slate-100 bg-slate-50/50 p-3 sm:p-4">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full"
          role="img"
          aria-label={`Revenue by ${granularity}, room and food`}
        >
          {/* recessive gridlines + y labels */}
          {ticks.map((t, i) => {
            const y = PAD.top + plotH - scale(t);
            return (
              <g key={i}>
                <line
                  x1={PAD.left}
                  y1={y}
                  x2={W - PAD.right}
                  y2={y}
                  stroke="#e8e8e4"
                  strokeWidth="1"
                />
                <text
                  x={PAD.left - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="11"
                  fill="#52514e"
                >
                  {compactMoney(t)}
                </text>
              </g>
            );
          })}

          {buckets.map((b, i) => {
            const x = PAD.left + i * slot + (slot - barW) / 2;
            const room = Math.max(0, Number(b.room_revenue) || 0);
            const food = Math.max(0, Number(b.food_revenue) || 0);
            const roomH = scale(room);
            const foodH = scale(food);
            const GAP = food > 0 && room > 0 ? 2 : 0; // surface gap between segments
            const baseY = PAD.top + plotH;
            const roomY = baseY - roomH;
            const foodY = roomY - GAP - foodH;
            const active = hover === i;

            return (
              <g
                key={b.period}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              >
                {/* generous hit target */}
                <rect
                  x={PAD.left + i * slot}
                  y={PAD.top}
                  width={slot}
                  height={plotH}
                  fill={active ? "#0b0b0b" : "transparent"}
                  opacity={active ? 0.04 : 0}
                />

                {room > 0 && (
                  <path
                    d={barPath(x, roomY, barW, roomH, food > 0 ? 0 : 4)}
                    fill={SERIES[0].fill}
                  />
                )}

                {food > 0 && (
                  <path
                    d={barPath(x, foodY, barW, foodH, 4)}
                    fill={SERIES[1].fill}
                  />
                )}

                {i % labelEvery === 0 && (
                  <text
                    x={x + barW / 2}
                    y={H - 10}
                    textAnchor="middle"
                    fontSize="11"
                    fill="#52514e"
                  >
                    {bucketLabel(b.period, granularity)}
                  </text>
                )}
              </g>
            );
          })}

          <line
            x1={PAD.left}
            y1={PAD.top + plotH}
            x2={W - PAD.right}
            y2={PAD.top + plotH}
            stroke="#c9c9c3"
            strokeWidth="1"
          />
        </svg>
      </div>

      {/* legend — always present for two series */}
      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600">
        {SERIES.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-2">
            <span
              className="inline-block h-2.5 w-3.5 rounded-sm"
              style={{ background: s.fill }}
            />
            <span className="font-medium">{s.label} revenue</span>
          </span>
        ))}
        {!hasRevenue && (
          <span className="text-slate-400">No revenue billed in this range.</span>
        )}
      </div>

      {/* tooltip */}
      {hover !== null && (
        <div
          className="pointer-events-none absolute top-0 z-10 w-44 rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-xl"
          style={{ left: `${Math.min(88, (hover / buckets.length) * 100 + 2)}%` }}
        >
          <p className="mb-2 border-b border-slate-100 pb-2 font-semibold text-slate-900">
            {date(buckets[hover].period)}
          </p>

          {SERIES.map((s) => (
            <p
              key={s.key}
              className="flex items-center justify-between gap-2 py-1 text-slate-600"
            >
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block h-2 w-2 rounded-sm"
                  style={{ background: s.fill }}
                />
                {s.label}
              </span>
              <span className="font-medium tabular-nums text-slate-800">
                {money(buckets[hover][s.key])}
              </span>
            </p>
          ))}

          <p className="mt-2 flex justify-between gap-2 border-t border-slate-100 pt-2 font-semibold text-slate-900">
            <span>Total</span>
            <span className="tabular-nums">{money(buckets[hover].total_revenue)}</span>
          </p>
        </div>
      )}
    </div>
  );
}

function Kpi({ label, value, note, strong }) {
  return (
    <div
      className={`min-w-0 rounded-xl border p-4 transition-colors ${
        strong
          ? "border-indigo-100 bg-indigo-50/50"
          : "border-slate-200 bg-white"
      }`}
    >
      <p
        className={`break-words tabular-nums ${
          strong
            ? "text-xl font-bold tracking-tight text-indigo-700 sm:text-2xl"
            : "text-lg font-semibold tracking-tight text-slate-800 sm:text-xl"
        }`}
      >
        {value}
      </p>

      <p className="mt-1.5 text-xs font-semibold text-slate-600 sm:text-sm">
        {label}
      </p>

      {note && (
        <p className="mt-1 text-[11px] leading-relaxed text-slate-400 sm:text-xs">
          {note}
        </p>
      )}
    </div>
  );
}
