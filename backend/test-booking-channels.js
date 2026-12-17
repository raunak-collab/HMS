import { BASE, signIn, authHeaders } from "./test-helpers.js";

const tag = `CH${Date.now()}`;
const day = (offset) => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

let passed = 0;
let failed = 0;

async function call(method, path, body) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: authHeaders(body !== undefined),
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  let data = {};
  try { data = await response.json(); } catch { data = {}; }
  return { status: response.status, body: data };
}

function check(name, ok, detail = "") {
  if (ok) {
    passed++;
    console.log(`PASS ${name}`);
  } else {
    failed++;
    console.error(`FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

async function createGuest() {
  const r = await call("POST", "/api/guests", {
    full_name: `Channel Test ${tag}`,
    phone: `8${String(Date.now()).slice(-9)}`,
    email: `channel-${tag}@example.com`,
    id_type: "Aadhaar",
    id_number: String(Date.now()).slice(-12),
  });
  if (r.status !== 201 || !r.body.guest_id) {
    throw new Error(`Guest setup failed: ${r.status} ${JSON.stringify(r.body)}`);
  }
  return r.body.guest_id;
}

async function createRoom(roomNumber) {
  const r = await call("POST", "/api/rooms", {
    room_number: roomNumber,
    floor: 9,
    room_type: "Standard",
    price_per_night: 1800,
    capacity: 2,
  });
  if (r.status !== 201 || !r.body.room_id) {
    throw new Error(`Room setup failed: ${r.status} ${JSON.stringify(r.body)}`);
  }
  return r.body.room_id;
}

async function main() {
  console.log("\n====================================");
  console.log(" HMS BOOKING CHANNEL TESTS");
  console.log("====================================\n");
  await signIn();

  const guestId = await createGuest();
  const suffix = String(Date.now()).slice(-7);
  const roomA = await createRoom(`C${suffix}A`);
  const roomB = await createRoom(`C${suffix}B`);

  const phoneBooking = await call("POST", "/api/bookings", {
    guest_id: guestId,
    room_id: roomA,
    check_in: day(45),
    check_out: day(47),
    source: "Phone",
  });
  check(
    "single booking accepts Phone source",
    phoneBooking.status === 201 && phoneBooking.body.source === "Phone",
    JSON.stringify(phoneBooking.body),
  );

  if (phoneBooking.body.booking_id) {
    const fetched = await call("GET", `/api/bookings/${phoneBooking.body.booking_id}`);
    check(
      "booking detail returns source",
      fetched.status === 200 && fetched.body.source === "Phone",
      JSON.stringify(fetched.body),
    );
  }

  if (phoneBooking.body.booking_id) {
    const calendar = await call(
      "GET",
      `/api/bookings/calendar?from=${day(44)}&to=${day(48)}`,
    );
    const calendarBooking = Array.isArray(calendar.body)
      ? calendar.body.find((b) => Number(b.booking_id) === Number(phoneBooking.body.booking_id))
      : null;
    check(
      "calendar feed returns booking source",
      calendar.status === 200 && calendarBooking?.source === "Phone",
      JSON.stringify(calendar.body),
    );
  }

  const walkInBooking = await call("POST", "/api/bookings", {
    guest_id: guestId,
    room_id: roomB,
    check_in: day(45),
    check_out: day(47),
  });
  check(
    "omitted source defaults to WalkIn",
    walkInBooking.status === 201 && walkInBooking.body.source === "WalkIn",
    JSON.stringify(walkInBooking.body),
  );

  const invalid = await call("POST", "/api/bookings", {
    guest_id: guestId,
    room_id: roomB,
    check_in: day(50),
    check_out: day(52),
    source: "FakeOTA",
  });
  check("invalid single-booking source is rejected", invalid.status === 400, JSON.stringify(invalid.body));

  const phoneList = await call("GET", "/api/bookings?source=Phone&search=Channel%20Test");
  const phoneRows = Array.isArray(phoneList.body.data) ? phoneList.body.data : [];
  check(
    "booking list filters by Phone source",
    phoneList.status === 200 && phoneRows.length >= 1 && phoneRows.every((b) => b.source === "Phone"),
    JSON.stringify(phoneList.body),
  );

  const walkInList = await call("GET", "/api/bookings?source=WalkIn&search=Channel%20Test");
  const walkInRows = Array.isArray(walkInList.body.data) ? walkInList.body.data : [];
  check(
    "booking list filters by WalkIn source",
    walkInList.status === 200 && walkInRows.length >= 1 && walkInRows.every((b) => b.source === "WalkIn"),
    JSON.stringify(walkInList.body),
  );

  const invalidFilter = await call("GET", "/api/bookings?source=FakeOTA");
  check("invalid source filter is rejected", invalidFilter.status === 400, JSON.stringify(invalidFilter.body));

  const group = await call("POST", "/api/bookings/group", {
    guest_id: guestId,
    check_in: day(55),
    check_out: day(57),
    source: "BookingCom",
    rooms: [
      { room_id: roomA, adults: 1, children: 0 },
      { room_id: roomB, adults: 1, children: 0 },
    ],
  });
  check(
    "group reservation keeps BookingCom source",
    group.status === 201 && group.body.source === "BookingCom",
    JSON.stringify(group.body),
  );

  const groupBookings = Array.isArray(group.body.bookings) ? group.body.bookings : [];
  check(
    "group child bookings remain linked",
    groupBookings.length === 2 && groupBookings.every((b) => Number(b.reservation_group_id) === Number(group.body.reservation_group_id)),
  );

  if (groupBookings.length === 2) {
    const list = await call("GET", "/api/bookings?source=BookingCom&search=Channel%20Test");
    const rows = Array.isArray(list.body.data) ? list.body.data : [];
    const ids = new Set(groupBookings.map((b) => Number(b.booking_id)));
    check(
      "group child rows inherit BookingCom in booking list",
      list.status === 200 && groupBookings.every((b) => rows.some((row) => ids.has(Number(row.booking_id)) && row.source === "BookingCom")),
      JSON.stringify(list.body),
    );
  }

  console.log(`\nRESULT: ${passed} passed, ${failed} failed, ${passed + failed} total`);
  if (failed) process.exitCode = 1;
}

main().catch((err) => {
  console.error("\nBOOKING CHANNEL TEST ABORTED:", err);
  process.exitCode = 1;
});
