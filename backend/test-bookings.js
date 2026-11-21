/**
 * Pass 2 end-to-end test: one complete stay, from booking to clean room.
 *
 * Start the server (npm run dev), then in a second terminal:
 *
 *   node test-bookings.js
 *
 * This walks a guest through the entire lifecycle and checks the rules along
 * the way - overlapping bookings, illegal state changes, overpayment, the
 * room status following the booking at each step.
 *
 * It writes real rows. Dev database only.
 */

import { BASE, signIn, authHeaders } from "./test-helpers.js";

/**
 * Guest phone numbers must be unique PER RUN.
 *
 * Duplicate detection (§14) refuses a number already on file, and it is right
 * to - but a hardcoded number means the second run of this suite fails for a
 * reason that has nothing to do with what it is testing.
 */
const unique = Date.now().toString().slice(-6);

let passed = 0;
let failed = 0;

const tag = Date.now().toString().slice(-5);

/**
 * Use local calendar dates.
 *
 * toISOString() converts local time to UTC and can shift the calendar date
 * in timezones such as India. These tests use hotel-local date-only values.
 */
const day = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);

  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const date = String(d.getDate()).padStart(2, "0");

  return `${year}-${month}-${date}`;
};

async function call(method, path, body) {
  const hasBody = body !== undefined && body !== null;

  const res = await fetch(BASE + path, {
    method,
    headers: authHeaders(hasBody),
    body: hasBody ? JSON.stringify(body) : undefined,
  });

  return {
    status: res.status,
    body:
      res.status === 204
        ? null
        : await res.json().catch(() => null),
  };
}

async function t(name, expected, method, path, body) {
  const { status, body: payload } = await call(
    method,
    path,
    body,
  );

  if (status === expected) {
    passed += 1;
    console.log(`PASS  ${String(status).padEnd(3)} ${name}`);
  } else {
    failed += 1;
    console.log(
      `FAIL  expected ${expected}, got ${status}  ${name}\n      ${JSON.stringify(payload)?.slice(0, 180)}`,
    );
  }

  return payload;
}

function check(name, condition, detail = "") {
  if (condition) {
    passed += 1;
    console.log(`PASS      ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL      ${name}  ${detail}`);
  }
}

/**
 * Stop the suite when a required fixture was not created.
 * Continuing with undefined IDs would make later failures misleading.
 */
function requireRecord(record, label, idField) {
  if (!record || !record[idField]) {
    throw new Error(
      `${label} was not created successfully. Cannot continue this test.`,
    );
  }

  return record;
}

const roomStatus = async (id) =>
  (await call("GET", `/api/rooms/${id}`)).body?.status;

async function main() {
  console.log(`Testing ${BASE}\n`);

  const token = await signIn();

  if (!token) {
    throw new Error("Admin sign-in failed. Cannot run booking tests.");
  }

  // ---------------------------------------------------------------- setup

  const guest = requireRecord(
    await t("create test guest", 201, "POST", "/api/guests", {
      full_name: `Booking Test ${tag}`,
      phone: `98${unique}02`.slice(0, 10),
      id_type: "Aadhaar",
      id_number: `${unique}0200000`.slice(0, 12),
    }),
    "Guest",
    "guest_id",
  );

  const room = requireRecord(
    await t("create test room", 201, "POST", "/api/rooms", {
      room_number: `B${tag}`.slice(0, 10),
      floor: 8,
      room_type: "Deluxe",
      price_per_night: 2000,
      capacity: 2,
    }),
    "Room",
    "room_id",
  );

  console.log(
    `Using guest #${guest.guest_id} and room ${room.room_number} at 2000/night\n`,
  );

  // ---------------------------------------------------------------- booking

  console.log("--- creating bookings ---");

  const booking = requireRecord(
    await t(
      "book 3 nights from today",
      201,
      "POST",
      "/api/bookings",
      {
        guest_id: guest.guest_id,
        room_id: room.room_id,
        check_in: day(0),
        check_out: day(3),
        adults: 2,
      },
    ),
    "Main booking",
    "booking_id",
  );

  await t(
    "REJECT an overlapping booking (exclusion constraint)",
    409,
    "POST",
    "/api/bookings",
    {
      guest_id: guest.guest_id,
      room_id: room.room_id,
      check_in: day(1),
      check_out: day(2),
    },
  );

  const adjacent = requireRecord(
    await t(
      "ALLOW a booking starting the day the last one ends",
      201,
      "POST",
      "/api/bookings",
      {
        guest_id: guest.guest_id,
        room_id: room.room_id,
        check_in: day(3),
        check_out: day(5),
      },
    ),
    "Adjacent booking",
    "booking_id",
  );

  await t(
    "reject more guests than the room sleeps",
    400,
    "POST",
    "/api/bookings",
    {
      guest_id: guest.guest_id,
      room_id: room.room_id,
      check_in: day(10),
      check_out: day(11),
      adults: 2,
      children: 3,
    },
  );

  await t(
    "reject check_out before check_in",
    400,
    "POST",
    "/api/bookings",
    {
      guest_id: guest.guest_id,
      room_id: room.room_id,
      check_in: day(10),
      check_out: day(9),
    },
  );

  await t(
    "reject a booking for a room that doesn't exist",
    400,
    "POST",
    "/api/bookings",
    {
      guest_id: guest.guest_id,
      room_id: 999999,
      check_in: day(10),
      check_out: day(11),
    },
  );

  /**
   * §5 a NEW booking cannot start in the past - but this must not touch a
   * booking that already exists with a past check_in (a historical stay must
   * stay exactly as it was recorded), and check_in of TODAY must still be
   * allowed (it is not "before today"). Uses its own room so these dates
   * cannot collide with the bookings already made against `room` above.
   */
  const pastDateRoom = requireRecord(
    await t("create room for past-date tests", 201, "POST", "/api/rooms", {
      room_number: `PD${tag}`.slice(0, 10),
      floor: 3,
      room_type: "Standard",
      price_per_night: 1500,
      capacity: 2,
    }),
    "Past-date test room",
    "room_id",
  );

  await t(
    "reject a new booking with a check_in before today",
    400,
    "POST",
    "/api/bookings",
    {
      guest_id: guest.guest_id,
      room_id: pastDateRoom.room_id,
      check_in: day(-3),
      check_out: day(-1),
    },
  );

  const todayBooking = await t(
    "check_in of today is still allowed (not 'before today')",
    201,
    "POST",
    "/api/bookings",
    {
      guest_id: guest.guest_id,
      room_id: pastDateRoom.room_id,
      check_in: day(0),
      check_out: day(1),
    },
  );

  check(
    "today-check_in booking was actually created",
    Boolean(todayBooking?.booking_id),
  );

  // FAILURE 2 (manual testing): the exact range that was accepted on
  // 2026-09-21, expressed relative to today - a week ago -> four days ago.

  await t(
    "reject the reported past range (7 -> 4 days ago)",
    400,
    "POST",
    "/api/bookings",
    {
      guest_id: guest.guest_id,
      room_id: pastDateRoom.room_id,
      check_in: day(-7),
      check_out: day(-4),
    },
  );

  await t(
    "reject a range that started yesterday even if it ends in the future",
    400,
    "POST",
    "/api/bookings",
    {
      guest_id: guest.guest_id,
      room_id: pastDateRoom.room_id,
      check_in: day(-1),
      check_out: day(3),
    },
  );

  const pastRoomBookings = await call(
    "GET",
    `/api/bookings?room_id=${pastDateRoom.room_id}&limit=50`,
  );

  const pastRoomRows = pastRoomBookings.body?.data ?? [];

  check(
    "a refused past booking left nothing behind",
    !pastRoomRows.some(
      (b) => String(b.check_in).slice(0, 10) < day(0),
    ),
  );

  check(
    "room reserved for a booking starting today",
    (await roomStatus(room.room_id)) === "Reserved",
    `got '${await roomStatus(room.room_id)}'`,
  );

  const available = await t(
    "availability request succeeds",
    200,
    "GET",
    `/api/rooms/available?check_in=${day(1)}&check_out=${day(2)}`,
  );

  check(
    "booked room is not offered as available",
    Array.isArray(available) &&
    !available.some((r) => r.room_id === room.room_id),
    JSON.stringify(available)?.slice(0, 160),
  );

  // ---------------------------------------------------------------- check-in

  console.log("\n--- check-in ---");

  await t(
    "cancel the second booking",
    200,
    "POST",
    `/api/bookings/${adjacent.booking_id}/cancel`,
  );

  await t(
    "a cancelled booking cannot be cancelled twice",
    400,
    "POST",
    `/api/bookings/${adjacent.booking_id}/cancel`,
  );

  await t(
    "a cancelled booking cannot be checked in",
    400,
    "POST",
    `/api/bookings/${adjacent.booking_id}/check-in`,
  );

  await t(
    "rebooking the freed dates now succeeds",
    201,
    "POST",
    "/api/bookings",
    {
      guest_id: guest.guest_id,
      room_id: room.room_id,
      check_in: day(3),
      check_out: day(4),
    },
  );

  await t(
    "check in",
    200,
    "POST",
    `/api/bookings/${booking.booking_id}/check-in`,
  );

  check(
    "room is now Occupied",
    (await roomStatus(room.room_id)) === "Occupied",
  );

  await t(
    "cannot check in twice",
    400,
    "POST",
    `/api/bookings/${booking.booking_id}/check-in`,
  );

  await t(
    "cannot cancel a guest who has arrived",
    400,
    "POST",
    `/api/bookings/${booking.booking_id}/cancel`,
  );

  await t(
    "cannot edit a booking once checked in",
    409,
    "PUT",
    `/api/bookings/${booking.booking_id}`,
    { adults: 1 },
  );

  // ---------------------------------------------------------------- food

  console.log("\n--- room service ---");

  // Orders now name MENU ITEMS; the price is the menu's, read on the server.
  // This test creates its OWN two available items in a dedicated category,
  // rather than reading menu[0]/menu[1] from whatever the seed/DB happens to
  // hold. The positional read broke the moment a database had fewer than two
  // available menu items (e.g. after some were marked unavailable) - that is
  // a property of the ambient data, not of the code under test.

  // t() returns the response body directly, unlike call() which returns
  // { status, body }.

  const foodCat = requireRecord(
    await t(
      "create a menu category for this run",
      201,
      "POST",
      "/api/menu/categories",
      { name: `Booking Test ${tag}` },
    ),
    "Menu category",
    "category_id",
  );

  const dosa = requireRecord(
    await t(
      "add the first orderable item",
      201,
      "POST",
      "/api/menu/items",
      {
        category_id: foodCat.category_id,
        name: `Test Dosa ${tag}`,
        price: 120,
      },
    ),
    "First menu item",
    "menu_item_id",
  );

  const drink = requireRecord(
    await t(
      "add the second orderable item",
      201,
      "POST",
      "/api/menu/items",
      {
        category_id: foodCat.category_id,
        name: `Test Coffee ${tag}`,
        price: 110,
      },
    ),
    "Second menu item",
    "menu_item_id",
  );

  const order = requireRecord(
    await t(
      "order food to the room",
      201,
      "POST",
      "/api/food-orders",
      {
        booking_id: booking.booking_id,
        items: [
          { menu_item_id: dosa.menu_item_id, quantity: 2 },
          { menu_item_id: drink.menu_item_id, quantity: 3 },
        ],
      },
    ),
    "Food order",
    "order_id",
  );

  const expectedFood =
    2 * Number(dosa.price) + 3 * Number(drink.price);

  check(
    "order total computed from the menu, not sent by the client",
    Number(order.total_amount) === expectedFood,
    `expected ${expectedFood}, got ${order.total_amount}`,
  );

  await t(
    "cannot jump Pending straight to Served",
    400,
    "PATCH",
    `/api/food-orders/${order.order_id}/status`,
    { status: "Served" },
  );

  await t(
    "Pending -> Preparing",
    200,
    "PATCH",
    `/api/food-orders/${order.order_id}/status`,
    { status: "Preparing" },
  );

  await t(
    "Preparing -> Served",
    200,
    "PATCH",
    `/api/food-orders/${order.order_id}/status`,
    { status: "Served" },
  );

  await t(
    "a served order is final",
    400,
    "PATCH",
    `/api/food-orders/${order.order_id}/status`,
    { status: "Cancelled" },
  );

  await t(
    "reject an empty order",
    400,
    "POST",
    "/api/food-orders",
    {
      booking_id: booking.booking_id,
      items: [],
    },
  );

  // ---------------------------------------------------------------- money

  console.log("\n--- billing ---");

  const preview = await t(
    "preview the bill",
    200,
    "GET",
    `/api/invoices/preview/${booking.booking_id}`,
  );

  const expectedSubtotal = 3 * 2000 + expectedFood;
  // 3 nights + food (menu-priced)

  const expectedGst = Number(
    ((expectedSubtotal * 12) / 100).toFixed(2)
  );

  const expectedGrandTotal = Number(
    (expectedSubtotal + expectedGst).toFixed(2)
  );

  check(
    "subtotal = nights x rate + food",
    Number(preview?.subtotal) === expectedSubtotal,
    `expected ${expectedSubtotal}, got ${preview?.subtotal}`,
  );

  check(
    "GST is 12% of the subtotal",
    Number(preview?.gst) === expectedGst,
    `expected ${expectedGst}, got ${preview?.gst}`,
  );

  check(
    "grand total = subtotal + GST",
    Number(preview?.grand_total) === expectedGrandTotal,
    `expected ${expectedGrandTotal}, got ${preview?.grand_total}`,
  );

  await t(
    "refuse a payment larger than the balance",
    400,
    "POST",
    "/api/payments",
    {
      booking_id: booking.booking_id,
      amount: 999999,
      payment_method: "Cash",
    },
  );

  await t(
    "refuse a zero payment",
    400,
    "POST",
    "/api/payments",
    {
      booking_id: booking.booking_id,
      amount: 0,
      payment_method: "Cash",
    },
  );

  await t(
    "refuse an unknown payment method",
    400,
    "POST",
    "/api/payments",
    {
      booking_id: booking.booking_id,
      amount: 100,
      payment_method: "Barter",
    },
  );

  await t(
    "take a part payment",
    201,
    "POST",
    "/api/payments",
    {
      booking_id: booking.booking_id,
      amount: 2000,
      payment_method: "UPI",
      transaction_id: `TXN${tag}`,
    },
  );

  const afterPart = await t(
    "balance reflects the part payment",
    200,
    "GET",
    `/api/payments/balance/${booking.booking_id}`,
  );

  check(
    "balance = payable - paid",
    Number(afterPart?.balance) ===
    Number(afterPart?.payable) - Number(afterPart?.paid),
    JSON.stringify(afterPart),
  );

  const invoice = await t(
    "raise the invoice",
    201,
    "POST",
    `/api/invoices/${booking.booking_id}`,
    { gst_percent: 12 },
  );

  check(
    "invoice total matches the preview",
    Number(invoice?.grand_total) === Number(preview?.grand_total),
    `invoice ${invoice?.grand_total} vs preview ${preview?.grand_total}`,
  );

  await t(
    "one invoice per booking",
    409,
    "POST",
    `/api/invoices/${booking.booking_id}`,
    {},
  );

  await t(
    "fetch the invoice",
    200,
    "GET",
    `/api/invoices/${booking.booking_id}`,
  );

  const owing = (
    await call("GET", `/api/payments/balance/${booking.booking_id}`)
  ).body;

  if (!owing || owing.balance === undefined || owing.balance === null) {
    throw new Error("Could not retrieve the outstanding payment balance.");
  }

  await t(
    "overpaying by one rupee is refused",
    400,
    "POST",
    "/api/payments",
    {
      booking_id: booking.booking_id,
      amount: (Number(owing.balance) + 1).toFixed(2),
      payment_method: "Cash",
    },
  );

  await t(
    "settle the exact balance",
    201,
    "POST",
    "/api/payments",
    {
      booking_id: booking.booking_id,
      amount: owing.balance,
      payment_method: "Card",
    },
  );

  const settled = (
    await call("GET", `/api/payments/balance/${booking.booking_id}`)
  ).body;

  check(
    "balance is now zero",
    Number(settled?.balance) === 0,
    `got ${settled?.balance}`,
  );

  await t(
    "nothing more can be charged to a settled bill",
    400,
    "POST",
    "/api/payments",
    {
      booking_id: booking.booking_id,
      amount: 1,
      payment_method: "Cash",
    },
  );

  // ---------------------------------------------------------------- check-out

  console.log("\n--- check-out and housekeeping ---");

  await t(
    "check out",
    200,
    "POST",
    `/api/bookings/${booking.booking_id}/check-out`,
  );

  check(
    "room is now Cleaning",
    (await roomStatus(room.room_id)) === "Cleaning",
  );

  await t(
    "a checked-out booking is final",
    400,
    "POST",
    `/api/bookings/${booking.booking_id}/check-out`,
  );

  const tasks = await t(
    "check-out created a housekeeping task",
    200,
    "GET",
    `/api/housekeeping?room_id=${room.room_id}&status=Pending`,
  );

  check(
    "exactly one pending task for this room",
    Array.isArray(tasks) && tasks.length === 1,
    `got ${tasks?.length}`,
  );

  if (!Array.isArray(tasks) || !tasks[0]?.housekeeping_id) {
    throw new Error(
      "Expected one pending housekeeping task. Cannot continue cleaning tests.",
    );
  }

  const task = tasks[0];

  // A cleaning task needs someone assigned before it can move to
  // InProgress/Completed - see §4 of the manual-testing fix list.

  await t(
    "moving to InProgress with nobody assigned is refused",
    400,
    "PUT",
    `/api/housekeeping/${task.housekeeping_id}`,
    { status: "InProgress" },
  );

  const cleaner = requireRecord(
    await t(
      "create a cleaner",
      201,
      "POST",
      "/api/employees",
      {
        full_name: `Cleaner ${tag}`,
        phone: `95${tag}00`.slice(0, 10),
        department: "Housekeeping",
        role: "Cleaner",
        joining_date: "2026-01-01",
        salary: 15000,
      },
    ),
    "Cleaner employee",
    "employee_id",
  );

  await t(
    "start cleaning",
    200,
    "PUT",
    `/api/housekeeping/${task.housekeeping_id}`,
    {
      status: "InProgress",
      employee_id: cleaner.employee_id,
    },
  );

  check(
    "room still Cleaning while work is in progress",
    (await roomStatus(room.room_id)) === "Cleaning",
  );

  const done = await t(
    "finish cleaning",
    200,
    "PUT",
    `/api/housekeeping/${task.housekeeping_id}`,
    { status: "Completed" },
  );

  check(
    "start_time and end_time were stamped by the database",
    Boolean(done?.start_time) && Boolean(done?.end_time),
  );

  check(
    "room is back on sale",
    (await roomStatus(room.room_id)) === "Available",
    `got '${await roomStatus(room.room_id)}'`,
  );

  await t(
    "a completed task cannot be reopened",
    400,
    "PUT",
    `/api/housekeeping/${task.housekeeping_id}`,
    { status: "InProgress" },
  );

  /**
   * FAILURE 3 (manual testing, reproduced exactly): a booking that started
   * TODAY was checked in and checked out the same day, the clean was
   * completed and the room was back to Available - and yet the room was still
   * NOT offered for today, and could not be booked for tonight, because the
   * checked-out stay still held [today, tomorrow) in both the availability
   * query and the double-booking constraint.
   */

  console.log("\n--- same-day early checkout releases today (FAILURE 3) ---");

  const sameDay = await t(
    "availability for TODAY after a same-day checkout + clean",
    200,
    "GET",
    `/api/rooms/available?check_in=${day(0)}&check_out=${day(1)}`,
  );

  check(
    "the room is offered for today again",
    Array.isArray(sameDay) &&
    sameDay.some((r) => r.room_id === room.room_id),
    JSON.stringify(sameDay?.map((r) => r.room_number)),
  );

  const tonight = requireRecord(
    await t(
      "the room can actually be booked for tonight (exclusion constraint agrees)",
      201,
      "POST",
      "/api/bookings",
      {
        guest_id: guest.guest_id,
        room_id: room.room_id,
        check_in: day(0),
        check_out: day(1),
      },
    ),
    "Tonight booking",
    "booking_id",
  );

  await t(
    "double-booking protection still holds for tonight",
    409,
    "POST",
    "/api/bookings",
    {
      guest_id: guest.guest_id,
      room_id: room.room_id,
      check_in: day(0),
      check_out: day(1),
    },
  );

  const departed = (
    await call("GET", `/api/bookings/${booking.booking_id}`)
  ).body;

  check(
    "the departed stay's history is intact (dates, status, one billed night)",
    String(departed?.check_in).slice(0, 10) === day(0) &&
    String(departed?.check_out).slice(0, 10) === day(1) &&
    departed?.booking_status === "CheckedOut" &&
    Number(departed?.nights) === 1,
    JSON.stringify({
      in: departed?.check_in,
      out: departed?.check_out,
      status: departed?.booking_status,
      nights: departed?.nights,
    }),
  );

  await t(
    "cancel tonight's booking again (keeps the rest of this file's fixtures as they were)",
    200,
    "POST",
    `/api/bookings/${tonight.booking_id}/cancel`,
  );

  // ---------------------------------------------------------------- guest history

  console.log("\n--- guest history ---");

  const history = await t(
    "the stay appears in guest history",
    200,
    "GET",
    `/api/guests/${guest.guest_id}/history`,
  );

  check(
    "history shows the completed stay",
    Array.isArray(history) &&
    history.some((h) => h.booking_id === booking.booking_id),
    `got ${JSON.stringify(history)?.slice(0, 120)}`,
  );

  await t(
    "a guest with bookings cannot be deleted",
    409,
    "DELETE",
    `/api/guests/${guest.guest_id}`,
  );

  console.log(
    `\nLeft behind for inspection: guest #${guest.guest_id}, room ${room.room_number}.`,
  );
}

main()
  .catch((err) => {
    console.error("\nBOOKING TEST ABORTED:", err.message);
    failed += 1;
  })
  .finally(() => {
    console.log(`\n${"=".repeat(46)}`);
    console.log(`PASSED: ${passed}   FAILED: ${failed}`);
    process.exitCode = failed === 0 ? 0 : 1;
  });