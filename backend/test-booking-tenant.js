/**
 * Booking tenant-isolation regression test.
 *
 * Run:
 *   node test-booking-tenant.js
 *
 * API running + migrations applied hone chahiye.
 *
 * Checks:
 * - Another hotel's Admin cannot read a booking.
 * - Another hotel's Admin cannot update/cancel/check-in/check-out.
 * - Original hotel's booking records remain unchanged.
 */

import { BASE, signIn } from "./test-helpers.js";

const tag = Date.now().toString().slice(-6);

let passed = 0;
let failed = 0;

async function raw(method, path, body, token) {
  try {
    const hasBody = body !== undefined && body !== null;

    const res = await fetch(BASE + path, {
      method,
      headers: {
        ...(hasBody ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: hasBody ? JSON.stringify(body) : undefined,
    });

    return {
      status: res.status,
      body:
        res.status === 204
          ? null
          : await res.json().catch(() => null),
    };
  } catch (err) {
    return {
      status: 0,
      body: { message: err.message },
    };
  }
}

function check(name, condition, detail = "") {
  if (condition) {
    passed++;
    console.log(`PASS  ${name}`);
  } else {
    failed++;
    console.log(`FAIL  ${name} ${detail}`);
  }
}

function requireRecord(record, label, idField) {
  if (!record || !record[idField]) {
    throw new Error(`${label} creation failed. Cannot continue.`);
  }

  return record;
}

const day = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);

  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const date = String(d.getDate()).padStart(2, "0");

  return `${year}-${month}-${date}`;
};

async function main() {
  console.log(`Testing booking tenant isolation at ${BASE}\n`);

  // --------------------------------------------------
  // 1. Original hotel's Admin
  // --------------------------------------------------

  const originalToken = await signIn();

  if (!originalToken) {
    throw new Error("Original hotel's Admin login failed.");
  }

  // --------------------------------------------------
  // 2. Register another hotel
  // --------------------------------------------------

  const secondEmail = `tenant-booking-${tag}@hotel.test`;
  const secondPassword = "tenant-password-123";

  const registration = await raw(
    "POST",
    "/api/auth/register",
    {
      hotel_name: `Booking Tenant Hotel ${tag}`,
      full_name: "Booking Tenant Admin",
      email: secondEmail,
      password: secondPassword,
    },
    null
  );

  if (registration.status !== 201) {
    throw new Error(
      `Second hotel registration failed: HTTP ${registration.status} - ` +
        `${registration.body?.message || "unknown error"}`
    );
  }

  const login = await raw(
    "POST",
    "/api/auth/login",
    {
      email: secondEmail,
      password: secondPassword,
    },
    null
  );

  const secondToken = login.body?.token;

  if (!secondToken) {
    throw new Error(`Second hotel login failed: HTTP ${login.status}`);
  }

  console.log("PASS  Second hotel registered and logged in\n");

  // --------------------------------------------------
  // 3. Create original hotel's guest
  // --------------------------------------------------

  const guestResult = await raw(
    "POST",
    "/api/guests",
    {
      full_name: `Tenant Booking Guest ${tag}`,
      phone: `96${tag}01`.slice(0, 10),
      email: `tenant-booking-guest-${tag}@example.com`,
      id_type: "Aadhaar",
      id_number: `${tag}0800000`.slice(0, 12),
    },
    originalToken
  );

  if (guestResult.status !== 201) {
    throw new Error(
      `Original guest creation failed: HTTP ${guestResult.status} - ` +
        `${guestResult.body?.message || "unknown error"}`
    );
  }

  const guest = requireRecord(
    guestResult.body,
    "Original guest",
    "guest_id"
  );

  // --------------------------------------------------
  // 4. Create five rooms
  // Each booking gets its own room so that one
  // mutation cannot affect another test.
  // --------------------------------------------------

  const rooms = [];

  for (let i = 1; i <= 5; i++) {
    const result = await raw(
      "POST",
      "/api/rooms",
      {
        room_number: `T${tag}${i}`.slice(0, 10),
        floor: 8,
        room_type: "Deluxe",
        price_per_night: 2000,
        capacity: 2,
      },
      originalToken
    );

    if (result.status !== 201) {
      throw new Error(
        `Room ${i} creation failed: HTTP ${result.status} - ` +
          `${result.body?.message || "unknown error"}`
      );
    }

    rooms.push(
      requireRecord(result.body, `Room ${i}`, "room_id")
    );
  }

  // --------------------------------------------------
  // 5. Create five independent bookings
  // --------------------------------------------------

  const bookings = [];

  for (let i = 0; i < rooms.length; i++) {
    const result = await raw(
      "POST",
      "/api/bookings",
      {
        guest_id: guest.guest_id,
        room_id: rooms[i].room_id,
        check_in: day(0),
        check_out: day(2),
        adults: 2,
      },
      originalToken
    );

    if (result.status !== 201) {
      throw new Error(
        `Booking ${i + 1} creation failed: HTTP ${result.status} - ` +
          `${result.body?.message || "unknown error"}`
      );
    }

    bookings.push(
      requireRecord(result.body, `Booking ${i + 1}`, "booking_id")
    );
  }

  console.log("PASS  Created five independent original-hotel bookings\n");

  // --------------------------------------------------
  // 6. Prepare one booking for checkout test.
  // It must already be CheckedIn for a valid checkout.
  // --------------------------------------------------

  const checkoutBooking = bookings[4];

  const checkInResult = await raw(
    "POST",
    `/api/bookings/${checkoutBooking.booking_id}/check-in`,
    null,
    originalToken
  );

  if (checkInResult.status !== 200) {
    throw new Error(
      `Could not prepare checkout booking: HTTP ${checkInResult.status} - ` +
        `${checkInResult.body?.message || "unknown error"}`
    );
  }

  // --------------------------------------------------
  // 7. Cross-tenant attempts
  // Each mutation uses a separate booking.
  // --------------------------------------------------

  const [readBooking, updateBooking, cancelBooking, checkInBooking] =
    bookings;

  const attempts = [
    {
      name: "Other hotel's Admin cannot read booking",
      method: "GET",
      path: `/api/bookings/${readBooking.booking_id}`,
      body: null,
    },
    {
      name: "Other hotel's Admin cannot update booking",
      method: "PUT",
      path: `/api/bookings/${updateBooking.booking_id}`,
      body: { adults: 1 },
    },
    {
      name: "Other hotel's Admin cannot cancel booking",
      method: "POST",
      path: `/api/bookings/${cancelBooking.booking_id}/cancel`,
      body: null,
    },
    {
      name: "Other hotel's Admin cannot check-in booking",
      method: "POST",
      path: `/api/bookings/${checkInBooking.booking_id}/check-in`,
      body: null,
    },
    {
      name: "Other hotel's Admin cannot check-out booking",
      method: "POST",
      path: `/api/bookings/${checkoutBooking.booking_id}/check-out`,
      body: null,
    },
  ];

  for (const attempt of attempts) {
    const result = await raw(
      attempt.method,
      attempt.path,
      attempt.body,
      secondToken
    );

    check(
      attempt.name,
      result.status === 404,
      `expected 404, got ${result.status}`
    );
  }

  // --------------------------------------------------
  // 8. Verify original hotel's records are unchanged
  // --------------------------------------------------

  const expectedStatuses = [
    "Confirmed",
    "Confirmed",
    "Confirmed",
    "Confirmed",
    "CheckedIn",
  ];

  for (let i = 0; i < bookings.length; i++) {
    const id = bookings[i].booking_id;

    const result = await raw(
      "GET",
      `/api/bookings/${id}`,
      null,
      originalToken
    );

    check(
      `Original booking ${id} remains accessible`,
      result.status === 200,
      `expected 200, got ${result.status}`
    );

    if (result.status === 200) {
      const booking = result.body;

      check(
        `Booking ${id} status remains unchanged`,
        booking.booking_status === expectedStatuses[i],
        `expected ${expectedStatuses[i]}, got ${booking.booking_status}`
      );

      check(
        `Booking ${id} guest and room remain unchanged`,
        Number(booking.guest_id) === Number(guest.guest_id) &&
          Number(booking.room_id) === Number(rooms[i].room_id),
        "guest_id or room_id changed"
      );

      check(
        `Booking ${id} dates and adults remain unchanged`,
        String(booking.check_in).slice(0, 10) === day(0) &&
          String(booking.check_out).slice(0, 10) === day(2) &&
          Number(booking.adults) === 2,
        "booking details changed"
      );
    }
  }

  // --------------------------------------------------
  // Summary
  // --------------------------------------------------

  console.log("\n==========================================");
  console.log(`PASSED: ${passed}   FAILED: ${failed}`);
  console.log(`FINAL: ${passed} passed, ${failed} failed`);

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  failed++;
  console.error("\nBooking tenant test could not complete:", err.message);
  console.log(`\nFINAL: ${passed} passed, ${failed} failed`);
  process.exitCode = 1;
});
