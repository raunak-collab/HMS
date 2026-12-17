/**
 * Booking Channel Analytics — integration tests
 *
 * Run:
 *   node test-booking-channel-reports.js
 *
 * Tests real API + PostgreSQL data:
 * - Single bookings and reservation groups count correctly.
 * - Group children count as ONE reservation.
 * - Revenue comes from actual invoice grand_total.
 * - Partial group cancellation does not count as a cancelled reservation.
 * - Fully cancelled group counts exactly once.
 * - Cancellation percentage uses the check-in cohort denominator.
 * - Six source categories are always returned.
 * - Date validation and authorization.
 */

import { BASE, signIn } from "./test-helpers.js";

let passed = 0;
let failed = 0;

const tag = `BCR${Date.now().toString().slice(-8)}`;

const day = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);

  const pad = (n) => String(n).padStart(2, "0");

  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

async function call(method, path, body, token) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body !== undefined
        ? { "Content-Type": "application/json" }
        : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  let data = {};

  try {
    data = await response.json();
  } catch {
    data = {};
  }

  return {
    status: response.status,
    body: data,
  };
}

function check(name, condition, detail = "") {
  if (condition) {
    passed++;
    console.log(`PASS ${name}`);
  } else {
    failed++;
    console.error(
      `FAIL ${name}${detail ? ` — ${detail}` : ""}`,
    );
  }
}

const near = (a, b, epsilon = 0.011) =>
  Math.abs(Number(a) - Number(b)) <= epsilon;

const number = (value) => Number(value ?? 0);

const delta = (current, baseline) =>
  number(current) - number(baseline);

const channelFrom = (report, source) =>
  report?.channels?.find((row) => row.source === source);

const channelDelta = (current, baseline, source, metric) =>
  delta(
    channelFrom(current, source)?.[metric],
    channelFrom(baseline, source)?.[metric],
  );

async function createGuest(adminToken) {
  const result = await call(
    "POST",
    "/api/guests",
    {
      full_name: `Channel Report ${tag}`,
      phone: `8${String(Date.now()).slice(-9)}`,
      email: `channel-report-${tag}@example.com`,
      id_type: "Aadhaar",
      id_number: String(Date.now()).slice(-12),
    },
    adminToken,
  );

  if (result.status !== 201 || !result.body.guest_id) {
    throw new Error(
      `Guest setup failed: ${result.status} ${JSON.stringify(result.body)}`,
    );
  }

  return result.body.guest_id;
}

async function createRoom(adminToken, suffix) {
  const result = await call(
    "POST",
    "/api/rooms",
    {
      room_number: `${tag.slice(-4)}${suffix}`,
      floor: 9,
      room_type: "Standard",
      price_per_night: 1800,
      capacity: 2,
    },
    adminToken,
  );

  if (result.status !== 201 || !result.body.room_id) {
    throw new Error(
      `Room setup failed: ${result.status} ${JSON.stringify(result.body)}`,
    );
  }

  return result.body.room_id;
}

async function createSingleBooking(
  adminToken,
  guestId,
  roomId,
  source,
  checkInOffset = 45,
) {
  const result = await call(
    "POST",
    "/api/bookings",
    {
      guest_id: guestId,
      room_id: roomId,
      check_in: day(checkInOffset),
      check_out: day(checkInOffset + 2),
      adults: 1,
      ...(source ? { source } : {}),
    },
    adminToken,
  );

  if (result.status !== 201 || !result.body.booking_id) {
    throw new Error(
      `Booking setup failed: ${result.status} ${JSON.stringify(result.body)}`,
    );
  }

  return result.body;
}

async function createInvoice(adminToken, bookingId) {
  const result = await call(
    "POST",
    `/api/invoices/${bookingId}`,
    { gst_percent: 12 },
    adminToken,
  );

  if (result.status !== 201 || result.body.grand_total == null) {
    throw new Error(
      `Invoice setup failed for booking ${bookingId}: ` +
      `${result.status} ${JSON.stringify(result.body)}`,
    );
  }

  return result.body;
}

async function main() {
  console.log("\n========================================");
  console.log(" HMS BOOKING CHANNEL REPORT TESTS");
  console.log("========================================\n");

  const admin = await signIn();

  const reportWindow = `from=${day(0)}&to=${day(5)}`;

  const getReport = async (token = admin, window = reportWindow) =>
    call("GET", `/api/reports/booking-channels?${window}`, undefined, token);

  // Capture existing database metrics BEFORE creating test fixtures.
  const baselineResponse = await getReport();

  if (baselineResponse.status !== 200) {
    throw new Error(
      `Baseline report failed: ${JSON.stringify(baselineResponse.body)}`,
    );
  }

  const baseline = baselineResponse.body;

  const guestId = await createGuest(admin);

  const roomA = await createRoom(admin, "A");
  const roomB = await createRoom(admin, "B");
  const roomC = await createRoom(admin, "C");
  const roomD = await createRoom(admin, "D");
  const roomE = await createRoom(admin, "E");

  // ---------------------------------------------------------
  // 1. Create bookings from different channels
  // ---------------------------------------------------------

  console.log("\n--- Reservation creation ---");

  const phoneBooking = await createSingleBooking(
    admin,
    guestId,
    roomC,
    "Phone",
  );

  const walkInBooking = await createSingleBooking(
    admin,
    guestId,
    roomD,
    undefined,
  );

  check(
    "Phone single booking has Phone source",
    phoneBooking.source === "Phone",
    JSON.stringify(phoneBooking),
  );

  check(
    "omitted single-booking source defaults to WalkIn",
    walkInBooking.source === "WalkIn",
    JSON.stringify(walkInBooking),
  );

  // Group reservation: two child bookings, one reservation entity.
  const groupResult = await call(
    "POST",
    "/api/bookings/group",
    {
      guest_id: guestId,
      check_in: day(3),
      check_out: day(5),
      source: "BookingCom",
      rooms: [
        { room_id: roomA, adults: 1, children: 0 },
        { room_id: roomB, adults: 1, children: 0 },
      ],
    },
    admin,
  );

  check(
    "BookingCom group reservation is created",
    groupResult.status === 201 &&
    groupResult.body.source === "BookingCom",
    JSON.stringify(groupResult.body),
  );

  const groupBookings = Array.isArray(groupResult.body.bookings)
    ? groupResult.body.bookings
    : [];

  check(
    "group has exactly two linked child bookings",
    groupBookings.length === 2 &&
    groupBookings.every(
      (b) =>
        Number(b.reservation_group_id) ===
        Number(groupResult.body.reservation_group_id),
    ),
    JSON.stringify(groupBookings),
  );

  if (groupBookings.length !== 2) {
    throw new Error("Group setup failed; cannot continue analytics tests.");
  }

  // An Expedia booking used to verify cancellation cohort behaviour.
  const expediaBooking = await createSingleBooking(
    admin,
    guestId,
    roomE,
    "Expedia",
    4,
  );

  // ---------------------------------------------------------
  // 2. Invoice-based revenue
  // ---------------------------------------------------------

  console.log("\n--- Invoice revenue ---");

  const invoiceA = await createInvoice(
    admin,
    groupBookings[0].booking_id,
  );

  const invoiceB = await createInvoice(
    admin,
    groupBookings[1].booking_id,
  );

  const expectedGroupRevenue =
    Number(invoiceA.grand_total) + Number(invoiceB.grand_total);

  const initialReport = await getReport();

  if (initialReport.status !== 200) {
    throw new Error(
      `Booking channel report failed: ${JSON.stringify(initialReport.body)}`,
    );
  }

  check(
    "booking-channel endpoint returns 200",
    initialReport.status === 200,
    JSON.stringify(initialReport.body),
  );

  const report = initialReport.body;
  const channels = Array.isArray(report.channels) ? report.channels : [];

  const channel = (source) => channelFrom(report, source);

  check(
    "all six channel categories are returned",
    ["WalkIn", "Phone", "Website", "BookingCom", "Expedia", "Other"]
      .every((source) => Boolean(channel(source))),
    JSON.stringify(channels.map((row) => row.source)),
  );

  // Reservation deltas
  check(
    "BookingCom group counts as exactly one reservation",
    channelDelta(report, baseline, "BookingCom", "reservation_count") === 1,
    JSON.stringify(channel("BookingCom")),
  );

  check(
    "Phone single booking counts as one reservation",
    channelDelta(report, baseline, "Phone", "reservation_count") === 1,
    JSON.stringify(channel("Phone")),
  );

  check(
    "WalkIn single booking counts as one reservation",
    channelDelta(report, baseline, "WalkIn", "reservation_count") === 1,
    JSON.stringify(channel("WalkIn")),
  );

  check(
    "Expedia single booking counts as one reservation",
    channelDelta(report, baseline, "Expedia", "reservation_count") === 1,
    JSON.stringify(channel("Expedia")),
  );

  check(
    "overall reservation count increases by four",
    delta(report.total_reservations, baseline.total_reservations) === 4,
    `expected delta 4, got ${delta(report.total_reservations, baseline.total_reservations)}`,
  );

  // Invoice revenue delta
  check(
    "group invoice revenue equals sum of child invoice grand_totals",
    near(
      delta(
        channel("BookingCom")?.billed_revenue,
        channelFrom(baseline, "BookingCom")?.billed_revenue,
      ),
      expectedGroupRevenue,
    ),
    `expected revenue delta ${expectedGroupRevenue}, got ${delta(
      channel("BookingCom")?.billed_revenue,
      channelFrom(baseline, "BookingCom")?.billed_revenue,
    )
    }`,
  );

  check(
    "group invoice count increases by two",
    channelDelta(report, baseline, "BookingCom", "invoice_count") === 2,
    JSON.stringify(channel("BookingCom")),
  );

  check(
    "group invoiced reservation count increases by one",
    channelDelta(report, baseline, "BookingCom", "invoiced_reservations") === 1,
    JSON.stringify(channel("BookingCom")),
  );

  // AOV = total billed revenue / invoiced reservation entities.
  // Existing invoiced reservations must be included in the denominator.
  const baselineGroup = channelFrom(baseline, "BookingCom");

  const expectedGroupAverage =
    (
      number(baselineGroup?.billed_revenue) + expectedGroupRevenue
    ) /
    (
      number(baselineGroup?.invoiced_reservations) + 1
    );

  check(
    "group average booking value uses invoiced reservation entities",
    near(
      channel("BookingCom")?.average_booking_value,
      expectedGroupAverage,
    ),
    `expected ${expectedGroupAverage}, got ${channel("BookingCom")?.average_booking_value}`,
  );

  check(
    "overall billed revenue increases by group invoice total",
    near(
      delta(report.total_billed_revenue, baseline.total_billed_revenue),
      expectedGroupRevenue,
    ),
    JSON.stringify(report.total_billed_revenue),
  );

  check(
    "money values are returned as strings",
    typeof report.total_billed_revenue === "string" &&
    typeof channel("BookingCom")?.billed_revenue === "string",
  );


  // ---------------------------------------------------------
  // 3. Cancellation cohort behaviour
  // ---------------------------------------------------------

  console.log("\n--- Cancellation analytics ---");

  // Cancel Expedia booking first.
  const cancelExpedia = await call(
    "POST",
    `/api/bookings/${expediaBooking.booking_id}/cancel`,
    undefined,
    admin,
  );

  check(
    "Expedia booking cancellation succeeds",
    cancelExpedia.status === 200,
    JSON.stringify(cancelExpedia.body),
  );

  // Cancel only the first child of the group.
  const partialCancel = await call(
    "POST",
    `/api/bookings/${groupBookings[0].booking_id}/cancel`,
    undefined,
    admin,
  );

  check(
    "first group child cancellation succeeds",
    partialCancel.status === 200,
    JSON.stringify(partialCancel.body),
  );

  let cancellationReport = await getReport();

  check(
    "partial cancellation increases total cancellations by one",
    delta(
      cancellationReport.body.total_cancellations,
      baseline.total_cancellations,
    ) === 1,
    JSON.stringify(cancellationReport.body),
  );

  check(
    "partially cancelled group is NOT counted as cancelled",
    channelDelta(
      cancellationReport.body,
      baseline,
      "BookingCom",
      "cancelled_reservations",
    ) === 0,
    JSON.stringify(channelFrom(cancellationReport.body, "BookingCom")),
  );

  check(
    "Expedia cancellation count increases by exactly one",
    channelDelta(
      cancellationReport.body,
      baseline,
      "Expedia",
      "cancelled_reservations",
    ) === 1,
    JSON.stringify(channelFrom(cancellationReport.body, "Expedia")),
  );

  // Cancel the second child. Now the group is fully cancelled.
  const finalChildCancel = await call(
    "POST",
    `/api/bookings/${groupBookings[1].booking_id}/cancel`,
    undefined,
    admin,
  );

  check(
    "second group child cancellation succeeds",
    finalChildCancel.status === 200,
    JSON.stringify(finalChildCancel.body),
  );

  cancellationReport = await getReport();

  check(
    "fully cancelled group increases total cancellations by one more",
    delta(
      cancellationReport.body.total_cancellations,
      baseline.total_cancellations,
    ) === 2,
    JSON.stringify(cancellationReport.body),
  );

  check(
    "group cancellation count increases by exactly one",
    channelDelta(
      cancellationReport.body,
      baseline,
      "BookingCom",
      "cancelled_reservations",
    ) === 1,
    JSON.stringify(channelFrom(cancellationReport.body, "BookingCom")),
  );

  check(
    "Expedia cancellation count increases by exactly one",
    channelDelta(
      cancellationReport.body,
      baseline,
      "Expedia",
      "cancelled_reservations",
    ) === 1,
    JSON.stringify(channelFrom(cancellationReport.body, "Expedia")),
  );

  check(
    "cancellation cohort denominator increases by two",
    delta(
      cancellationReport.body.total_cancellation_cohort_reservations,
      baseline.total_cancellation_cohort_reservations,
    ) === 2,
    JSON.stringify(cancellationReport.body),
  );

  check(
    "overall cancellation percentage is calculated from check-in cohort",
    near(
      cancellationReport.body.cancellation_percentage,
      (
        100 *
        number(cancellationReport.body.total_cancellations) /
        number(
          cancellationReport.body.total_cancellation_cohort_reservations,
        )
      ),
    ),
    JSON.stringify(cancellationReport.body),
  );


  // ---------------------------------------------------------
  // 4. Date filters and response shape
  // ---------------------------------------------------------

  console.log("\n--- Date filters and response shape ---");

  const empty = await getReport(
    admin,
    "from=2055-01-01&to=2055-02-01",
  );

  check(
    "empty window returns 200",
    empty.status === 200,
    JSON.stringify(empty.body),
  );

  check(
    "empty window has zero reservations and cancellations",
    empty.body.total_reservations === 0 &&
    empty.body.total_cancellations === 0,
    JSON.stringify(empty.body),
  );

  check(
    "empty window has zero billed revenue",
    Number(empty.body.total_billed_revenue) === 0,
    JSON.stringify(empty.body.total_billed_revenue),
  );

  check(
    "empty window still returns all six channels",
    Array.isArray(empty.body.channels) &&
    ["WalkIn", "Phone", "Website", "BookingCom", "Expedia", "Other"]
      .every((source) =>
        empty.body.channels.some((row) => row.source === source),
      ),
  );

  check(
    "empty window average booking value is zero",
    Number(empty.body.average_booking_value) === 0,
  );

  check(
    "date basis is documented in response",
    Boolean(
      empty.body.date_basis?.reservations &&
      empty.body.date_basis?.revenue &&
      empty.body.date_basis?.cancellations,
    ),
    JSON.stringify(empty.body.date_basis),
  );

  // ---------------------------------------------------------
  // 5. Input validation
  // ---------------------------------------------------------

  console.log("\n--- Input validation ---");

  const missingFrom = await getReport(
    admin,
    `to=${day(5)}`,
  );

  check(
    "missing from date is rejected",
    missingFrom.status === 400,
    JSON.stringify(missingFrom.body),
  );

  const missingTo = await getReport(
    admin,
    `from=${day(0)}`,
  );

  check(
    "missing to date is rejected",
    missingTo.status === 400,
    JSON.stringify(missingTo.body),
  );

  const invalidDate = await getReport(
    admin,
    "from=not-a-date&to=2050-01-05",
  );

  check(
    "invalid date is rejected",
    invalidDate.status === 400,
    JSON.stringify(invalidDate.body),
  );

  const sameDate = await getReport(
    admin,
    `from=${day(0)}&to=${day(0)}`,
  );

  check(
    "same from/to date is rejected",
    sameDate.status === 400,
    JSON.stringify(sameDate.body),
  );

  const reversed = await getReport(
    admin,
    `from=${day(5)}&to=${day(0)}`,
  );

  check(
    "reversed date range is rejected",
    reversed.status === 400,
    JSON.stringify(reversed.body),
  );

  const oversized = await getReport(
    admin,
    "from=2020-01-01&to=2021-06-01",
  );

  check(
    "window over 366 days is rejected",
    oversized.status === 400,
    JSON.stringify(oversized.body),
  );

  // ---------------------------------------------------------
  // 6. Authorization
  // ---------------------------------------------------------

  console.log("\n--- Authorization ---");

  const noToken = await call(
    "GET",
    `/api/reports/booking-channels?${reportWindow}`,
  );

  check(
    "unauthenticated request is rejected",
    noToken.status === 401,
    JSON.stringify(noToken.body),
  );

  async function createRoleToken(role) {
    const email = `bcr-${role}-${tag}@hotel.test`;

    const registration = await call(
      "POST",
      "/api/auth/register",
      {
        full_name: `BCR ${role}`,
        email,
        password: "bcr-pass-123",
        role,
      },
      admin,
    );

    if (![200, 201].includes(registration.status)) {
      throw new Error(
        `Could not register ${role}: ${registration.status} ` +
        JSON.stringify(registration.body),
      );
    }

    const login = await call(
      "POST",
      "/api/auth/login",
      {
        email,
        password: "bcr-pass-123",
      },
    );

    if (login.status !== 200 || !login.body.token) {
      throw new Error(
        `Could not login ${role}: ${JSON.stringify(login.body)}`,
      );
    }

    return login.body.token;
  }

  const housekeeping = await createRoleToken("Housekeeping");
  const receptionist = await createRoleToken("Receptionist");
  const accountant = await createRoleToken("Accountant");

  const hkReport = await getReport(housekeeping);
  const receptionReport = await getReport(receptionist);
  const accountantReport = await getReport(accountant);

  check(
    "Housekeeping is denied report access",
    hkReport.status === 403,
    JSON.stringify(hkReport.body),
  );

  check(
    "Receptionist is denied report access",
    receptionReport.status === 403,
    JSON.stringify(receptionReport.body),
  );

  check(
    "Accountant is allowed report access",
    accountantReport.status === 200,
    JSON.stringify(accountantReport.body),
  );

  console.log("\n========================================");
  console.log(
    `RESULT: ${passed} passed, ${failed} failed, ${passed + failed} total`,
  );
  console.log("========================================\n");

  if (failed > 0) {
    process.exitCode = 1;
  }
}


main().catch((error) => {
  console.error("\nBOOKING CHANNEL REPORT TEST ABORTED:", error);
  process.exitCode = 1;
});
