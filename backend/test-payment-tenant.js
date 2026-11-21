/**
 * Payment tenant-isolation regression test.
 *
 * Run:
 *   node test-payment-tenant.js
 *
 * API running + migrations applied hone chahiye.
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
    return { status: 0, body: { message: err.message } };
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
    throw new Error(`${label} creation failed.`);
  }
  return record;
}

const day = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);

  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
};

async function main() {
  console.log(`Testing payment tenant isolation at ${BASE}\n`);

  // 1. Original hotel's Admin
  const originalToken = await signIn();

  if (!originalToken) {
    throw new Error("Original hotel's Admin login failed.");
  }

  // 2. Register another hotel
  const secondEmail = `tenant-payment-${tag}@hotel.test`;
  const secondPassword = "tenant-password-123";

  const registration = await raw(
    "POST",
    "/api/auth/register",
    {
      hotel_name: `Payment Tenant Hotel ${tag}`,
      full_name: "Payment Tenant Admin",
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
    { email: secondEmail, password: secondPassword },
    null
  );

  const secondToken = login.body?.token;

  if (!secondToken) {
    throw new Error(`Second hotel login failed: HTTP ${login.status}`);
  }

  console.log("PASS  Second hotel registered and logged in\n");

  // 3. Create guest in original hotel
  const guestResult = await raw(
    "POST",
    "/api/guests",
    {
      full_name: `Payment Tenant Guest ${tag}`,
      phone: `96${tag}01`.slice(0, 10),
      email: `payment-guest-${tag}@example.com`,
      id_type: "Aadhaar",
      id_number: `${tag}0800000`.slice(0, 12),
    },
    originalToken
  );

  if (guestResult.status !== 201) {
    throw new Error(
      `Guest creation failed: HTTP ${guestResult.status} - ` +
      `${guestResult.body?.message || "unknown error"}`
    );
  }

  const guest = requireRecord(
    guestResult.body,
    "Guest",
    "guest_id"
  );

  // 4. Create room
  const roomResult = await raw(
    "POST",
    "/api/rooms",
    {
      room_number: `P${tag}`.slice(0, 10),
      floor: 8,
      room_type: "Deluxe",
      price_per_night: 2000,
      capacity: 2,
    },
    originalToken
  );

  if (roomResult.status !== 201) {
    throw new Error(
      `Room creation failed: HTTP ${roomResult.status} - ` +
      `${roomResult.body?.message || "unknown error"}`
    );
  }

  const room = requireRecord(roomResult.body, "Room", "room_id");

  // 5. Create booking
  const bookingResult = await raw(
    "POST",
    "/api/bookings",
    {
      guest_id: guest.guest_id,
      room_id: room.room_id,
      check_in: day(0),
      check_out: day(2),
      adults: 2,
    },
    originalToken
  );

  if (bookingResult.status !== 201) {
    throw new Error(
      `Booking creation failed: HTTP ${bookingResult.status} - ` +
      `${bookingResult.body?.message || "unknown error"}`
    );
  }

  const booking = requireRecord(
    bookingResult.body,
    "Booking",
    "booking_id"
  );

  console.log("PASS  Original hotel guest, room and booking created\n");

  // 6. Create a completed payment in original hotel
  const paymentResult = await raw(
    "POST",
    "/api/payments",
    {
      booking_id: booking.booking_id,
      amount: 500,
      payment_method: "UPI",
      payment_status: "Completed",
      transaction_id: `PAY-${tag}`,
    },
    originalToken
  );

  if (paymentResult.status !== 201) {
    throw new Error(
      `Payment creation failed: HTTP ${paymentResult.status} - ` +
      `${paymentResult.body?.message || "unknown error"}`
    );
  }

  const payment = requireRecord(
    paymentResult.body,
    "Payment",
    "payment_id"
  );

  check(
    "Original hotel can create payment",
    payment.payment_status === "Completed" &&
      Number(payment.amount) === 500 &&
      Number(payment.booking_id) === Number(booking.booking_id)
  );

  // Snapshot immutable financial fields
  const snapshot = {
    payment_id: payment.payment_id,
    booking_id: payment.booking_id,
    amount: payment.amount,
    payment_method: payment.payment_method,
    payment_status: payment.payment_status,
    transaction_id: payment.transaction_id,
    paid_at: payment.paid_at,
    recorded_by: payment.recorded_by,
  };

  // 7. Other hotel's Admin cannot see original payment in list
  const secondList = await raw(
    "GET",
    "/api/payments",
    null,
    secondToken
  );

  check(
    "Other hotel cannot see original payment in list",
    secondList.status === 200 &&
      Array.isArray(secondList.body) &&
      !secondList.body.some(
        (p) => Number(p.payment_id) === Number(payment.payment_id)
      ),
    `HTTP ${secondList.status}`
  );

  // 8. Other hotel's Admin cannot read individual payment
  const secondGet = await raw(
    "GET",
    `/api/payments/${payment.payment_id}`,
    null,
    secondToken
  );

  check(
    "Other hotel cannot GET original payment",
    secondGet.status === 404,
    `expected 404, got ${secondGet.status}`
  );

  // 9. Other hotel's Admin cannot refund original payment
  const secondRefund = await raw(
    "PATCH",
    `/api/payments/${payment.payment_id}/status`,
    {
      payment_status: "Refunded",
      reason: "Cross-tenant security test",
    },
    secondToken
  );

  check(
    "Other hotel cannot refund original payment",
    secondRefund.status === 404,
    `expected 404, got ${secondRefund.status}`
  );

  // 10. Other hotel's Admin cannot create payment for original booking
  const crossCreate = await raw(
    "POST",
    "/api/payments",
    {
      booking_id: booking.booking_id,
      amount: 100,
      payment_method: "Cash",
      payment_status: "Completed",
      transaction_id: `CROSS-${tag}`,
    },
    secondToken
  );

  check(
    "Other hotel cannot create payment for original booking",
    crossCreate.status === 404,
    `expected 404, got ${crossCreate.status}`
  );

  // 11. Original payment remains unchanged
  const originalGet = await raw(
    "GET",
    `/api/payments/${payment.payment_id}`,
    null,
    originalToken
  );

  check(
    "Original hotel can still access its payment",
    originalGet.status === 200,
    `expected 200, got ${originalGet.status}`
  );

  if (originalGet.status === 200) {
    const current = originalGet.body;

    check(
      "Payment amount and method remain unchanged",
      Number(current.amount) === Number(snapshot.amount) &&
        current.payment_method === snapshot.payment_method,
      "financial details changed"
    );

    check(
      "Payment status remains Completed",
      current.payment_status === snapshot.payment_status,
      `got ${current.payment_status}`
    );

    check(
      "Payment transaction reference remains unchanged",
      current.transaction_id === snapshot.transaction_id
    );

    check(
      "Payment booking reference remains unchanged",
      Number(current.booking_id) === Number(snapshot.booking_id)
    );

    check(
      "Payment original paid_at and recorded_by remain unchanged",
      String(current.paid_at) === String(snapshot.paid_at) &&
        Number(current.recorded_by) === Number(snapshot.recorded_by)
    );
  }

  // Summary
  console.log("\n==========================================");
  console.log(`PASSED: ${passed}   FAILED: ${failed}`);
  console.log(`FINAL: ${passed} passed, ${failed} failed`);

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  failed++;
  console.error("\nPayment tenant test could not complete:", err.message);
  console.log(`\nFINAL: ${passed} passed, ${failed} failed`);
  process.exitCode = 1;
});
