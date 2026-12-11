
import { BASE, signIn, authHeaders } from "./test-helpers.js";

const tag = `RG${Date.now()}`;
const day = (offset) => {
  const date = new Date();
  date.setDate(date.getDate() + offset);

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const dateOfMonth = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${dateOfMonth}`;
};

const checkIn = day(30);
const checkOut = day(32);

let passed = 0;
let failed = 0;

async function call(method, path, body) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: authHeaders(body !== undefined),
    ...(body !== undefined
      ? { body: JSON.stringify(body) }
      : {}),
  });

  let responseBody = {};

  try {
    responseBody = await response.json();
  } catch {
    responseBody = {};
  }

  return {
    status: response.status,
    body: responseBody,
  };
}

function check(name, condition, detail = "") {
  if (condition) {
    passed++;
    console.log(`✅ ${name}`);
  } else {
    failed++;
    console.error(`❌ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function requireRecord(record, label, idField) {
  if (!record || !record[idField]) {
    throw new Error(
      `${label} creation failed. Missing ${idField}: ${JSON.stringify(record)}`
    );
  }

  return record;
}

async function createGuest() {
  const result = await call("POST", "/api/guests", {
    full_name: `Reservation Group Guest ${tag}`,
    phone: `9${String(Date.now()).slice(-9)}`,
    email: `reservation-group-${tag}@example.com`,
    id_type: "Aadhaar",
    id_number: `${String(Date.now()).slice(-12)}`,
  });

  if (result.status !== 201) {
    throw new Error(
      `Guest creation failed (${result.status}): ${JSON.stringify(result.body)}`
    );
  }

  return requireRecord(result.body, "Guest", "guest_id").guest_id;
}

async function createRoom(roomNumber) {
  const result = await call("POST", "/api/rooms", {
    room_number: roomNumber,
    floor: 8,
    room_type: "Deluxe",
    price_per_night: 2000,
    capacity: 2,
  });

  if (result.status !== 201) {
    throw new Error(
      `Room ${roomNumber} creation failed (${result.status}): ${JSON.stringify(result.body)}`
    );
  }

  return requireRecord(result.body, `Room ${roomNumber}`, "room_id").room_id;
}

async function createSingleBooking(guestId, roomId) {
  return call("POST", "/api/bookings", {
    guest_id: guestId,
    room_id: roomId,
    check_in: checkIn,
    check_out: checkOut,
    adults: 2,
  });
}

async function main() {
  console.log("\n====================================");
  console.log(" HMS RESERVATION GROUP TESTS");
  console.log("====================================\n");

  await signIn();

  const guestId = await createGuest();

  // Five independent rooms for isolated scenarios.
  const roomPrefix = String(Date.now()).slice(-6);

  const roomA = await createRoom(`R${roomPrefix}A`);
  const roomB = await createRoom(`R${roomPrefix}B`);
  const roomC = await createRoom(`R${roomPrefix}C`);
  const roomD = await createRoom(`R${roomPrefix}D`);
  const roomE = await createRoom(`R${roomPrefix}E`);

  // ----------------------------------------------------------
  // 1. Successful multi-room reservation
  // ----------------------------------------------------------

  const groupResult = await call("POST", "/api/bookings/group", {
    guest_id: guestId,
    check_in: checkIn,
    check_out: checkOut,
    source: "WalkIn",
    rooms: [
      {
        room_id: roomA,
        adults: 2,
        children: 0,
      },
      {
        room_id: roomB,
        adults: 1,
        children: 1,
        special_request: "Extra towels",
      },
    ],
  });

  check(
    "Multi-room group returns HTTP 201",
    groupResult.status === 201,
    JSON.stringify(groupResult.body)
  );

  const group = groupResult.body;
  const bookings = Array.isArray(group.bookings)
    ? group.bookings
    : [];

  check(
    "Reservation group ID is returned",
    Boolean(group.reservation_group_id)
  );

  check(
    "Group reference is returned",
    Boolean(group.group_reference)
  );

  check(
    "Group contains exactly two child bookings",
    bookings.length === 2,
    `Received ${bookings.length}`
  );

  check(
    "Room count is two",
    Number(group.room_count) === 2,
    `Received ${group.room_count}`
  );

  check(
    "Both child bookings have IDs",
    bookings.length === 2 &&
    bookings.every((booking) => Boolean(booking.booking_id))
  );

  check(
    "Both child bookings belong to the same reservation group",
    bookings.length === 2 &&
    bookings.every(
      (booking) =>
        Number(booking.reservation_group_id) ===
        Number(group.reservation_group_id)
    )
  );

  check(
    "Both child bookings use the same guest",
    bookings.length === 2 &&
    bookings.every(
      (booking) => Number(booking.guest_id) === Number(guestId)
    )
  );

  check(
    "Both child bookings use the requested stay dates",
    bookings.length === 2 &&
    bookings.every(
      (booking) =>
        String(booking.check_in).slice(0, 10) === checkIn &&
        String(booking.check_out).slice(0, 10) === checkOut
    )
  );

  // ----------------------------------------------------------
  // 2. Duplicate room IDs must be rejected
  // ----------------------------------------------------------

  const duplicateResult = await call(
    "POST",
    "/api/bookings/group",
    {
      guest_id: guestId,
      check_in: checkIn,
      check_out: checkOut,
      rooms: [
        { room_id: roomC },
        { room_id: roomC },
      ],
    }
  );

  check(
    "Duplicate room IDs return HTTP 400",
    duplicateResult.status === 400,
    JSON.stringify(duplicateResult.body)
  );

  // ----------------------------------------------------------
  // 3. Invalid reservation source must be rejected
  // ----------------------------------------------------------

  const invalidSourceResult = await call(
    "POST",
    "/api/bookings/group",
    {
      guest_id: guestId,
      check_in: checkIn,
      check_out: checkOut,
      source: "InvalidSource",
      rooms: [
        { room_id: roomC },
        { room_id: roomE },
      ],
    }
  );

  check(
    "Invalid source returns HTTP 400",
    invalidSourceResult.status === 400,
    JSON.stringify(invalidSourceResult.body)
  );

  // ----------------------------------------------------------
  // 4. An occupied room must reject the entire group
  // ----------------------------------------------------------

  const blockerResult = await createSingleBooking(guestId, roomD);

  check(
    "Existing single-room booking can be created",
    blockerResult.status === 201,
    JSON.stringify(blockerResult.body)
  );

  const rollbackResult = await call(
    "POST",
    "/api/bookings/group",
    {
      guest_id: guestId,
      check_in: checkIn,
      check_out: checkOut,
      source: "Phone",
      rooms: [
        { room_id: roomC },
        { room_id: roomD },
      ],
    }
  );

  check(
    "Group containing an occupied room is rejected",
    rollbackResult.status === 409,
    JSON.stringify(rollbackResult.body)
  );

  // If the group transaction rolled back correctly, room C
  // should still be available for an ordinary single booking.
  const rollbackProof = await createSingleBooking(guestId, roomC);

  check(
    "Failed group creation rolls back earlier room allocations",
    rollbackProof.status === 201,
    JSON.stringify(rollbackProof.body)
  );

  // ----------------------------------------------------------
  // 5. Existing single-room API remains backward compatible
  // ----------------------------------------------------------

  const legacyResult = await createSingleBooking(guestId, roomE);

  check(
    "Existing POST /api/bookings still works",
    legacyResult.status === 201,
    JSON.stringify(legacyResult.body)
  );

  check(
    "Single-room booking has its own booking ID",
    Boolean(legacyResult.body.booking_id)
  );

  // ----------------------------------------------------------
  // Summary
  // ----------------------------------------------------------

  console.log("\n====================================");
  console.log(" RESERVATION GROUP TEST SUMMARY");
  console.log("====================================");
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  console.log(`Total:  ${passed + failed}`);
  console.log("====================================\n");

  if (failed > 0) {
    process.exitCode = 1;
  } else {
    console.log("🎉 All reservation group tests passed.");
  }
}

main().catch((error) => {
  console.error("\n❌ Reservation group test crashed:");
  console.error(error);
  process.exitCode = 1;
});
