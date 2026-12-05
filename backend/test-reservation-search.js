/**
 * Reservation search, filters and the Room Matrix occupancy list.
 *
 *   node test-reservation-search.js        (API must be running: npm run dev)
 *
 * Proves: search by guest name / phone / booking number / room number,
 * arrival + departure + reservation-date filters, input validation, and that
 * GET /bookings/occupancy lists EVERY stay on a night (not just one) and drops
 * cancelled ones.
 */
import { BASE, signIn } from "./test-helpers.js";

let passed = 0;
let failed = 0;
const tag = Date.now().toString().slice(-6);

async function call(method, path, body, token) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      Authorization: `Bearer ${token}`,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

function check(name, cond, detail = "") {
  if (cond) { passed++; console.log(`PASS  ${name}`); }
  else { failed++; console.log(`FAIL  ${name}  ${detail}`); }
}

const day = (o = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + o);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

async function main() {
  console.log(`Testing ${BASE}\n`);
  const token = await signIn();
  const api = (m, p, b) => call(m, p, b, token);
  const type = `Srch${tag}`.slice(0, 30);

  // Two rooms of one category, two guests, three stays on the SAME night.
  const mkRoom = async (n) =>
    (await api("POST", "/api/rooms", {
      room_number: `S${n}${tag}`.slice(0, 10), floor: 6, room_type: type,
      price_per_night: 1000, capacity: 2,
    })).body;
  const r1 = await mkRoom(1);
  const r2 = await mkRoom(2);

  const mkGuest = async (name, phone, id) =>
    (await api("POST", "/api/guests", {
      full_name: name, phone, id_type: "Aadhaar", id_number: id, force: true,
    })).body;
  const g1 = await mkGuest(`Priyanka Searchable ${tag}`, `97${tag}11`.slice(0, 10), `${tag}1111111`.slice(0, 12));
  const g2 = await mkGuest(`Rahul Findable ${tag}`, `97${tag}22`.slice(0, 10), `${tag}2222222`.slice(0, 12));

  check("fixtures created", [r1, r2, g1, g2].every((x) => x?.room_id || x?.guest_id));

  const mkBooking = async (guest, room, ci, co) =>
    (await api("POST", "/api/bookings", {
      guest_id: guest.guest_id, room_id: room.room_id, check_in: ci, check_out: co,
    })).body;

  const night = day(3);
  const a = await mkBooking(g1, r1, day(2), day(5)); // spans `night`
  const b = await mkBooking(g2, r2, day(3), day(4)); // spans `night`
  const c = await mkBooking(g2, r1, day(5), day(6)); // does not
  const x = await mkBooking(g1, r2, day(6), day(7)); // cancelled below
  await api("POST", `/api/bookings/${x.booking_id}/cancel`);
  check("bookings created", [a, b, c, x].every((v) => v?.booking_id));

  const list = async (qs) => (await api("GET", `/api/bookings?${qs}&limit=100`)).body?.data ?? [];
  const ids = (rows) => new Set(rows.map((r) => r.booking_id));

  console.log("\n--- search ---");
  let rows = await list(`search=${encodeURIComponent("Priyanka Searchable")}`);
  check("search by guest name", ids(rows).has(a.booking_id) && !ids(rows).has(b.booking_id));

  rows = await list(`search=${g2.phone}`);
  check("search by phone", ids(rows).has(b.booking_id) && !ids(rows).has(a.booking_id));

  rows = await list(`search=${encodeURIComponent(r2.room_number)}`);
  check("search by room number", ids(rows).has(b.booking_id));

  const aNumber = (await api("GET", `/api/bookings/${a.booking_id}`)).body.display_booking_number;
  rows = await list(`search=BKG-${String(aNumber).padStart(3, "0")}`);
  check("search by booking number (BKG-nnn)", ids(rows).has(a.booking_id));
  rows = await list(`search=${aNumber}`);
  check("search by bare booking number", ids(rows).has(a.booking_id));


  console.log("\n--- filters ---");
  rows = await list(`arrival_from=${day(3)}&arrival_to=${day(3)}&search=${tag}`);
  check("arrival date filter", ids(rows).has(b.booking_id) && !ids(rows).has(a.booking_id));

  rows = await list(`departure_from=${day(6)}&departure_to=${day(6)}&search=${tag}`);
  check("departure date filter", ids(rows).has(c.booking_id) && !ids(rows).has(a.booking_id));

  rows = await list(`reserved_from=${day(0)}&reserved_to=${day(0)}&search=${tag}`);
  check("reservation date filter (made today)", ids(rows).has(a.booking_id));

  rows = await list(`reserved_from=${day(-30)}&reserved_to=${day(-29)}&search=${tag}`);
  check("reservation date filter excludes other days", rows.length === 0);

  rows = await list(`status=Cancelled&search=${tag}`);
  check("status filter", ids(rows).has(x.booking_id) && !ids(rows).has(a.booking_id));

  console.log("\n--- validation ---");
  for (const [name, qs] of [
    ["bad status", "status=Bogus"],
    ["bad date", "arrival_from=2026-02-30"],
    ["reversed range", `arrival_from=${day(5)}&arrival_to=${day(1)}`],
  ]) {
    const res = await api("GET", `/api/bookings?${qs}`);
    check(`${name} -> 400`, res.status === 400, String(res.status));
  }

  console.log("\n--- occupancy (Room Matrix list) ---");
  let occ = await api("GET", `/api/bookings/occupancy?date=${night}&room_type=${type}`);
  const got = ids(occ.body?.data ?? []);
  check("occupancy returns 200", occ.status === 200, String(occ.status));
  check("lists BOTH stays on the night", got.has(a.booking_id) && got.has(b.booking_id) && occ.body.count === 2,
    JSON.stringify(occ.body?.count));
  check("includes guest contact", occ.body.data.every((r) => r.guest_name && r.guest_phone));

  occ = await api("GET", `/api/bookings/occupancy?date=${day(6)}&room_type=${type}`);
  check("cancelled stay is not listed", !ids(occ.body?.data ?? []).has(x.booking_id));

  occ = await api("GET", `/api/bookings/occupancy?date=${day(4)}&room_type=${type}`);
  check("checkout day is not occupied (half-open)", !ids(occ.body?.data ?? []).has(b.booking_id));

  check("occupancy without date -> 400", (await api("GET", "/api/bookings/occupancy")).status === 400);

  console.log(`\n${"=".repeat(46)}\nPASSED: ${passed}   FAILED: ${failed}`);
  if (failed) process.exitCode = 1;
}

main().catch((e) => { console.error("Test crashed:", e); process.exitCode = 1; });
