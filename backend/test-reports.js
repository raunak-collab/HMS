/**
 * Management reports — Phase 1 summary: GET /api/reports/summary?from=&to=
 *
 *   node test-reports.js
 *
 * Correctness is proven with BEFORE/AFTER deltas: the report aggregates across
 * all data, so we snapshot it, add a stay with KNOWN numbers, snapshot again,
 * and check the change equals exactly what we added. That isolates our
 * contribution from whatever else lives in the database. The revenue identity
 *  (total = room + food + additional + tax - discounts) is checked on the full aggregate,
 * which is the proof that food is never double-counted.
 */
import { BASE, signIn } from "./test-helpers.js";
import { pool } from "./src/config/db.js";

let passed = 0;
let failed = 0;
const tag = Date.now().toString().slice(-6);

async function raw(method, path, body, token) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return {
    status: res.status,
    body: res.status === 204 ? null : await res.json().catch(() => null),
  };
}
async function t(name, expected, method, path, body, token) {
  const { status, body: payload } = await raw(method, path, body, token);
  if (status === expected) {
    passed += 1;
    console.log(`PASS  ${String(status).padEnd(3)} ${name}`);
  } else {
    failed += 1;
    console.log(
      `FAIL  expected ${expected}, got ${status}  ${name}\n      ${JSON.stringify(payload)?.slice(0, 200)}`,
    );
  }
  return payload;
}
function check(name, cond, detail = "") {
  if (cond) {
    passed += 1;
    console.log(`PASS      ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL      ${name}  ${detail}`);
  }
}
const near = (a, b, eps = 0.011) => Math.abs(Number(a) - Number(b)) <= eps;

const day = (o = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + o);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

console.log(`Testing ${BASE}\n`);
const admin = await signIn();
const call = (method, path, body) => raw(method, path, body, admin);

const WIN = `from=${day(0)}&to=${day(5)}`; // window includes today
const getSummary = async () =>
  (await call("GET", `/api/reports/summary?${WIN}`)).body;

// A menu item to give the food order a known price.
const menu = (await call("GET", "/api/menu/items?available=true&active=true"))
  .body;
const item = Array.isArray(menu) ? menu[0] : null;

if (!item?.menu_item_id || item.price == null) {
  throw new Error(
    `A priced menu item is required for report tests. Got: ${JSON.stringify(item)}`,
  );
}

const foodQty = 2;
const foodTotal = Number(item.price) * foodQty;

// ---- baseline snapshot ------------------------------------------------------
console.log("\n--- known stay: before/after deltas ---");
const before = await getSummary();
check(
  "summary has all required keys",
  [
    "room_revenue",
    "food_revenue",
    "total_revenue",
    "tax",
    "discounts",
    "payments_collected",
    "outstanding",
    "bookings_created",
    "arrivals",
    "departures",
    "cancellations",
    "occupancy_percent",
    "ADR",
    "RevPAR",
  ].every((k) => k in (before ?? {})),
  JSON.stringify(before),
);

// ---- add a stay with known numbers -----------------------------------------
const ROOM_RATE = 1000;
const NIGHTS = 3;
const room = (
  await call("POST", "/api/rooms", {
    room_number: `RPT${tag}`.slice(0, 10),
    floor: 9,
    room_type: "Standard",
    price_per_night: ROOM_RATE,
    capacity: 3,
  })
).body;
const guest = (
  await call("POST", "/api/guests", {
    full_name: `Report Guest ${tag}`,
    phone: `95${tag}00`.slice(0, 10),
    id_type: "Aadhaar",
    id_number: `${tag}000000`.slice(0, 12),
  })
).body;
const bk = (
  await call("POST", "/api/bookings", {
    guest_id: guest.guest_id,
    room_id: room.room_id,
    check_in: day(0),
    check_out: day(NIGHTS),
    adults: 1,
  })
).body;
await call("POST", `/api/bookings/${bk.booking_id}/check-in`);
await call("POST", "/api/food-orders", {
  booking_id: bk.booking_id,
  items: [{ menu_item_id: item.menu_item_id, quantity: foodQty }],
});
const inv = (
  await call("POST", `/api/invoices/${bk.booking_id}`, { gst_percent: 12 })
).body;
const PAYMENT = 500;
await call("POST", "/api/payments", {
  booking_id: bk.booking_id,
  amount: String(PAYMENT),
  payment_method: "Cash",
});

const roomCharge = ROOM_RATE * NIGHTS; // 3000
const subtotal = roomCharge + foodTotal;
const gst = Number((subtotal * 0.12).toFixed(2));
const grand = subtotal + gst;

const after = await getSummary();

// ---- revenue deltas ---------------------------------------------------------
check(
  "room_revenue rose by the room charge",
  near(Number(after.room_revenue) - Number(before.room_revenue), roomCharge),
  `${before.room_revenue} -> ${after.room_revenue}, expected +${roomCharge}`,
);
check(
  "food_revenue rose by the food total (not double-counted)",
  near(Number(after.food_revenue) - Number(before.food_revenue), foodTotal),
  `expected +${foodTotal}`,
);
check(
  "tax rose by the invoice GST",
  near(Number(after.tax) - Number(before.tax), gst),
  `expected +${gst}`,
);
check(
  "total_revenue rose by the invoice grand total",
  near(Number(after.total_revenue) - Number(before.total_revenue), grand),
  `expected +${grand}`,
);
check(
  "invoice grand_total matches our arithmetic",
  near(inv.grand_total, grand),
  `server ${inv.grand_total} vs ${grand}`,
);

// ---- the identity: proof food is not double-counted -------------------------
check(
  "IDENTITY total = room + food + additional + tax - discounts",
  near(
    Number(after.total_revenue),
    Number(after.room_revenue) +
    Number(after.food_revenue) +
    Number(after.additional_revenue) +
    Number(after.tax) -
    Number(after.discounts),
  ),
  `${after.total_revenue} vs ${Number(after.room_revenue) +
  Number(after.food_revenue) +
  Number(after.additional_revenue) +
  Number(after.tax) -
  Number(after.discounts)
  }`,
);

// ---- cash & receivables -----------------------------------------------------
check(
  "payments_collected rose by the payment (cash basis)",
  near(
    Number(after.payments_collected) - Number(before.payments_collected),
    PAYMENT,
  ),
  `expected +${PAYMENT}`,
);
check(
  "outstanding rose by grand_total − payment (settlement basis)",
  near(Number(after.outstanding) - Number(before.outstanding), grand - PAYMENT),
  `expected +${grand - PAYMENT}`,
);

// ---- counts -----------------------------------------------------------------
check(
  "bookings_created rose by 1",
  after.bookings_created - before.bookings_created === 1,
);
check("arrivals rose by 1", after.arrivals - before.arrivals === 1);
check("departures rose by 1", after.departures - before.departures === 1);
check(
  "cancellations unchanged",
  after.cancellations - before.cancellations === 0,
);

// ---- occupancy / ADR / RevPAR ----------------------------------------------
check(
  "occupancy_percent within 0..100",
  Number(after.occupancy_percent) >= 0 &&
  Number(after.occupancy_percent) <= 100,
  after.occupancy_percent,
);
check("ADR is a non-negative number", Number(after.ADR) >= 0, after.ADR);
check(
  "RevPAR is a non-negative number",
  Number(after.RevPAR) >= 0,
  after.RevPAR,
);
check(
  "RevPAR <= ADR (occupancy cannot exceed 100%)",
  Number(after.RevPAR) <= Number(after.ADR) + 0.011,
  `RevPAR ${after.RevPAR} ADR ${after.ADR}`,
);
check(
  "money comes back as strings",
  typeof after.total_revenue === "string" && typeof after.ADR === "string",
);

// ---- cancellation counts correctly, and cancelled stays don't arrive --------
console.log("\n--- cancellation ---");
const room2 = (
  await call("POST", "/api/rooms", {
    room_number: `RPX${tag}`.slice(0, 10),
    floor: 9,
    room_type: "Standard",
    price_per_night: 900,
    capacity: 2,
  })
).body;
const bk2 = (
  await call("POST", "/api/bookings", {
    guest_id: guest.guest_id,
    room_id: room2.room_id,
    check_in: day(1),
    check_out: day(2),
    adults: 1,
  })
).body;
await call("POST", `/api/bookings/${bk2.booking_id}/cancel`);
const after2 = await getSummary();
check(
  "cancellations rose by 1",
  after2.cancellations - after.cancellations === 1,
);
check(
  "a cancelled stay does not count as an arrival",
  after2.arrivals - after.arrivals === 0,
);

// ---- empty period -----------------------------------------------------------
console.log("\n--- empty period ---");
const empty = (
  await call("GET", "/api/reports/summary?from=2050-01-01&to=2050-02-01")
).body;
check("empty period: room_revenue 0", Number(empty.room_revenue) === 0);
check("empty period: food_revenue 0", Number(empty.food_revenue) === 0);
check("empty period: total_revenue 0", Number(empty.total_revenue) === 0);
check("empty period: tax 0", Number(empty.tax) === 0);
check(
  "empty period: payments_collected 0",
  Number(empty.payments_collected) === 0,
);
check(
  "empty period: all counts 0",
  empty.bookings_created === 0 &&
  empty.arrivals === 0 &&
  empty.departures === 0 &&
  empty.cancellations === 0,
);
check(
  "empty period: occupancy/ADR/RevPAR 0",
  Number(empty.occupancy_percent) === 0 &&
  Number(empty.ADR) === 0 &&
  Number(empty.RevPAR) === 0,
);

// ---- input guards -----------------------------------------------------------
console.log("\n--- input guards ---");
await t(
  "missing `to` is refused",
  400,
  "GET",
  `/api/reports/summary?from=${day(0)}`,
  null,
  admin,
);
await t(
  "missing `from` is refused",
  400,
  "GET",
  `/api/reports/summary?to=${day(5)}`,
  null,
  admin,
);
await t(
  "a non-date is refused",
  400,
  "GET",
  `/api/reports/summary?from=nope&to=${day(5)}`,
  null,
  admin,
);
await t(
  "from === to is refused",
  400,
  "GET",
  `/api/reports/summary?from=${day(0)}&to=${day(0)}`,
  null,
  admin,
);
await t(
  "from after to is refused",
  400,
  "GET",
  `/api/reports/summary?from=${day(5)}&to=${day(0)}`,
  null,
  admin,
);
await t(
  "a window over 366 days is refused",
  400,
  "GET",
  "/api/reports/summary?from=2020-01-01&to=2021-06-01",
  null,
  admin,
);
await t(
  "a window of exactly 366 days is allowed",
  200,
  "GET",
  "/api/reports/summary?from=2020-01-01&to=2021-01-01",
  null,
  admin,
);

// ---- authorization ----------------------------------------------------------
console.log("\n--- authorization ---");
await t(
  "no token is refused",
  401,
  "GET",
  `/api/reports/summary?${WIN}`,
  null,
  null,
);
const mk = async (role) => {
  const email = `rpt-${role}-${tag}@hotel.test`;
  await call("POST", "/api/auth/register", {
    full_name: `R ${role}`,
    email,
    password: "rpt-pass-123",
    role,
  });
  return (
    await raw(
      "POST",
      "/api/auth/login",
      { email, password: "rpt-pass-123" },
      null,
    )
  ).body?.token;
};
const hk = await mk("Housekeeping");
const rc = await mk("Receptionist");
const ac = await mk("Accountant");
await t(
  "Housekeeping is refused (403)",
  403,
  "GET",
  `/api/reports/summary?${WIN}`,
  null,
  hk,
);
await t(
  "Receptionist is refused (403)",
  403,
  "GET",
  `/api/reports/summary?${WIN}`,
  null,
  rc,
);
await t(
  "Accountant is allowed (200)",
  200,
  "GET",
  `/api/reports/summary?${WIN}`,
  null,
  ac,
);

/* ======================================================================
 * PHASE 2 — revenue trend + room performance
 * ==================================================================== */

// A window spanning two calendar months, for the month granularity.
const firstOfMonth = (offset = 0) => {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() + offset);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
};
const sumBy = (rows, k) => rows.reduce((a, r) => a + Number(r[k]), 0);

console.log("\n--- Phase 2: revenue by day ---");
const dayWin = `from=${day(0)}&to=${day(5)}`;
const rev = await t(
  "revenue (day) returns 200",
  200,
  "GET",
  `/api/reports/revenue?${dayWin}&granularity=day`,
  null,
  admin,
);
check("granularity echoed", rev?.granularity === "day");
check(
  "one bucket per day, zero-filled",
  Array.isArray(rev?.buckets) && rev.buckets.length === rev.window_days,
  `${rev?.buckets?.length} buckets for ${rev?.window_days} days`,
);
check(
  "buckets are in ascending date order",
  rev.buckets.every((b, i) => i === 0 || b.period > rev.buckets[i - 1].period),
);
check(
  "every bucket carries the five revenue fields",
  rev.buckets.every((b) =>
    ["room_revenue", "food_revenue", "tax", "discounts", "total_revenue"].every(
      (k) => k in b,
    ),
  ),
);
check(
  "bucket money is returned as strings",
  typeof rev.buckets[0].total_revenue === "string" &&
  typeof rev.buckets[0].room_revenue === "string",
);
check(
  "PER-BUCKET IDENTITY total = room + food + tax - discounts (no food double-count)",
  rev.buckets.every((b) =>
    near(
      Number(b.total_revenue),
      Number(b.room_revenue) +
      Number(b.food_revenue) +
      Number(b.additional_revenue) +
      Number(b.tax) -
      Number(b.discounts),
    ),
  ),
);

// The strongest cross-check: Phase 2 buckets must reconcile to Phase 1 exactly.
const sumForWin = (await call("GET", `/api/reports/summary?${dayWin}`)).body;
check(
  "buckets sum to the Phase 1 room_revenue",
  near(sumBy(rev.buckets, "room_revenue"), sumForWin.room_revenue),
);
check(
  "buckets sum to the Phase 1 food_revenue",
  near(sumBy(rev.buckets, "food_revenue"), sumForWin.food_revenue),
);
check(
  "buckets sum to the Phase 1 tax",
  near(sumBy(rev.buckets, "tax"), sumForWin.tax),
);
check(
  "buckets sum to the Phase 1 discounts",
  near(sumBy(rev.buckets, "discounts"), sumForWin.discounts),
);
check(
  "buckets sum to the Phase 1 total_revenue",
  near(sumBy(rev.buckets, "total_revenue"), sumForWin.total_revenue),
);

console.log("\n--- Phase 2: revenue by month ---");
const monWin = `from=${firstOfMonth(-1)}&to=${firstOfMonth(1)}`;
const revM = await t(
  "revenue (month) returns 200",
  200,
  "GET",
  `/api/reports/revenue?${monWin}&granularity=month`,
  null,
  admin,
);
check(
  "two month buckets for a two-month window",
  revM?.buckets?.length === 2,
  `${revM?.buckets?.length}`,
);
check(
  "month buckets are labelled by the first of the month",
  revM.buckets.every((b) => String(b.period).slice(8, 10) === "01"),
  JSON.stringify(revM.buckets.map((b) => b.period)),
);
check(
  "month identity holds in every bucket",
  revM.buckets.every((b) =>
    near(
      Number(b.total_revenue),
      Number(b.room_revenue) +
      Number(b.food_revenue) +
      Number(b.additional_revenue) +
      Number(b.tax) -
      Number(b.discounts),
    ),
  ),
);
const sumForMon = (await call("GET", `/api/reports/summary?${monWin}`)).body;
check(
  "month buckets sum to the Phase 1 total for the same window",
  near(sumBy(revM.buckets, "total_revenue"), sumForMon.total_revenue),
);

console.log("\n--- Phase 2: date boundaries ---");
const futureRev = (
  await call(
    "GET",
    `/api/reports/revenue?from=2050-01-01&to=2050-01-05&granularity=day`,
  )
).body;
check(
  "a future window is zero-filled, not empty",
  futureRev.buckets.length === 4,
);
check(
  "future buckets are all zero",
  futureRev.buckets.every(
    (b) =>
      Number(b.total_revenue) === 0 &&
      Number(b.room_revenue) === 0 &&
      Number(b.food_revenue) === 0,
  ),
);
const oneDay = (
  await call(
    "GET",
    `/api/reports/revenue?from=${day(0)}&to=${day(1)}&granularity=day`,
  )
).body;
check(
  "a one-day window yields exactly one bucket",
  oneDay.buckets.length === 1,
);
check(
  "the one-day bucket equals the one-day summary",
  near(
    Number(oneDay.buckets[0].total_revenue),
    Number(
      (await call("GET", `/api/reports/summary?from=${day(0)}&to=${day(1)}`))
        .body.total_revenue,
    ),
  ),
);

console.log("\n--- Phase 2: room performance ---");
const perf = await t(
  "rooms returns 200",
  200,
  "GET",
  `/api/reports/rooms?${dayWin}`,
  null,
  admin,
);
check(
  "returns by_type and rooms",
  Array.isArray(perf?.by_type) && Array.isArray(perf?.rooms),
);
check(
  "every room reports nights_available = window_days",
  perf.rooms.every((r) => r.nights_available === perf.window_days),
  `window ${perf.window_days}`,
);
check(
  "nights_sold never exceeds nights_available",
  perf.rooms.every((r) => r.nights_sold <= r.nights_available),
);
check(
  "occupancy_percent = nights_sold / nights_available x 100",
  perf.rooms.every((r) =>
    near(
      Number(r.occupancy_percent),
      (r.nights_sold / r.nights_available) * 100,
      0.02,
    ),
  ),
);
check(
  "RevPAR = room_revenue / nights_available",
  perf.rooms.every((r) =>
    near(Number(r.revpar), Number(r.room_revenue) / r.nights_available, 0.02),
  ),
);
check(
  "ADR = room_revenue / nights_sold where any were sold",
  perf.rooms
    .filter((r) => r.nights_sold > 0)
    .every((r) =>
      near(Number(r.adr), Number(r.room_revenue) / r.nights_sold, 0.02),
    ),
);
check(
  "RevPAR <= ADR for every room",
  perf.rooms.every((r) => Number(r.revpar) <= Number(r.adr) + 0.011),
);
check(
  "by_type nights_sold reconciles with the per-room rows",
  sumBy(perf.by_type, "nights_sold") === sumBy(perf.rooms, "nights_sold"),
);
check(
  "by_type room_revenue reconciles with the per-room rows",
  near(sumBy(perf.by_type, "room_revenue"), sumBy(perf.rooms, "room_revenue")),
);
check(
  "by_type room_count reconciles with the per-room rows",
  sumBy(perf.by_type, "room_count") === perf.rooms.length,
);
check(
  "room-nights match the Phase 1 occupancy basis",
  near(
    Number(sumForWin.occupancy_percent),
    (sumBy(perf.rooms, "nights_sold") / sumBy(perf.rooms, "nights_available")) *
    100,
    0.02,
  ),
);

console.log("\n--- Phase 2: empty period ---");
const perfEmpty = (
  await call("GET", "/api/reports/rooms?from=2050-01-01&to=2050-01-05")
).body;
check(
  "empty period still lists every room",
  perfEmpty.rooms.length === perf.rooms.length,
);
check(
  "empty period: nights_sold 0 and nights_available intact",
  perfEmpty.rooms.every((r) => r.nights_sold === 0 && r.nights_available === 4),
);
check(
  "empty period: occupancy, ADR and RevPAR are all 0",
  perfEmpty.rooms.every(
    (r) =>
      Number(r.occupancy_percent) === 0 &&
      Number(r.adr) === 0 &&
      Number(r.revpar) === 0,
  ),
);
check(
  "empty period: by_type is zeroed but present",
  perfEmpty.by_type.length > 0 &&
  perfEmpty.by_type.every(
    (t2) => t2.nights_sold === 0 && Number(t2.revpar) === 0,
  ),
);

console.log("\n--- Phase 2: input guards ---");
await t(
  "revenue: missing `to` refused",
  400,
  "GET",
  `/api/reports/revenue?from=${day(0)}`,
  null,
  admin,
);
await t(
  "revenue: bad date refused",
  400,
  "GET",
  `/api/reports/revenue?from=nope&to=${day(5)}`,
  null,
  admin,
);
await t(
  "revenue: from >= to refused",
  400,
  "GET",
  `/api/reports/revenue?from=${day(5)}&to=${day(0)}`,
  null,
  admin,
);
await t(
  "revenue: window over 366 days refused",
  400,
  "GET",
  "/api/reports/revenue?from=2020-01-01&to=2021-06-01",
  null,
  admin,
);
await t(
  "revenue: unknown granularity refused",
  400,
  "GET",
  `/api/reports/revenue?${dayWin}&granularity=week`,
  null,
  admin,
);
await t(
  "revenue: granularity defaults to day when omitted",
  200,
  "GET",
  `/api/reports/revenue?${dayWin}`,
  null,
  admin,
);
await t(
  "rooms: missing `from` refused",
  400,
  "GET",
  `/api/reports/rooms?to=${day(5)}`,
  null,
  admin,
);
await t(
  "rooms: from >= to refused",
  400,
  "GET",
  `/api/reports/rooms?from=${day(5)}&to=${day(0)}`,
  null,
  admin,
);
await t(
  "rooms: window over 366 days refused",
  400,
  "GET",
  "/api/reports/rooms?from=2020-01-01&to=2021-06-01",
  null,
  admin,
);

console.log("\n--- Phase 2: authorization ---");
await t(
  "revenue: no token refused",
  401,
  "GET",
  `/api/reports/revenue?${dayWin}`,
  null,
  null,
);
await t(
  "rooms: no token refused",
  401,
  "GET",
  `/api/reports/rooms?${dayWin}`,
  null,
  null,
);
await t(
  "revenue: Housekeeping refused",
  403,
  "GET",
  `/api/reports/revenue?${dayWin}`,
  null,
  hk,
);
await t(
  "revenue: Receptionist refused",
  403,
  "GET",
  `/api/reports/revenue?${dayWin}`,
  null,
  rc,
);
await t(
  "rooms: Housekeeping refused",
  403,
  "GET",
  `/api/reports/rooms?${dayWin}`,
  null,
  hk,
);
await t(
  "rooms: Receptionist refused",
  403,
  "GET",
  `/api/reports/rooms?${dayWin}`,
  null,
  rc,
);
await t(
  "revenue: Accountant allowed",
  200,
  "GET",
  `/api/reports/revenue?${dayWin}`,
  null,
  ac,
);
await t(
  "rooms: Accountant allowed",
  200,
  "GET",
  `/api/reports/rooms?${dayWin}`,
  null,
  ac,
);

/* ======================================================================
 * PHASE 3A — restaurant sales + payment summary
 *
 * Correctness is proven in TWO ways:
 *  (a) live API deltas over "today", to exercise the real HTTP + order flow
 *      and prove Cancelled orders are excluded; and
 *  (b) a far-future ISOLATED window populated by direct SQL, so order_time /
 *      paid_at / a NULL menu_item_id are all controllable and NOTHING else
 *      lives in the window — making total_sales, order_count, by_category
 *      (incl. Unattributed) and top_items exactly known. Direct SQL mirrors
 *      test-schema's approach; it inserts data, it does not change any rule.
 * ==================================================================== */
console.log("\n--- Phase 3A: restaurant — live API, Cancelled excluded ---");
const rMenu = (await call("GET", "/api/menu/items?available=true&active=true"))
  .body;
if (
  !Array.isArray(rMenu) ||
  !rMenu[0]?.menu_item_id ||
  rMenu[0].price == null
) {
  throw new Error("Phase 3A requires at least one active, priced menu item.");
}

const itemA = rMenu[0];
const itemB = rMenu[1] ?? rMenu[0];

if (!itemB?.menu_item_id || itemB.price == null) {
  throw new Error("Phase 3A second menu item is invalid.");
}

const pA = Number(itemA.price),
  pB = Number(itemB.price);
const rWin = `from=${day(0)}&to=${day(2)}`;
const restToday = async () =>
  (await call("GET", `/api/reports/restaurant?${rWin}`)).body;

const rBefore = await restToday();
check(
  "restaurant has all required keys",
  ["total_sales", "order_count", "by_category", "top_items"].every(
    (k) => k in (rBefore ?? {}),
  ),
  JSON.stringify(rBefore)?.slice(0, 120),
);
check("restaurant money is a string", typeof rBefore.total_sales === "string");

const rRoom = (
  await call("POST", "/api/rooms", {
    room_number: `RST${tag}`.slice(0, 10),
    floor: 8,
    room_type: "Standard",
    price_per_night: 1000,
    capacity: 2,
  })
).body;
const rGuest = (
  await call("POST", "/api/guests", {
    full_name: `Rest Guest ${tag}`,
    phone: `97${tag}00`.slice(0, 10),
    id_type: "Aadhaar",
    id_number: `${tag}770000`.slice(0, 12),
  })
).body;
const rBk = (
  await call("POST", "/api/bookings", {
    guest_id: rGuest.guest_id,
    room_id: rRoom.room_id,
    check_in: day(0),
    check_out: day(1),
    adults: 1,
  })
).body;

const hotelResult = await pool.query(
  `SELECT hotel_id
     FROM bookings
    WHERE booking_id = $1
      AND room_id = $2`,
  [rBk.booking_id, rRoom.room_id],
);

const hotelId = hotelResult.rows[0]?.hotel_id;

if (!hotelId) {
  throw new Error("Could not resolve hotel_id for report test fixtures.");
}

await call("POST", `/api/bookings/${rBk.booking_id}/check-in`);
// one Served order (counts) and one Cancelled order (must be excluded)
const servedOrder = (
  await call("POST", "/api/food-orders", {
    booking_id: rBk.booking_id,
    items: [
      { menu_item_id: itemA.menu_item_id, quantity: 2 },
      { menu_item_id: itemB.menu_item_id, quantity: 1 },
    ],
  })
).body;

if (!servedOrder?.order_id) {
  throw new Error(
    `Served order creation failed: ${JSON.stringify(servedOrder)}`,
  );
}

const preparing = await call(
  "PATCH",
  `/api/food-orders/${servedOrder.order_id}/status`,
  { status: "Preparing" },
);

if (preparing.status !== 200) {
  throw new Error(
    `Could not move order to Preparing: ${JSON.stringify(preparing.body)}`,
  );
}

const served = await call(
  "PATCH",
  `/api/food-orders/${servedOrder.order_id}/status`,
  { status: "Served" },
);

if (served.status !== 200) {
  throw new Error(
    `Could not move order to Served: ${JSON.stringify(served.body)}`,
  );
}

const rCancel = (
  await call("POST", "/api/food-orders", {
    booking_id: rBk.booking_id,
    items: [{ menu_item_id: itemA.menu_item_id, quantity: 9 }],
  })
).body;

if (!rCancel?.order_id) {
  throw new Error(
    `Cancelled order creation failed: ${JSON.stringify(rCancel)}`,
  );
}

await call("PATCH", `/api/food-orders/${rCancel.order_id}/status`, {
  status: "Cancelled",
});

const rAfter = await restToday();
const soldValue = 2 * pA + 1 * pB; // the Served order only; the 9× Cancelled is out
check(
  "restaurant total_sales rose by the Served order only (Cancelled excluded)",
  near(Number(rAfter.total_sales) - Number(rBefore.total_sales), soldValue),
  `expected +${soldValue}, got +${Number(rAfter.total_sales) - Number(rBefore.total_sales)}`,
);
check(
  "restaurant order_count rose by exactly 1 (Cancelled not counted)",
  rAfter.order_count - rBefore.order_count === 1,
  `${rBefore.order_count} -> ${rAfter.order_count}`,
);
check(
  "restaurant by_category sales sum to total_sales (nothing dropped/double-counted)",
  near(
    rAfter.by_category.reduce((s, c) => s + Number(c.sales), 0),
    Number(rAfter.total_sales),
  ),
  JSON.stringify(rAfter.by_category)?.slice(0, 160),
);

console.log(
  "\n--- Phase 3A: restaurant — isolated window, exact totals + Unattributed ---",
);
// A far-future window nothing else touches, made UNIQUE PER RUN by deriving it
// from this run's (monotonic, unique) booking_id — so re-running the suite
// never lands two runs in the same window and the absolute totals stay exact.
// order_time is set explicitly, so the window contains ONLY these rows; the
// Legacy line has a NULL menu_item_id.
const isoDay = (base, offset) => {
  const x = new Date(Date.UTC(base, 0, 1));
  x.setUTCDate(x.getUTCDate() + Number(rBk.booking_id) + offset);
  return x.toISOString().slice(0, 10);
};
const rISO_from = isoDay(2100, 0),
  rISO_to = isoDay(2100, 2);
const rISO_in = isoDay(2100, 1); // inside [from, to)
const rISO_out = isoDay(2100, 2); // == to, excluded by the half-open window
const orderInWin = (
  await pool.query(
    `INSERT INTO food_orders
       (hotel_id, booking_id, room_id, order_time, total_amount, status)
     VALUES ($1, $2, $3, $4, 0, 'Served')
     RETURNING order_id`,
    [hotelId, rBk.booking_id, rRoom.room_id, rISO_in],
  )
).rows[0].order_id;

const orderCancelledInWin = (
  await pool.query(
    `INSERT INTO food_orders
       (hotel_id, booking_id, room_id, order_time, total_amount, status)
     VALUES ($1, $2, $3, $4, 0, 'Cancelled')
     RETURNING order_id`,
    [hotelId, rBk.booking_id, rRoom.room_id, rISO_in],
  )
).rows[0].order_id;

const orderOutOfWin = (
  await pool.query(
    `INSERT INTO food_orders
       (hotel_id, booking_id, room_id, order_time, total_amount, status)
     VALUES ($1, $2, $3, $4, 0, 'Served')
     RETURNING order_id`,
    [hotelId, rBk.booking_id, rRoom.room_id, rISO_out],
  )
).rows[0].order_id;
// lines for the in-window Served order: itemA×2, itemB×1, and a NULL-menu "Legacy Chai" 40×3
// lines for the in-window Served order: itemA×2, itemB×1, and a NULL-menu "Legacy Chai" 40×3
await pool.query(
  `INSERT INTO food_order_items
     (hotel_id, order_id, food_name, price, quantity, menu_item_id)
   VALUES
     ($1, $2, $3, $4, 2, $5),
     ($1, $2, $6, $7, 1, $8),
     ($1, $2, 'Legacy Chai', 40, 3, NULL)`,
  [
    hotelId,
    orderInWin,
    itemA.name,
    pA,
    itemA.menu_item_id,
    itemB.name,
    pB,
    itemB.menu_item_id,
  ],
);

// the Cancelled and out-of-window orders get big lines that must NOT be counted
await pool.query(
  `INSERT INTO food_order_items
     (hotel_id, order_id, food_name, price, quantity, menu_item_id)
   VALUES ($1, $2, $3, $4, 50, $5)`,
  [hotelId, orderCancelledInWin, itemA.name, pA, itemA.menu_item_id],
);

await pool.query(
  `INSERT INTO food_order_items
     (hotel_id, order_id, food_name, price, quantity, menu_item_id)
   VALUES ($1, $2, $3, $4, 70, $5)`,
  [hotelId, orderOutOfWin, itemA.name, pA, itemA.menu_item_id],
);

const rIso = (
  await call("GET", `/api/reports/restaurant?from=${rISO_from}&to=${rISO_to}`)
).body;
const isoTotal = 2 * pA + 1 * pB + 40 * 3;
check(
  "isolated: total_sales is exactly the in-window Served lines",
  near(rIso.total_sales, isoTotal),
  `expected ${isoTotal}, got ${rIso.total_sales}`,
);
check(
  "isolated: order_count is exactly 1 (Cancelled + out-of-window excluded)",
  rIso.order_count === 1,
  `got ${rIso.order_count}`,
);
check(
  "isolated: by_category sums to total_sales exactly",
  near(
    rIso.by_category.reduce((s, c) => s + Number(c.sales), 0),
    isoTotal,
  ),
);
const unattr = rIso.by_category.find((c) => c.category === "Unattributed");
check(
  "isolated: an Unattributed bucket exists for the NULL menu_item_id line",
  Boolean(unattr),
  JSON.stringify(rIso.by_category),
);
check(
  "isolated: Unattributed sales == the legacy line (40×3)",
  unattr && near(unattr.sales, 120),
  unattr?.sales,
);
check(
  "isolated: Unattributed quantity == 3",
  unattr && unattr.quantity === 3,
  unattr?.quantity,
);
check(
  "isolated: top_items lists exactly the 3 in-window lines",
  rIso.top_items.length === 3,
  JSON.stringify(rIso.top_items)?.slice(0, 160),
);
const legacyTop = rIso.top_items.find((it) => it.menu_item_id === null);
check(
  "isolated: top_items carries the NULL-menu line as Unattributed",
  legacyTop &&
  legacyTop.name === "Legacy Chai" &&
  legacyTop.category === "Unattributed" &&
  near(legacyTop.sales, 120),
  JSON.stringify(legacyTop),
);
const aTop = rIso.top_items.find(
  (it) => it.menu_item_id === itemA.menu_item_id,
);
check(
  "isolated: top_items has itemA with qty 2 and sales 2×price (Cancelled 50× not added)",
  aTop && aTop.quantity === 2 && near(aTop.sales, 2 * pA),
  JSON.stringify(aTop),
);
check(
  "isolated: top_items sorted by sales descending",
  rIso.top_items.every(
    (it, i, a) => i === 0 || Number(a[i - 1].sales) >= Number(it.sales),
  ),
  JSON.stringify(rIso.top_items.map((it) => it.sales)),
);
check(
  "isolated: restaurant money fields are strings",
  typeof rIso.total_sales === "string" &&
  typeof rIso.by_category[0].sales === "string",
);

console.log("\n--- Phase 3A: restaurant — empty period ---");
const rEmpty = (
  await call("GET", "/api/reports/restaurant?from=2055-01-01&to=2055-02-01")
).body;
check("empty restaurant: total_sales 0", Number(rEmpty.total_sales) === 0);
check("empty restaurant: order_count 0", rEmpty.order_count === 0);
check(
  "empty restaurant: by_category []",
  Array.isArray(rEmpty.by_category) && rEmpty.by_category.length === 0,
);
check(
  "empty restaurant: top_items []",
  Array.isArray(rEmpty.top_items) && rEmpty.top_items.length === 0,
);

console.log("\n--- Phase 3A: restaurant — input guards ---");
await t(
  "restaurant: missing `to` refused",
  400,
  "GET",
  `/api/reports/restaurant?from=${day(0)}`,
  null,
  admin,
);
await t(
  "restaurant: missing `from` refused",
  400,
  "GET",
  `/api/reports/restaurant?to=${day(2)}`,
  null,
  admin,
);
await t(
  "restaurant: bad date refused",
  400,
  "GET",
  `/api/reports/restaurant?from=nope&to=${day(2)}`,
  null,
  admin,
);
await t(
  "restaurant: from === to refused",
  400,
  "GET",
  `/api/reports/restaurant?from=${day(0)}&to=${day(0)}`,
  null,
  admin,
);
await t(
  "restaurant: from after to refused",
  400,
  "GET",
  `/api/reports/restaurant?from=${day(5)}&to=${day(0)}`,
  null,
  admin,
);
await t(
  "restaurant: window over 366 days refused",
  400,
  "GET",
  "/api/reports/restaurant?from=2020-01-01&to=2021-06-01",
  null,
  admin,
);
await t(
  "restaurant: exactly 366 days allowed",
  200,
  "GET",
  "/api/reports/restaurant?from=2020-01-01&to=2021-01-01",
  null,
  admin,
);

console.log("\n--- Phase 3A: restaurant — authorization ---");
await t(
  "restaurant: no token refused",
  401,
  "GET",
  `/api/reports/restaurant?${rWin}`,
  null,
  null,
);
await t(
  "restaurant: Housekeeping refused",
  403,
  "GET",
  `/api/reports/restaurant?${rWin}`,
  null,
  hk,
);
await t(
  "restaurant: Receptionist refused",
  403,
  "GET",
  `/api/reports/restaurant?${rWin}`,
  null,
  rc,
);
await t(
  "restaurant: Accountant allowed",
  200,
  "GET",
  `/api/reports/restaurant?${rWin}`,
  null,
  ac,
);

console.log(
  "\n--- Phase 3A: payments — isolated window, collected/refund/net/by_method ---",
);
// Far-future window, paid_at set explicitly. Statuses are mutually exclusive
// per row (a refund FLIPS the row to 'Refunded'); Pending/Failed never count.
const pISO_from = isoDay(2300, 0),
  pISO_to = isoDay(2300, 2);
const pISO_in = isoDay(2300, 1); // inside [from, to)
const pISO_out = isoDay(2300, 2); // == to, excluded
const payRow = async (amount, method, status, paid_at) =>
  pool.query(
    `INSERT INTO payments
       (hotel_id, booking_id, amount, payment_method, payment_status, paid_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [hotelId, rBk.booking_id, amount, method, status, paid_at],
  );
await payRow(300, "Cash", "Completed", pISO_in); // collected
await payRow(150, "Card", "Completed", pISO_in); // collected
await payRow(200, "UPI", "Refunded", pISO_in); // a refund (flipped row)
await payRow(999, "Cash", "Pending", pISO_in); // never arrived — excluded
await payRow(888, "Card", "Failed", pISO_in); // never arrived — excluded
await payRow(500, "Cash", "Completed", pISO_out); // == `to`, excluded

const pIso = (
  await call("GET", `/api/reports/payments?from=${pISO_from}&to=${pISO_to}`)
).body;
check(
  "payments has all required keys",
  ["collected_total", "refunds_total", "net_collected", "by_method"].every(
    (k) => k in (pIso ?? {}),
  ),
  JSON.stringify(pIso)?.slice(0, 120),
);
check(
  "isolated: collected_total == Completed in window (300 + 150)",
  near(pIso.collected_total, 450),
  pIso.collected_total,
);
check(
  "isolated: refunds_total == Refunded in window (200)",
  near(pIso.refunds_total, 200),
  pIso.refunds_total,
);
check(
  "isolated: net_collected == collected − refunds (250)",
  near(pIso.net_collected, 250),
  pIso.net_collected,
);
check(
  "isolated: net_collected identity holds",
  near(
    pIso.net_collected,
    Number(pIso.collected_total) - Number(pIso.refunds_total),
  ),
);
check(
  "isolated: by_method amounts sum to collected_total",
  near(
    pIso.by_method.reduce((s, m) => s + Number(m.amount), 0),
    Number(pIso.collected_total),
  ),
  JSON.stringify(pIso.by_method),
);
const cash = pIso.by_method.find((m) => m.method === "Cash");
const card = pIso.by_method.find((m) => m.method === "Card");
check(
  "isolated: Cash method amount 300 count 1",
  cash && near(cash.amount, 300) && cash.count === 1,
  JSON.stringify(cash),
);
check(
  "isolated: Card method amount 150 count 1",
  card && near(card.amount, 150) && card.count === 1,
  JSON.stringify(card),
);
check(
  "isolated: refunded UPI is NOT a collected method row",
  !pIso.by_method.some((m) => m.method === "UPI"),
  JSON.stringify(pIso.by_method),
);
check(
  "isolated: by_method sorted by amount descending",
  pIso.by_method.every(
    (m, i, a) => i === 0 || Number(a[i - 1].amount) >= Number(m.amount),
  ),
);
check(
  "isolated: payments money fields are strings",
  typeof pIso.collected_total === "string" &&
  typeof pIso.net_collected === "string" &&
  typeof pIso.by_method[0].amount === "string",
);
// reconciliation: collected_total uses the SAME definition as summary.payments_collected
const pSummary = (
  await call("GET", `/api/reports/summary?from=${pISO_from}&to=${pISO_to}`)
).body;
check(
  "isolated: collected_total reconciles with summary.payments_collected",
  near(pIso.collected_total, pSummary.payments_collected),
  `${pIso.collected_total} vs ${pSummary.payments_collected}`,
);

console.log("\n--- Phase 3A: payments — empty period ---");
const pEmpty = (
  await call("GET", "/api/reports/payments?from=2055-01-01&to=2055-02-01")
).body;
check(
  "empty payments: collected_total 0",
  Number(pEmpty.collected_total) === 0,
);
check("empty payments: refunds_total 0", Number(pEmpty.refunds_total) === 0);
check("empty payments: net_collected 0", Number(pEmpty.net_collected) === 0);
check(
  "empty payments: by_method []",
  Array.isArray(pEmpty.by_method) && pEmpty.by_method.length === 0,
);

console.log("\n--- Phase 3A: payments — input guards ---");
await t(
  "payments: missing `to` refused",
  400,
  "GET",
  `/api/reports/payments?from=${day(0)}`,
  null,
  admin,
);
await t(
  "payments: missing `from` refused",
  400,
  "GET",
  `/api/reports/payments?to=${day(2)}`,
  null,
  admin,
);
await t(
  "payments: bad date refused",
  400,
  "GET",
  `/api/reports/payments?from=nope&to=${day(2)}`,
  null,
  admin,
);
await t(
  "payments: from === to refused",
  400,
  "GET",
  `/api/reports/payments?from=${day(0)}&to=${day(0)}`,
  null,
  admin,
);
await t(
  "payments: from after to refused",
  400,
  "GET",
  `/api/reports/payments?from=${day(5)}&to=${day(0)}`,
  null,
  admin,
);
await t(
  "payments: window over 366 days refused",
  400,
  "GET",
  "/api/reports/payments?from=2020-01-01&to=2021-06-01",
  null,
  admin,
);
await t(
  "payments: exactly 366 days allowed",
  200,
  "GET",
  "/api/reports/payments?from=2020-01-01&to=2021-01-01",
  null,
  admin,
);

console.log("\n--- Phase 3A: payments — authorization ---");
await t(
  "payments: no token refused",
  401,
  "GET",
  `/api/reports/payments?${rWin}`,
  null,
  null,
);
await t(
  "payments: Housekeeping refused",
  403,
  "GET",
  `/api/reports/payments?${rWin}`,
  null,
  hk,
);
await t(
  "payments: Receptionist refused",
  403,
  "GET",
  `/api/reports/payments?${rWin}`,
  null,
  rc,
);
await t(
  "payments: Accountant allowed",
  200,
  "GET",
  `/api/reports/payments?${rWin}`,
  null,
  ac,
);

console.log(`\n${"=".repeat(46)}`);
console.log(`PASSED: ${passed}   FAILED: ${failed}`);

try {
  if (failed > 0) {
    process.exitCode = 1;
  }
} finally {
  await pool.end();
}
