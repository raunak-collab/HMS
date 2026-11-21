/**
 * Reservation calendar feed: GET /api/bookings/calendar?from=&to=
 *
 *   node test-calendar.js
 *
 * The calendar must agree with the database about what occupies a room: the
 * same half-open [check_in, check_out) overlap, cancelled stays excluded, and a
 * bounded window. These tests prove exactly that, plus the input guards and
 * authorization.
 */
import { BASE, signIn } from "./test-helpers.js";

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
    body:
      res.status === 204
        ? null
        : await res.json().catch(() => null),
  };
}

async function t(name, expected, method, path, body, token) {
  const { status, body: payload } = await raw(
    method,
    path,
    body,
    token
  );

  if (status === expected) {
    passed++;
    console.log(`PASS  ${String(status).padEnd(3)} ${name}`);
  } else {
    failed++;
    console.log(
      `FAIL  expected ${expected}, got ${status}  ${name}\n      ${JSON.stringify(payload)?.slice(0, 180)}`
    );
  }

  return payload;
}

function check(name, cond, detail = "") {
  if (cond) {
    passed++;
    console.log(`PASS      ${name}`);
  } else {
    failed++;
    console.log(`FAIL      ${name}  ${detail}`);
  }
}

function requireRecord(record, name, idField) {
  if (!record?.[idField]) {
    throw new Error(
      `${name} creation failed. Response: ${JSON.stringify(record)}`
    );
  }

  return record;
}

// A local, timezone-safe YYYY-MM-DD helper (never toISOString on a local date).
const day = (o = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + o);

  const pad = (n) => String(n).padStart(2, "0");

  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

async function main() {
  console.log(`Testing ${BASE}\n`);

  const admin = await signIn();

  if (!admin) {
    throw new Error("Admin login failed.");
  }

  const call = (method, path, body) =>
    raw(method, path, body, admin);

  // --- fixtures: one room, one guest, several stays ---------------------------
  console.log("--- setup ---");

  const room = requireRecord(
    (
      await call("POST", "/api/rooms", {
        room_number: `C${tag}`.slice(0, 10),
        floor: 5,
        room_type: "Standard",
        price_per_night: 2000,
        capacity: 3,
      })
    ).body,
    "Room",
    "room_id"
  );

  const guest = requireRecord(
    (
      await call("POST", "/api/guests", {
        full_name: `Calendar Guest ${tag}`,
        phone: `96${tag}00`.slice(0, 10),
        id_type: "Aadhaar",
        id_number: `${tag}000000`.slice(0, 12),
      })
    ).body,
    "Guest",
    "guest_id"
  );

  check(
    "fixtures created",
    Boolean(room.room_id && guest.guest_id)
  );

  const mkBooking = async (ci, co) => {
    const result = (
      await call("POST", "/api/bookings", {
        guest_id: guest.guest_id,
        room_id: room.room_id,
        check_in: ci,
        check_out: co,
        adults: 1,
      })
    ).body;

    return requireRecord(result, `Booking ${ci} to ${co}`, "booking_id");
  };

  // B1 spans the window; B2 is a SAME-DAY TURNOVER after B1 on the same room.
  const b1 = await mkBooking(day(1), day(4));
  const b2 = await mkBooking(day(4), day(6));

  // B3 will be cancelled - it must not appear.
  const b3 = await mkBooking(day(6), day(8));

  const cancelResult = await call(
    "POST",
    `/api/bookings/${b3.booking_id}/cancel`
  );

  check(
    "B3 cancellation succeeds",
    cancelResult.status >= 200 && cancelResult.status < 300,
    JSON.stringify(cancelResult.body)
  );

  // B_after starts exactly on the window's `to` - excluded by the half-open rule.
  const bAfter = await mkBooking(day(10), day(12));

  // B_far is well outside the window.
  const bFar = await mkBooking(day(40), day(42));

  check(
    "all fixtures booked",
    [b1, b2, b3, bAfter, bFar].every((b) => Boolean(b?.booking_id))
  );

  // --- the window --------------------------------------------------------------
  console.log("\n--- calendar window ---");

  const from = day(0);
  const to = day(10); // exclusive

  const rows = await t(
    "calendar returns 200",
    200,
    "GET",
    `/api/bookings/calendar?from=${from}&to=${to}`,
    null,
    admin
  );

  check("calendar response is an array", Array.isArray(rows));

  const calendarRows = Array.isArray(rows) ? rows : [];

  const ids = new Set(
    calendarRows.map((r) => r.booking_id)
  );

  check(
    "a stay overlapping the window is included (B1)",
    ids.has(b1.booking_id)
  );

  check(
    "a same-day-turnover stay is included (B2)",
    ids.has(b2.booking_id)
  );

  check(
    "a CANCELLED stay is excluded (B3)",
    !ids.has(b3.booking_id)
  );

  check(
    "a stay starting exactly on `to` is excluded (half-open)",
    !ids.has(bAfter.booking_id)
  );

  check(
    "a stay outside the window is excluded (B_far)",
    !ids.has(bFar.booking_id)
  );

  // lean shape
  const mine = calendarRows.find(
    (r) => r.booking_id === b1.booking_id
  );

  check(
    "row carries the lean fields",
    mine &&
      [
        "booking_id",
        "room_id",
        "room_number",
        "check_in",
        "check_out",
        "booking_status",
        "guest_name",
      ].every((k) => k in mine),
    JSON.stringify(mine)
  );

  check(
    "no cancelled row anywhere in the window",
    calendarRows.every((r) => r.booking_status !== "Cancelled")
  );

  // ordering: within our room, B1 (earlier check_in) comes before B2
  const ours = calendarRows.filter(
    (r) => r.room_id === room.room_id
  );

  const i1 = ours.findIndex(
    (r) => r.booking_id === b1.booking_id
  );

  const i2 = ours.findIndex(
    (r) => r.booking_id === b2.booking_id
  );

  check(
    "ordered by room then check_in",
    i1 >= 0 && i2 >= 0 && i1 < i2,
    `i1=${i1} i2=${i2}`
  );

  check(
    "same-day turnover: B1 checkout equals B2 check-in",
    b1.check_out.slice(0, 10) === b2.check_in.slice(0, 10)
  );

  // --- input guards ------------------------------------------------------------
  console.log("\n--- input guards ---");

  await t(
    "missing `to` is refused",
    400,
    "GET",
    `/api/bookings/calendar?from=${from}`,
    null,
    admin
  );

  await t(
    "missing `from` is refused",
    400,
    "GET",
    `/api/bookings/calendar?to=${to}`,
    null,
    admin
  );

  await t(
    "a non-date `from` is refused",
    400,
    "GET",
    `/api/bookings/calendar?from=notadate&to=${to}`,
    null,
    admin
  );

  await t(
    "from === to is refused",
    400,
    "GET",
    `/api/bookings/calendar?from=${from}&to=${from}`,
    null,
    admin
  );

  await t(
    "from after to is refused",
    400,
    "GET",
    `/api/bookings/calendar?from=${day(5)}&to=${day(2)}`,
    null,
    admin
  );

  await t(
    "a window over 92 days is refused",
    400,
    "GET",
    `/api/bookings/calendar?from=${day(0)}&to=${day(100)}`,
    null,
    admin
  );

  await t(
    "a window of exactly 92 days is allowed",
    200,
    "GET",
    `/api/bookings/calendar?from=${day(0)}&to=${day(92)}`,
    null,
    admin
  );

  // --- authorization -----------------------------------------------------------
  console.log("\n--- authorization ---");

  await t(
    "no token is refused",
    401,
    "GET",
    `/api/bookings/calendar?from=${from}&to=${to}`,
    null,
    null
  );

  // A Housekeeping account can read neither bookings nor this calendar.
  const hkEmail = `cal-hk-${tag}@hotel.test`;

  const registration = await call(
    "POST",
    "/api/auth/register",
    {
      full_name: "Cal HK",
      email: hkEmail,
      password: "cal-hk-pass-123",
      role: "Housekeeping",
    }
  );

  check(
    "Housekeeping account registration succeeds",
    registration.status >= 200 && registration.status < 300,
    JSON.stringify(registration.body)
  );

  const hkLogin = await raw(
    "POST",
    "/api/auth/login",
    {
      email: hkEmail,
      password: "cal-hk-pass-123",
    },
    null
  );

  const hkToken = hkLogin.body?.token;

  check(
    "Housekeeping account login succeeds",
    Boolean(hkToken),
    JSON.stringify(hkLogin.body)
  );

  if (hkToken) {
    await t(
      "Housekeeping is refused (403)",
      403,
      "GET",
      `/api/bookings/calendar?from=${from}&to=${to}`,
      null,
      hkToken
    );
  } else {
    failed++;
    console.log("FAIL      Housekeeping authorization test skipped: no token");
  }

  console.log(`\n${"=".repeat(46)}`);
  console.log(`PASSED: ${passed}   FAILED: ${failed}`);

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("\nCalendar test crashed:", err);
  process.exitCode = 1;
});