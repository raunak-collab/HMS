
/**
 * Batch 2 regression tests - one or more per fixed defect.
 *
 *   node test-fixes.js
 *
 * Every check corresponds to a numbered issue in the fix list.
 * If one of these fails, a bug we already fixed has come back.
 */

import { BASE, signIn, authHeaders } from "./test-helpers.js";
import { pool } from "./src/config/db.js";

let passed = 0;
let failed = 0;

const unique = Date.now().toString().slice(-6);
const tag = `${Date.now()}${Math.floor(Math.random() * 1000)}`
  .slice(-8);

function check(name, condition, detail = "") {
  if (condition) {
    passed += 1;
    console.log(`PASS      ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL      ${name}  ${detail}`);
  }
}

async function raw(method, path, body, token) {
  const headers = token
    ? {
      ...(body !== undefined
        ? { "Content-Type": "application/json" }
        : {}),
      Authorization: `Bearer ${token}`,
    }
    : authHeaders(body !== undefined);

  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  let payload = null;

  if (res.status !== 204) {
    const text = await res.text();

    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = { raw: text };
      }
    }
  }

  return {
    status: res.status,
    body: payload,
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
    passed += 1;
    console.log(`PASS  ${String(status).padEnd(3)} ${name}`);
  } else {
    failed += 1;
    console.log(
      `FAIL  expected ${expected}, got ${status}  ${name}\n` +
      `      ${JSON.stringify(payload)?.slice(0, 250)}`
    );
  }

  return payload;
}

/**
 * Fixture creation must succeed before dependent tests continue.
 * This avoids undefined IDs and misleading failures.
 */
async function mustCall(
  name,
  expected,
  method,
  path,
  body,
  requiredFields = [],
  token
) {
  const { status, body: payload } = await raw(
    method,
    path,
    body,
    token
  );

  if (status !== expected) {
    throw new Error(
      `${name}: expected ${expected}, got ${status}. ` +
      `Response: ${JSON.stringify(payload)}`
    );
  }

  for (const field of requiredFields) {
    if (payload?.[field] === undefined || payload?.[field] === null) {
      throw new Error(
        `${name}: response is missing ${field}. ` +
        `Response: ${JSON.stringify(payload)}`
      );
    }
  }

  console.log(`FIXTURE ${status} ${name}`);

  return payload;
}

async function main() {
  console.log(`Testing ${BASE}\n`);

  const adminToken = await signIn();

  /**
   * Use PostgreSQL's own date for date-sensitive tests.
   *
   * This matters because createBooking() and checkIn() use CURRENT_DATE.
   * Using the JavaScript machine's date could create a mismatch when the
   * database and API machine have different timezones.
   */
  const { rows: dateRows } = await pool.query(
    "SELECT CURRENT_DATE::text AS today"
  );

  const databaseToday = dateRows[0]?.today;

  if (!databaseToday) {
    throw new Error("Could not read PostgreSQL CURRENT_DATE.");
  }

  function day(offset = 0) {
    const date = new Date(`${databaseToday}T00:00:00.000Z`);

    date.setUTCDate(date.getUTCDate() + offset);

    return date.toISOString().slice(0, 10);
  }

  const roomStatus = async (id) => {
    const { status, body } = await raw("GET", `/api/rooms/${id}`);

    if (status !== 200) {
      throw new Error(
        `Could not read room ${id}: ${status} ${JSON.stringify(body)}`
      );
    }

    return body?.status;
  };

  // -------------------------------------------------------------------------
  // Fixtures
  // -------------------------------------------------------------------------

  const guest = await mustCall(
    "create primary test guest",
    201,
    "POST",
    "/api/guests",
    {
      full_name: `Fix Test ${tag}`,
      phone: `98${unique}03`.slice(0, 10),
      id_type: "Aadhaar",
      id_number: `${unique}0300000`.slice(0, 12),
    },
    ["guest_id"]
  );

  const room = await mustCall(
    "create primary test room",
    201,
    "POST",
    "/api/rooms",
    {
      room_number: `F${tag}`.slice(0, 10),
      floor: 7,
      room_type: "Standard",
      price_per_night: 1000,
      capacity: 2,
    },
    ["room_id"]
  );

  const spare = await mustCall(
    "create spare test room",
    201,
    "POST",
    "/api/rooms",
    {
      room_number: `S${tag}`.slice(0, 10),
      floor: 7,
      room_type: "Suite",
      price_per_night: 4000,
      capacity: 4,
    },
    ["room_id"]
  );

  // =========================================================================
  console.log(
    "\n--- §4  booking UPDATE enforces every rule that CREATE does ---"
  );
  // =========================================================================

  const booking = await mustCall(
    "create booking for update tests",
    201,
    "POST",
    "/api/bookings",
    {
      guest_id: guest.guest_id,
      room_id: room.room_id,
      check_in: day(0),
      check_out: day(2),
      adults: 2,
    },
    ["booking_id"]
  );

  await t(
    "update cannot exceed room capacity",
    400,
    "PUT",
    `/api/bookings/${booking.booking_id}`,
    {
      children: 3,
    }
  );

  await t(
    "update cannot set check_out before check_in",
    400,
    "PUT",
    `/api/bookings/${booking.booking_id}`,
    {
      check_out: day(-1),
    }
  );

  await t(
    "update cannot point at a guest that does not exist",
    400,
    "PUT",
    `/api/bookings/${booking.booking_id}`,
    {
      guest_id: 2147483647,
    }
  );

  await t(
    "update cannot point at a room that does not exist",
    400,
    "PUT",
    `/api/bookings/${booking.booking_id}`,
    {
      room_id: 2147483647,
    }
  );

  await t(
    "update cannot set adults to zero",
    400,
    "PUT",
    `/api/bookings/${booking.booking_id}`,
    {
      adults: 0,
    }
  );

  await t(
    "update cannot set negative children",
    400,
    "PUT",
    `/api/bookings/${booking.booking_id}`,
    {
      children: -1,
    }
  );

  const edited = await t(
    "a legal update still works",
    200,
    "PUT",
    `/api/bookings/${booking.booking_id}`,
    {
      special_request: "High floor",
    }
  );

  /**
   * THE TIMEZONE REGRESSION.
   *
   * Editing one text field must not move the dates.
   * DATE values must remain plain YYYY-MM-DD strings.
   */
  check(
    "editing a text field does not move check_in",
    edited?.check_in === day(0),
    `expected ${day(0)}, got ${edited?.check_in}`
  );

  check(
    "editing a text field does not move check_out",
    edited?.check_out === day(2),
    `expected ${day(2)}, got ${edited?.check_out}`
  );

  check(
    "a DATE is returned as a plain date, not a timestamp",
    /^\d{4}-\d{2}-\d{2}$/.test(String(edited?.check_in)),
    `got ${edited?.check_in}`
  );

  // A second booking to clash with.
  const clash = await mustCall(
    "create booking on spare room for clash test",
    201,
    "POST",
    "/api/bookings",
    {
      guest_id: guest.guest_id,
      room_id: spare.room_id,
      check_in: day(5),
      check_out: day(8),
    },
    ["booking_id"]
  );

  await mustCall(
    "create competing booking on primary room",
    201,
    "POST",
    "/api/bookings",
    {
      guest_id: guest.guest_id,
      room_id: room.room_id,
      check_in: day(5),
      check_out: day(8),
    },
    ["booking_id"]
  );

  await t(
    "update cannot move a booking onto occupied dates",
    409,
    "PUT",
    `/api/bookings/${clash.booking_id}`,
    {
      room_id: room.room_id,
    }
  );

  // =========================================================================
  console.log("\n--- §5  double-booking: clean message, no SQL leaked ---");
  // =========================================================================

  const overlap = await t(
    "overlapping dates are refused",
    409,
    "POST",
    "/api/bookings",
    {
      guest_id: guest.guest_id,
      room_id: room.room_id,
      check_in: day(1),
      check_out: day(2),
    }
  );

  check(
    "the message is the one the spec asked for",
    overlap?.message ===
    "Room is already booked for the selected dates.",
    `got "${overlap?.message}"`
  );

  check(
    "no SQL, table names or Postgres detail in the response",
    !/\b(SELECT|INSERT|UPDATE FROM|constraint|gist|daterange)\b|pg_|Key \(/i
      .test(JSON.stringify(overlap)),
    JSON.stringify(overlap)
  );

  const dupRoom = await t(
    "duplicate room number is a clean 409",
    409,
    "POST",
    "/api/rooms",
    {
      room_number: `F${tag}`.slice(0, 10),
      floor: 7,
      room_type: "Standard",
      price_per_night: 1,
      capacity: 1,
    }
  );

  check(
    "duplicate-key error no longer leaks the column and value",
    !/Key \(|room_number\)=/.test(JSON.stringify(dupRoom)),
    JSON.stringify(dupRoom)
  );

  // =========================================================================
  console.log("\n--- §6  room status cannot contradict booking state ---");
  // =========================================================================

  await t(
    "a room cannot be forced Occupied by hand",
    409,
    "PATCH",
    `/api/rooms/${room.room_id}/status`,
    {
      status: "Occupied",
    }
  );

  await t(
    "a room cannot be forced Reserved by hand",
    409,
    "PATCH",
    `/api/rooms/${spare.room_id}/status`,
    {
      status: "Reserved",
    }
  );

  await t(
    "Available -> Maintenance is allowed",
    200,
    "PATCH",
    `/api/rooms/${spare.room_id}/status`,
    {
      status: "Maintenance",
    }
  );

  await t(
    "Maintenance cannot jump straight to Available",
    409,
    "PATCH",
    `/api/rooms/${spare.room_id}/status`,
    {
      status: "Available",
    }
  );

  await t(
    "Maintenance -> Cleaning is allowed",
    200,
    "PATCH",
    `/api/rooms/${spare.room_id}/status`,
    {
      status: "Cleaning",
    }
  );

  await t(
    "Cleaning -> Available is allowed when nothing is outstanding",
    200,
    "PATCH",
    `/api/rooms/${spare.room_id}/status`,
    {
      status: "Available",
    }
  );

  // =========================================================================
  console.log("\n--- §7  check-in guards ---");
  // =========================================================================

  const future = await mustCall(
    "create future booking",
    201,
    "POST",
    "/api/bookings",
    {
      guest_id: guest.guest_id,
      room_id: spare.room_id,
      check_in: day(20),
      check_out: day(22),
    },
    ["booking_id"]
  );

  await t(
    "cannot check in before the booking starts",
    400,
    "POST",
    `/api/bookings/${future.booking_id}/check-in`
  );

  await t(
    "take primary room out of service",
    200,
    "PATCH",
    `/api/rooms/${room.room_id}/status`,
    {
      status: "Maintenance",
    }
  );

  await t(
    "cannot check in to a room under maintenance",
    409,
    "POST",
    `/api/bookings/${booking.booking_id}/check-in`
  );

  await t(
    "Maintenance -> Cleaning",
    200,
    "PATCH",
    `/api/rooms/${room.room_id}/status`,
    {
      status: "Cleaning",
    }
  );

  await t(
    "cannot check in to a room still being cleaned",
    409,
    "POST",
    `/api/bookings/${booking.booking_id}/check-in`
  );

  await t(
    "Cleaning -> Available when no outstanding task exists",
    200,
    "PATCH",
    `/api/rooms/${room.room_id}/status`,
    {
      status: "Available",
    }
  );

  await t(
    "check-in works once the room is ready",
    200,
    "POST",
    `/api/bookings/${booking.booking_id}/check-in`
  );

  check(
    "room is Occupied after check-in",
    (await roomStatus(room.room_id)) === "Occupied"
  );

  // =========================================================================
  console.log("\n--- §8 / §9  check-out and housekeeping ---");
  // =========================================================================

  const cleaner = await mustCall(
    "create housekeeping employee",
    201,
    "POST",
    "/api/employees",
    {
      full_name: `Cleaner ${tag}`,
      phone: `92${tag}00`.slice(0, 10),
      department: "Housekeeping",
      role: "Cleaner",
      joining_date: "2026-01-01",
      salary: 15000,
    },
    ["employee_id"]
  );

  await t(
    "an occupied room cannot be edited by hand",
    409,
    "PATCH",
    `/api/rooms/${room.room_id}/status`,
    {
      status: "Cleaning",
    }
  );

  await t(
    "check out",
    200,
    "POST",
    `/api/bookings/${booking.booking_id}/check-out`
  );

  check(
    "check-out sends the room to Cleaning, not Available",
    (await roomStatus(room.room_id)) === "Cleaning"
  );

  /**
   * §2 early checkout on the SAME DAY as check-in.
   *
   * The guest checks in and out today. The booking must retain one billed
   * night, but the room is released from today using released_on.
   */
  const afterCheckout = await mustCall(
    "read booking after checkout",
    200,
    "GET",
    `/api/bookings/${booking.booking_id}`,
    undefined,
    ["booking_id"]
  );

  check(
    "same-day early checkout shrinks check_out",
    afterCheckout.check_out === day(1),
    afterCheckout.check_out
  );


  const tasks = await mustCall(
    "read Pending housekeeping tasks after checkout",
    200,
    "GET",
    `/api/housekeeping?room_id=${room.room_id}&status=Pending`,
    undefined
  );

  check(
    "check-out raised exactly one housekeeping task",
    Array.isArray(tasks) && tasks.length === 1,
    `got ${tasks?.length}`
  );

  const housekeepingId = tasks[0]?.housekeeping_id;

  if (!housekeepingId) {
    throw new Error(
      `The checkout housekeeping task has no ID: ${JSON.stringify(tasks)}`
    );
  }

  await t(
    "completing a clean with nobody assigned is refused",
    400,
    "PUT",
    `/api/housekeeping/${housekeepingId}`,
    {
      status: "Completed",
    }
  );

  const done = await t(
    "completing the clean releases the room",
    200,
    "PUT",
    `/api/housekeeping/${housekeepingId}`,
    {
      status: "Completed",
      employee_id: cleaner.employee_id,
    }
  );

  check(
    "the API says what happened to the room",
    done?.room_outcome === "Room is back on sale.",
    done?.room_outcome
  );

  check(
    "room is Available again",
    (await roomStatus(room.room_id)) === "Available"
  );

  const releasedTomorrow = await mustCall(
    "check room availability after checkout",
    200,
    "GET",
    `/api/rooms/available?check_in=${day(1)}&check_out=${day(2)}`,
    undefined
  );

  check(
    "room is bookable again from tomorrow once cleaned",
    Array.isArray(releasedTomorrow) &&
    releasedTomorrow.some((item) => item.room_id === room.room_id),
    JSON.stringify(releasedTomorrow?.map((item) => item.room_id))
  );

  await t(
    "a completed task cannot be reopened",
    400,
    "PUT",
    `/api/housekeeping/${housekeepingId}`,
    {
      status: "InProgress",
    }
  );

  // Housekeeping must NOT release a room that is still blocked.
  const fault = await mustCall(
    "report a maintenance fault",
    201,
    "POST",
    "/api/maintenance",
    {
      room_id: room.room_id,
      problem: `Leaking tap ${tag}`,
    },
    ["maintenance_id"]
  );

  check(
    "reporting a fault takes the room out of service",
    (await roomStatus(room.room_id)) === "Maintenance"
  );

  const resolved = await t(
    "resolving sends it for cleaning, not straight to sale",
    200,
    "PUT",
    `/api/maintenance/${fault.maintenance_id}`,
    {
      status: "Resolved",
      remarks: "Washer replaced",
    }
  );

  check(
    "room is Cleaning after the fault clears",
    (await roomStatus(room.room_id)) === "Cleaning",
    await roomStatus(room.room_id)
  );

  check(
    "resolving explains what happened to the room",
    typeof resolved?.room_outcome === "string",
    resolved?.room_outcome
  );

  await t(
    "a resolved ticket cannot be reopened",
    400,
    "PUT",
    `/api/maintenance/${fault.maintenance_id}`,
    {
      status: "InProgress",
    }
  );

  // =========================================================================
  console.log("\n--- §10 / §11  payment transitions and audit trail ---");
  // =========================================================================

  const stay = await mustCall(
    "create payment test booking",
    201,
    "POST",
    "/api/bookings",
    {
      guest_id: guest.guest_id,
      room_id: spare.room_id,
      check_in: day(0),
      check_out: day(2),
      adults: 2,
    },
    ["booking_id"]
  );

  await mustCall(
    "check in payment test booking",
    200,
    "POST",
    `/api/bookings/${stay.booking_id}/check-in`,
    undefined,
    ["booking_id"]
  );

  // 2 nights x 4000 = 8000.
  const part = await mustCall(
    "create partial payment",
    201,
    "POST",
    "/api/payments",
    {
      booking_id: stay.booking_id,
      amount: 3000,
      payment_method: "UPI",
      transaction_id: `TXN-${tag}`,
    },
    ["payment_id", "recorded_by"]
  );

  check(
    "a payment records WHO took it",
    part.recorded_by != null,
    JSON.stringify(part)?.slice(0, 160)
  );

  await t(
    "a payment cannot be created already Refunded",
    400,
    "POST",
    "/api/payments",
    {
      booking_id: stay.booking_id,
      amount: 100,
      payment_method: "Cash",
      payment_status: "Refunded",
    }
  );

  await t(
    "a payment cannot be created already Failed",
    400,
    "POST",
    "/api/payments",
    {
      booking_id: stay.booking_id,
      amount: 100,
      payment_method: "Cash",
      payment_status: "Failed",
    }
  );

  await t(
    "a refund needs a reason",
    400,
    "PATCH",
    `/api/payments/${part.payment_id}/status`,
    {
      payment_status: "Refunded",
    }
  );

  const refunded = await t(
    "refund with a reason",
    200,
    "PATCH",
    `/api/payments/${part.payment_id}/status`,
    {
      payment_status: "Refunded",
      reason: "Guest was double-charged",
    }
  );

  check(
    "the original amount is untouched by the refund",
    Number(refunded?.amount) === 3000,
    `got ${refunded?.amount}`
  );

  check(
    "the refund records who, when and why",
    refunded?.status_changed_by != null &&
    refunded?.status_changed_at != null &&
    refunded?.status_reason === "Guest was double-charged",
    JSON.stringify(refunded)?.slice(0, 220)
  );

  check(
    "the original transaction reference survives",
    refunded?.transaction_id === `TXN-${tag}`,
    refunded?.transaction_id
  );

  await t(
    "a refunded payment is final",
    400,
    "PATCH",
    `/api/payments/${part.payment_id}/status`,
    {
      payment_status: "Completed",
      reason: "changed my mind",
    }
  );

  await t(
    "cannot set a payment to the status it already has",
    400,
    "PATCH",
    `/api/payments/${part.payment_id}/status`,
    {
      payment_status: "Refunded",
      reason: "x",
    }
  );

  // A Pending payment completing must re-check the balance.
  const pending = await mustCall(
    "create Pending payment",
    201,
    "POST",
    "/api/payments",
    {
      booking_id: stay.booking_id,
      amount: 8000,
      payment_method: "Card",
      payment_status: "Pending",
    },
    ["payment_id"]
  );

  await mustCall(
    "create the remaining Completed payment",
    201,
    "POST",
    "/api/payments",
    {
      booking_id: stay.booking_id,
      amount: 8000,
      payment_method: "Cash",
    },
    ["payment_id"]
  );

  await t(
    "completing a Pending payment re-checks the balance",
    400,
    "PATCH",
    `/api/payments/${pending.payment_id}/status`,
    {
      payment_status: "Completed",
    }
  );

  await t(
    "a Pending payment can be marked Failed",
    200,
    "PATCH",
    `/api/payments/${pending.payment_id}/status`,
    {
      payment_status: "Failed",
    }
  );

  // =========================================================================
  console.log("\n--- §12  one definition of the balance ---");
  // =========================================================================

  const viaPayments = await mustCall(
    "read payment balance",
    200,
    "GET",
    `/api/payments/balance/${stay.booking_id}`,
    undefined,
    ["paid", "balance"]
  );

  const viaBooking = await mustCall(
    "read booking balance",
    200,
    "GET",
    `/api/bookings/${stay.booking_id}`,
    undefined,
    ["paid", "balance"]
  );

  await mustCall(
    "generate invoice",
    201,
    "POST",
    `/api/invoices/${stay.booking_id}`,
    {},
    ["invoice_id"]
  );

  const viaInvoice = await mustCall(
    "read generated invoice",
    200,
    "GET",
    `/api/invoices/${stay.booking_id}`,
    undefined,
    ["paid"]
  );

  check(
    "payments and bookings agree on what has been paid",
    Number(viaPayments.paid) === Number(viaBooking.paid),
    `${viaPayments.paid} vs ${viaBooking.paid}`
  );

  check(
    "payments and bookings agree on the balance",
    Number(viaPayments.balance) === Number(viaBooking.balance),
    `${viaPayments.balance} vs ${viaBooking.balance}`
  );

  check(
    "the invoice agrees on what has been paid",
    Number(viaInvoice.paid) === Number(viaPayments.paid),
    `${viaInvoice.paid} vs ${viaPayments.paid}`
  );

  check(
    "refunded money does not count as paid",
    Number(viaBooking.paid) === 8000,
    `paid=${viaBooking.paid}`
  );

  check(
    "the refund is reported separately",
    Number(viaBooking.refunded) === 3000,
    `refunded=${viaBooking.refunded}`
  );

  // =========================================================================
  console.log("\n--- §13  the tax rate is configurable and stamped ---");
  // =========================================================================

  const otherGuest = await mustCall(
    "create tax test guest",
    201,
    "POST",
    "/api/guests",
    {
      full_name: `Tax Test ${tag}`,
      phone: `98${unique}04`.slice(0, 10),
      id_type: "Aadhaar",
      id_number: `${unique}0400000`.slice(0, 12),
    },
    ["guest_id"]
  );

  const taxRoom = await mustCall(
    "create tax test room",
    201,
    "POST",
    "/api/rooms",
    {
      room_number: `T${tag}`.slice(0, 10),
      floor: 7,
      room_type: "Standard",
      price_per_night: 1000,
      capacity: 2,
    },
    ["room_id"]
  );

  const taxStay = await mustCall(
    "create future tax test booking",
    201,
    "POST",
    "/api/bookings",
    {
      guest_id: otherGuest.guest_id,
      room_id: taxRoom.room_id,
      check_in: day(30),
      check_out: day(31),
    },
    ["booking_id"]
  );

  const atFive = await mustCall(
    "preview invoice at 5 percent GST",
    200,
    "GET",
    `/api/invoices/preview/${taxStay.booking_id}?gst_percent=5`,
    undefined,
    ["gst", "gst_percent"]
  );

  check(
    "a supplied rate is applied",
    Number(atFive.gst) === 50 &&
    Number(atFive.gst_percent) === 5,
    JSON.stringify(atFive)
  );

  const stamped = await mustCall(
    "generate invoice at 5 percent GST",
    201,
    "POST",
    `/api/invoices/${taxStay.booking_id}`,
    {
      gst_percent: 5,
    },
    ["invoice_id", "gst_percent"]
  );

  check(
    "the rate actually used is stamped on the invoice",
    Number(stamped.gst_percent) === 5,
    JSON.stringify(stamped)
  );

  check(
    "grand_total = subtotal + gst - discount",
    Number(stamped.grand_total) ===
    Number(stamped.subtotal) +
    Number(stamped.gst) -
    Number(stamped.discount),
    JSON.stringify(stamped)
  );

  // =========================================================================
  console.log("\n--- §15  inventory movement history ---");
  // =========================================================================

  const inventoryItem = await mustCall(
    "create inventory ledger test item",
    201,
    "POST",
    "/api/inventory",
    {
      item_name: `Ledger Test ${tag}`,
      unit: "pieces",
      quantity: 100,
      minimum_stock: 10,
    },
    ["item_id"]
  );

  await t(
    "an adjustment without a reason is refused",
    400,
    "PATCH",
    `/api/inventory/${inventoryItem.item_id}/adjust`,
    {
      change: 10,
    }
  );

  await t(
    "stock in",
    200,
    "PATCH",
    `/api/inventory/${inventoryItem.item_id}/adjust`,
    {
      change: 25,
      reason: "Delivery from ABC Supplies",
    }
  );

  await t(
    "stock out",
    200,
    "PATCH",
    `/api/inventory/${inventoryItem.item_id}/adjust`,
    {
      change: -5,
      reason: "Damaged in transit",
    }
  );

  await t(
    "stock cannot go below zero",
    400,
    "PATCH",
    `/api/inventory/${inventoryItem.item_id}/adjust`,
    {
      change: -9999,
      reason: "typo",
    }
  );

  const ledger = await t(
    "the movement history is readable",
    200,
    "GET",
    `/api/inventory/${inventoryItem.item_id}/movements`
  );

  check(
    "opening stock, delivery and damage are all recorded",
    ledger?.length === 3,
    `got ${ledger?.length}`
  );

  check(
    "the failed adjustment left no row",
    ledger?.length === 3
  );

  check(
    "each row records before, change and after",
    ledger?.every(
      (movement) =>
        Number(movement.quantity_after) ===
        Number(movement.quantity_before) +
        Number(movement.change)
    ),
    JSON.stringify(ledger?.[0])
  );

  check(
    "the reason is preserved",
    ledger?.some(
      (movement) =>
        movement.reason === "Delivery from ABC Supplies"
    ),
    JSON.stringify(ledger?.map((movement) => movement.reason))
  );

  check(
    "the actor is recorded",
    ledger?.every((movement) => movement.created_by != null),
    JSON.stringify(ledger?.map((movement) => movement.created_by))
  );

  check(
    "the ledger reconciles with the current quantity",
    Number(ledger?.[0]?.quantity_after) === 120,
    `latest after=${ledger?.[0]?.quantity_after}`
  );

  // =========================================================================
  console.log("\n--- §16 / §17  food order price integrity ---");
  // =========================================================================

  /**
   * Do not depend on existing menu rows.
   *
   * The old test used menu[0] and menu[1], which failed on a fresh hotel
   * with an empty menu. Create two unique menu items for this test run.
   */
  const foodCategory = await mustCall(
    "create food regression category",
    201,
    "POST",
    "/api/menu/categories",
    {
      name: `Fix Food ${tag}`,
      description: "Food order regression fixtures",
    },
    ["category_id"]
  );

  const m0 = await mustCall(
    "create first food regression item",
    201,
    "POST",
    "/api/menu/items",
    {
      category_id: foodCategory.category_id,
      name: `Fix Dish A ${tag}`,
      price: 40,
    },
    ["menu_item_id", "price"]
  );

  const m1 = await mustCall(
    "create second food regression item",
    201,
    "POST",
    "/api/menu/items",
    {
      category_id: foodCategory.category_id,
      name: `Fix Dish B ${tag}`,
      price: 75,
    },
    ["menu_item_id", "price"]
  );

  // The stay was already checked in during §10.
  const foodStay = stay;

  const order = await mustCall(
    "create food order with client-supplied fake prices",
    201,
    "POST",
    "/api/food-orders",
    {
      booking_id: foodStay.booking_id,
      total_amount: 1,
      items: [
        {
          menu_item_id: m0.menu_item_id,
          quantity: 2,
          price: 1,
          unit_price: 1,
        },
        {
          menu_item_id: m1.menu_item_id,
          quantity: 4,
        },
      ],
    },
    ["order_id"]
  );

  const expected =
    2 * Number(m0.price) +
    4 * Number(m1.price);

  check(
    "client total and per-line prices are ignored",
    Number(order.total_amount) === expected,
    `expected ${expected}, got ${order.total_amount}`
  );

  await t(
    "an item that does not exist is refused",
    400,
    "POST",
    "/api/food-orders",
    {
      booking_id: foodStay.booking_id,
      items: [
        {
          menu_item_id: 2147483647,
          quantity: 1,
        },
      ],
    }
  );

  await t(
    "a zero quantity is refused",
    400,
    "POST",
    "/api/food-orders",
    {
      booking_id: foodStay.booking_id,
      items: [
        {
          menu_item_id: m0.menu_item_id,
          quantity: 0,
        },
      ],
    }
  );

  await t(
    "a negative quantity is refused",
    400,
    "POST",
    "/api/food-orders",
    {
      booking_id: foodStay.booking_id,
      items: [
        {
          menu_item_id: m0.menu_item_id,
          quantity: -2,
        },
      ],
    }
  );

  const fetched = await mustCall(
    "fetch the created food order",
    200,
    "GET",
    `/api/food-orders/${order.order_id}`,
    undefined,
    ["order_id"]
  );

  check(
    "the stored header matches the sum of its stored lines",
    Number(fetched.total_amount) ===
    fetched.items.reduce(
      (sum, item) =>
        sum + Number(item.quantity) * Number(item.price),
      0
    ),
    JSON.stringify(fetched)
  );

  // =========================================================================
  console.log("\n--- §3  inventory custom units reach the backend and stick ---");
  // =========================================================================

  const customUnitName = `Cartons${tag}`;

  const newUnit = await t(
    "Manager can add a custom unit",
    201,
    "POST",
    "/api/inventory/units",
    {
      unit_name: customUnitName,
    }
  );

  check(
    "the custom unit is flagged is_custom",
    newUnit?.is_custom === true,
    JSON.stringify(newUnit)
  );

  const unitList = await mustCall(
    "read inventory units",
    200,
    "GET",
    "/api/inventory/units",
    undefined
  );

  check(
    "the new unit appears in the dropdown list",
    unitList.some((unit) => unit.unit_name === customUnitName),
    JSON.stringify(unitList.map((unit) => unit.unit_name))
  );

  const itemWithCustomUnit = await t(
    "an item can use the newly created custom unit",
    201,
    "POST",
    "/api/inventory",
    {
      item_name: `Custom-unit item ${tag}`,
      unit: customUnitName,
      quantity: "3",
    }
  );

  check(
    "the item saved with the custom unit",
    itemWithCustomUnit?.unit === customUnitName,
    JSON.stringify(itemWithCustomUnit)
  );

  if (!itemWithCustomUnit?.item_id) {
    throw new Error(
      `Custom-unit inventory item was not created: ` +
      `${JSON.stringify(itemWithCustomUnit)}`
    );
  }

  /**
   * The reported value "bottle":
   * 201 on a fresh database, or 409 if it already exists.
   */
  const bottle = await raw(
    "POST",
    "/api/inventory/units",
    {
      unit_name: "bottle",
    }
  );

  check(
    'adding "bottle" is accepted or it already exists',
    bottle.status === 201 ||
    (
      bottle.status === 409 &&
      /already exists/.test(bottle.body?.message ?? "")
    ),
    `${bottle.status} ${JSON.stringify(bottle.body)}`
  );

  const unitsAfterBottle = await mustCall(
    "read units after bottle registration",
    200,
    "GET",
    "/api/inventory/units",
    undefined
  );

  check(
    '"bottle" is in the unit dropdown list',
    unitsAfterBottle.some((unit) => unit.unit_name === "bottle")
  );

  const bottleItem = await t(
    'an item can be created with unit "bottle"',
    201,
    "POST",
    "/api/inventory",
    {
      item_name: `Mineral water ${tag}`,
      unit: "bottle",
      quantity: "12",
    }
  );

  check(
    'the saved item really has unit "bottle"',
    bottleItem?.unit === "bottle",
    JSON.stringify(bottleItem)
  );

  await t(
    "a made-up unit that was never added is refused",
    400,
    "POST",
    "/api/inventory",
    {
      item_name: `Bad-unit item ${tag}`,
      unit: `NotReal${tag}`,
    }
  );

  await t(
    "a duplicate custom unit name is refused",
    409,
    "POST",
    "/api/inventory/units",
    {
      unit_name: customUnitName,
    }
  );

  // =========================================================================
  console.log(
    "\n--- §4  Restaurant may view/adjust inventory, never create items ---"
  );
  // =========================================================================

  /**
   * Admin creates a Restaurant staff account inside this hotel.
   * Registration inherits the authenticated Admin's hotel_id.
   */
  const restaurantEmail = `restaurant.probe.${tag}@hotel.test`;
  const restaurantPassword = "probe-pass-123";

  const restaurantUser = await mustCall(
    "create Restaurant staff account",
    201,
    "POST",
    "/api/auth/register",
    {
      full_name: `Restaurant Probe ${tag}`,
      email: restaurantEmail,
      password: restaurantPassword,
      role: "Restaurant",
    },
    ["user_id"]
  );

  const restaurantLogin = await mustCall(
    "login as Restaurant staff",
    200,
    "POST",
    "/api/auth/login",
    {
      email: restaurantEmail,
      password: restaurantPassword,
    },
    ["token", "user"]
  );

  check(
    "the second account has Restaurant role",
    restaurantLogin.user.role === "Restaurant",
    JSON.stringify(restaurantLogin.user)
  );

  const restaurantToken = restaurantLogin.token;

  const restaurantCreateAttempt = await raw(
    "POST",
    "/api/inventory",
    {
      item_name: `Restaurant item ${tag}`,
      unit: "pieces",
    },
    restaurantToken
  );

  check(
    "Restaurant is refused creating an inventory item (403)",
    restaurantCreateAttempt.status === 403,
    restaurantCreateAttempt.status
  );

  const restaurantUnitAttempt = await raw(
    "POST",
    "/api/inventory/units",
    {
      unit_name: `RestaurantUnit${tag}`,
    },
    restaurantToken
  );

  check(
    "Restaurant is refused adding a custom unit (403)",
    restaurantUnitAttempt.status === 403,
    restaurantUnitAttempt.status
  );

  const restaurantAdjustAttempt = await raw(
    "PATCH",
    `/api/inventory/${itemWithCustomUnit.item_id}/adjust`,
    {
      change: 1,
      reason: "Restaurant probe - allowed",
    },
    restaurantToken
  );

  check(
    "Restaurant CAN adjust an existing item's stock",
    restaurantAdjustAttempt.status === 200,
    restaurantAdjustAttempt.status
  );

  const restaurantViewAttempt = await raw(
    "GET",
    "/api/inventory",
    undefined,
    restaurantToken
  );

  check(
    "Restaurant CAN still view inventory",
    restaurantViewAttempt.status === 200 &&
    Array.isArray(restaurantViewAttempt.body),
    `${restaurantViewAttempt.status} ${JSON.stringify(restaurantViewAttempt.body)}`
  );

  void restaurantUser;
  void adminToken;

  // =========================================================================
  console.log("\n--- §19  errors never leak internals ---");
  // =========================================================================

  const leaks = [
    ["GET", "/api/guests/abc"],
    ["GET", "/api/bookings/2147483647"],
    ["POST", "/api/guests", { full_name: "x" }],
    [
      "POST",
      "/api/rooms",
      {
        room_number: `X${tag}`.slice(0, 10),
        floor: 1,
        room_type: "InvalidRoomType",
        price_per_night: 1,
        capacity: 1,
      },
    ],
  ];

  let clean = true;

  for (const [method, path, body] of leaks) {
    const { body: payload } = await raw(method, path, body);

    const text = JSON.stringify(payload);

    if (
      /\bat \/|\.js:\d+|node_modules|\/home\/|[A-Z]:\\\\|password|postgres:\/\/|pg_|Key \(/i
        .test(text)
    ) {
      clean = false;

      console.log(
        `      leak in ${method} ${path}: ${text.slice(0, 180)}`
      );
    }

    if (
      !payload ||
      typeof payload.error !== "string" ||
      typeof payload.message !== "string"
    ) {
      clean = false;

      console.log(
        `      wrong shape from ${method} ${path}: ${text.slice(0, 180)}`
      );
    }
  }

  check(
    "every error is {error, message} with no stack, path, or credentials",
    clean
  );

  // =========================================================================
  console.log("\n--- Final result ---");
  // =========================================================================

  console.log("=".repeat(46));
  console.log(`PASSED: ${passed}   FAILED: ${failed}`);
  console.log("=".repeat(46));

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main()
  .catch((err) => {
    console.error("\nBatch 2 regression tests aborted:");
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end().catch((err) => {
      console.error("Could not close database pool:", err.message);
      process.exitCode = 1;
    });
  });
