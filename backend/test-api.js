/**
 * End-to-end smoke test for the Pass 1 endpoints.
 *
 * Start the server first (npm run dev), then in a SECOND terminal:
 *   node test-api.js
 *
 * It calls the real API over HTTP, so it proves the whole stack - route,
 * controller, validator, service, SQL, constraints - not just one layer.
 *
 * It creates records. Run it against your dev database, never production.
 */

import { BASE, signIn, authHeaders } from "./test-helpers.js";

let passed = 0;
let failed = 0;

/**
 * Unique per run. Duplicate detection refuses records already on file,
 * so generated values prevent repeat runs from failing due to old test data.
 */
const unique = Date.now().toString().slice(-8);

const guestPhone = `98${unique}`;
const guestEmail = `test-${unique}@example.com`;
const employeePhone = `90${unique}`;

function skip(name, reason = "required record was not created") {
  console.log(`SKIP  ${name}\n      ${reason}`);
}

async function t(name, expectedStatus, method, path, body) {
  let status;
  let payload;

  try {
    const res = await fetch(BASE + path, {
      method,
      headers: authHeaders(Boolean(body)),
      body: body ? JSON.stringify(body) : undefined,
    });

    status = res.status;
    payload =
      status === 204
        ? null
        : await res.json().catch(() => null);
  } catch (err) {
    failed += 1;
    console.log(`FAIL  ${name}\n      server unreachable: ${err.message}`);
    return null;
  }

  if (status === expectedStatus) {
    passed += 1;
    console.log(`PASS  ${String(status).padEnd(3)} ${name}`);
  } else {
    failed += 1;
    console.log(
      `FAIL  expected ${expectedStatus}, got ${status}  ${name}\n` +
        `      ${JSON.stringify(payload)?.slice(0, 160)}`
    );
  }

  return payload;
}

async function main() {
  console.log(`Testing ${BASE}\n`);

  await signIn();

  console.log("--- health & routing ---");

  await t("health check", 200, "GET", "/health");
  await t(
    "unknown route answers with JSON 404",
    404,
    "GET",
    "/api/does-not-exist"
  );

  console.log("\n--- guests ---");

  await t("list guests", 200, "GET", "/api/guests");

  const guest = await t("create guest", 201, "POST", "/api/guests", {
    full_name: `Test Guest ${unique}`,
    phone: guestPhone,
    email: guestEmail,
    id_type: "Aadhaar",
    id_number: `${unique}0000`.slice(0, 12),
  });

  await t("reject guest with no phone", 400, "POST", "/api/guests", {
    full_name: "No Phone",
  });

  await t("reject malformed email", 400, "POST", "/api/guests", {
    full_name: "X",
    phone: `97${unique}`,
    email: "not-an-email",
  });

  await t("reject non-numeric phone", 400, "POST", "/api/guests", {
    full_name: "X",
    phone: "abc",
  });

  if (guest?.guest_id) {
    await t(
      "get guest by id",
      200,
      "GET",
      `/api/guests/${guest.guest_id}`
    );

    await t(
      "404 for missing guest",
      404,
      "GET",
      "/api/guests/999999999"
    );

    await t(
      "400 for non-numeric id",
      400,
      "GET",
      "/api/guests/abc"
    );

    await t(
      "partial update",
      200,
      "PUT",
      `/api/guests/${guest.guest_id}`,
      { address: "Chittorgarh" }
    );

    await t(
      "reject empty update",
      400,
      "PUT",
      `/api/guests/${guest.guest_id}`,
      {}
    );

    await t(
      "guest stay history",
      200,
      "GET",
      `/api/guests/${guest.guest_id}/history`
    );

    await t(
      "delete guest with no bookings",
      204,
      "DELETE",
      `/api/guests/${guest.guest_id}`
    );
  } else {
    skip("guest detail, update, history and delete tests");
  }

  console.log("\n--- rooms ---");

  await t("list rooms", 200, "GET", "/api/rooms");
  await t("room status counts", 200, "GET", "/api/rooms/stats");

  await t(
    "availability for a date range",
    200,
    "GET",
    "/api/rooms/available?check_in=2026-12-01&check_out=2026-12-04"
  );

  await t(
    "reject impossible date (Feb 30)",
    400,
    "GET",
    "/api/rooms/available?check_in=2026-02-30&check_out=2026-12-04"
  );

  await t(
    "reject availability with no dates",
    400,
    "GET",
    "/api/rooms/available"
  );

  const room = await t("create room", 201, "POST", "/api/rooms", {
    room_number: `T${unique}`.slice(0, 10),
    floor: 9,
    room_type: "Deluxe",
    price_per_night: 3500,
    capacity: 3,
  });

  await t("reject duplicate room number", 409, "POST", "/api/rooms", {
    room_number: `T${unique}`.slice(0, 10),
    floor: 9,
    room_type: "Deluxe",
    price_per_night: 3500,
    capacity: 3,
  });

  await t("reject invalid status", 400, "POST", "/api/rooms", {
    room_number: `Z${unique}`.slice(0, 10),
    floor: 9,
    room_type: "Deluxe",
    price_per_night: 1,
    capacity: 1,
    status: "Sleeping",
  });

  await t("reject capacity 0", 400, "POST", "/api/rooms", {
    room_number: `Y${unique}`.slice(0, 10),
    floor: 9,
    room_type: "Deluxe",
    price_per_night: 1,
    capacity: 0,
  });

  if (room?.room_id) {
    await t(
      "change room status",
      200,
      "PATCH",
      `/api/rooms/${room.room_id}/status`,
      { status: "Cleaning" }
    );

    await t(
      "reject unknown room status",
      400,
      "PATCH",
      `/api/rooms/${room.room_id}/status`,
      { status: "Dirty" }
    );
  } else {
    skip("room status tests");
  }

  console.log("\n--- employees ---");

  await t("list employees", 200, "GET", "/api/employees");

  const employee = await t(
    "create employee",
    201,
    "POST",
    "/api/employees",
    {
      full_name: `Test Staff ${unique}`,
      phone: employeePhone,
      department: "Reception",
      role: "Front Desk",
      joining_date: "2026-01-15",
      salary: 22000,
    }
  );

  await t("reject DD-MM-YYYY date", 400, "POST", "/api/employees", {
    full_name: "X",
    phone: `91${unique}`,
    department: "Reception",
    role: "R",
    joining_date: "15-01-2026",
  });

  if (employee?.employee_id) {
    await t(
      "delete employee",
      204,
      "DELETE",
      `/api/employees/${employee.employee_id}`
    );
  } else {
    skip("delete employee test");
  }

  console.log("\n--- inventory ---");

  await t("list inventory", 200, "GET", "/api/inventory");
  await t("low stock report", 200, "GET", "/api/inventory/low-stock");

  const item = await t(
    "create item below its minimum",
    201,
    "POST",
    "/api/inventory",
    {
      item_name: `Towel ${unique}`,
      unit: "pieces",
      quantity: 5,
      minimum_stock: 20,
    }
  );

  if (item) {
    if (item.needs_reorder !== true) {
      failed += 1;
      console.log(
        "FAIL  needs_reorder should be true when quantity <= minimum_stock"
      );
    } else {
      passed += 1;
      console.log("PASS  needs_reorder computed correctly");
    }
  }

  await t("reject duplicate item name", 409, "POST", "/api/inventory", {
    item_name: `Towel ${unique}`,
    unit: "pieces",
  });

  if (item?.item_id) {
    await t(
      "adjust stock up",
      200,
      "PATCH",
      `/api/inventory/${item.item_id}/adjust`,
      {
        change: 25,
        reason: "delivery",
      }
    );

    await t(
      "refuse to drive stock negative",
      400,
      "PATCH",
      `/api/inventory/${item.item_id}/adjust`,
      {
        change: -1000,
        reason: "invalid test adjustment",
      }
    );

    await t(
      "reject a zero adjustment",
      400,
      "PATCH",
      `/api/inventory/${item.item_id}/adjust`,
      { change: 0, reason: "zero test adjustment" }
    );

    // An item that has moved has a ledger, and deleting it would cascade that
    // history away. Discontinuing is the correct disposal.
    await t(
      "an item with stock history cannot be deleted",
      400,
      "DELETE",
      `/api/inventory/${item.item_id}`
    );

    await t(
      "discontinue it instead",
      200,
      "PUT",
      `/api/inventory/${item.item_id}`,
      { status: "Discontinued" }
    );
  } else {
    skip("inventory adjustment and deletion tests");
  }

  console.log("\n--- maintenance ---");

  if (room?.room_id) {
    const ticket = await t(
      "report a fault",
      201,
      "POST",
      "/api/maintenance",
      {
        room_id: room.room_id,
        problem: "AC not cooling",
      }
    );

    await t(
      "reject a fault for a room that doesn't exist",
      400,
      "POST",
      "/api/maintenance",
      {
        room_id: 999999999,
        problem: "ghost room",
      }
    );

    await t("list tickets", 200, "GET", "/api/maintenance");

    if (ticket?.maintenance_id) {
      await t(
        "resolve the ticket",
        200,
        "PUT",
        `/api/maintenance/${ticket.maintenance_id}`,
        {
          status: "Resolved",
          remarks: "Gas refilled",
        }
      );

      // Opening a ticket flags the room; resolving it hands the room to
      // housekeeping. Both writes happen inside one transaction.
      const after = await t(
        "room status after resolving maintenance",
        200,
        "GET",
        `/api/rooms/${room.room_id}`
      );

      if (after?.status === "Cleaning") {
        passed += 1;
        console.log(
          "PASS  room returned to 'Cleaning' after the fault was resolved"
        );
      } else if (after) {
        failed += 1;
        console.log(
          `FAIL  room should be 'Cleaning' after resolve, got '${after.status}'`
        );
      }
    } else {
      skip("maintenance resolution and room status tests");
    }
  } else {
    skip("maintenance tests because room creation failed");
  }

  console.log(`\n${"=".repeat(46)}`);
  console.log(`PASSED: ${passed}   FAILED: ${failed}`);
}

main()
  .catch((err) => {
    failed += 1;
    console.error("\nTest suite could not complete:", err.message);
  })
  .finally(() => {
    console.log(`\nFinal result: ${passed} passed, ${failed} failed`);
    if (failed > 0) {
      process.exitCode = 1;
    }
  });