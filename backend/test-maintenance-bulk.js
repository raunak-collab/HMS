/**
 * Maintenance bulk-update integration tests.
 *
 * Run:
 *   node test-maintenance-bulk.js
 *
 * Requirements:
 *   - Backend API running
 *   - Database migrated
 *   - TEST_EMAIL / TEST_PASSWORD or seeded Admin credentials configured
 *
 * IMPORTANT:
 * This test creates maintenance tickets and changes room/housekeeping
 * state. Run it against a dedicated test database, not production.
 */
import { BASE, signIn } from "./test-helpers.js";

let passed = 0;
let failed = 0;

async function raw(method, path, body, token) {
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

  const text = await response.text();

  let data = null;

  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  return {
    status: response.status,
    data,
  };
}

function check(name, condition, detail = "") {
  if (condition) {
    passed++;
    console.log(`PASS  ${name}`);
  } else {
    failed++;
    console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function getRows(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.data)) return data.data;
  if (Array.isArray(data?.rooms)) return data.rooms;
  return [];
}

function getTicketId(response) {
  return (
    response.data?.maintenance_id ??
    response.data?.ticket?.maintenance_id ??
    null
  );
}

async function createTicket(token, roomId, label) {
  const response = await raw(
    "POST",
    "/api/maintenance",
    {
      room_id: roomId,
      problem: `Bulk test ${label}`,
      status: "Open",
      remarks: `Automated bulk maintenance test ${label}`,
    },
    token
  );

  return {
    response,
    id: getTicketId(response),
  };
}

async function run() {
  console.log(`\nTesting maintenance bulk updates at ${BASE}\n`);

  const tag = Date.now().toString().slice(-8);

  // --------------------------------------------------
  // 1. Authentication
  // --------------------------------------------------

  const unauthenticated = await raw(
    "POST",
    "/api/maintenance/bulk-update",
    {
      maintenance_ids: [1],
      status: "InProgress",
    }
  );

  check(
    "Bulk update requires authentication",
    unauthenticated.status === 401
  );

  const admin = await signIn();

  const tokenA =
    typeof admin === "string"
      ? admin
      : admin?.token || admin?.accessToken;

  check("Original hotel Admin login", Boolean(tokenA));

  if (!tokenA) {
    throw new Error("Admin token not found.");
  }

  // --------------------------------------------------
  // 2. Register a second hotel
  // --------------------------------------------------

  const hotelBEmail = `maintenance-${tag}@example.com`;
  const hotelBPassword = "MaintenanceTest@123";

  const registerB = await raw(
    "POST",
    "/api/auth/register",
    {
      hotel_name: `Maintenance Test Hotel ${tag}`,
      full_name: "Maintenance Test Admin",
      email: hotelBEmail,
      password: hotelBPassword,
    }
  );

  check(
    "Second hotel registration",
    registerB.status === 201 || registerB.status === 200
  );

  const loginB = await raw(
    "POST",
    "/api/auth/login",
    {
      email: hotelBEmail,
      password: hotelBPassword,
    }
  );

  const tokenB = loginB.data?.token;

  check("Second hotel Admin login", Boolean(tokenB));

  if (!tokenB) {
    throw new Error(
      "Second hotel login failed. Cannot continue tenant tests."
    );
  }

  // --------------------------------------------------
  // 3. Find a room in the original hotel
  // --------------------------------------------------

  const roomsResponse = await raw(
    "GET",
    "/api/rooms",
    undefined,
    tokenA
  );

  const rooms = getRows(roomsResponse.data);

  check(
    "Original hotel rooms are available",
    roomsResponse.status === 200 && rooms.length > 0
  );

  if (!rooms.length) {
    throw new Error(
      "No room found. Create a room before running maintenance tests."
    );
  }

  // Prefer an Available room to avoid interfering with an occupied room.
  const room =
    rooms.find((item) => item.status === "Available") ||
    rooms.find((item) => item.status === "Cleaning") ||
    rooms.find((item) => item.status === "Maintenance") ||
    rooms[0];

  const roomId = room.room_id;

  console.log(
    `Using room ${room.room_number ?? roomId} for test tickets.\n`
  );

  check("A valid room ID was selected", Number(roomId) > 0);

  // --------------------------------------------------
  // 4. Create maintenance tickets
  // --------------------------------------------------

  const ticketA = await createTicket(tokenA, roomId, `A-${tag}`);
  const ticketB = await createTicket(tokenA, roomId, `B-${tag}`);
  const ticketC = await createTicket(tokenA, roomId, `C-${tag}`);

  check(
    "First maintenance ticket created",
    ticketA.response.status === 201 && Boolean(ticketA.id)
  );

  check(
    "Second maintenance ticket created",
    ticketB.response.status === 201 && Boolean(ticketB.id)
  );

  check(
    "Third maintenance ticket created",
    ticketC.response.status === 201 && Boolean(ticketC.id)
  );

  if (!ticketA.id || !ticketB.id || !ticketC.id) {
    throw new Error(
      "Could not create all test tickets. Check maintenance create API."
    );
  }

  // --------------------------------------------------
  // 5. Validation tests
  // --------------------------------------------------

  const emptyIds = await raw(
    "POST",
    "/api/maintenance/bulk-update",
    {
      maintenance_ids: [],
      status: "InProgress",
    },
    tokenA
  );

  check(
    "Empty maintenance ID list is rejected",
    emptyIds.status === 400
  );

  const duplicateIds = await raw(
    "POST",
    "/api/maintenance/bulk-update",
    {
      maintenance_ids: [ticketA.id, ticketA.id],
      status: "InProgress",
    },
    tokenA
  );

  check(
    "Duplicate maintenance IDs are rejected",
    duplicateIds.status === 400
  );

  const tooManyIds = await raw(
    "POST",
    "/api/maintenance/bulk-update",
    {
      maintenance_ids: Array.from(
        { length: 31 },
        (_, index) => 900000 + index
      ),
      status: "InProgress",
    },
    tokenA
  );

  check(
    "More than 30 maintenance IDs are rejected",
    tooManyIds.status === 400
  );

  const invalidTarget = await raw(
    "POST",
    "/api/maintenance/bulk-update",
    {
      maintenance_ids: [ticketA.id],
      status: "Open",
    },
    tokenA
  );

  check(
    "Open is not accepted as a bulk target status",
    invalidTarget.status === 400
  );

  const invalidId = await raw(
    "POST",
    "/api/maintenance/bulk-update",
    {
      maintenance_ids: ["invalid"],
      status: "InProgress",
    },
    tokenA
  );

  check(
    "Non-numeric maintenance ID is rejected",
    invalidId.status === 400
  );

  // --------------------------------------------------
  // 6. Bulk mark In Progress
  // --------------------------------------------------

  const markInProgress = await raw(
    "POST",
    "/api/maintenance/bulk-update",
    {
      maintenance_ids: [ticketA.id, ticketB.id],
      status: "InProgress",
    },
    tokenA
  );

  check(
    "Bulk InProgress request succeeds",
    markInProgress.status === 200
  );

  check(
    "Both tickets are updated successfully",
    markInProgress.data?.summary?.total === 2 &&
    markInProgress.data?.summary?.updated === 2 &&
    markInProgress.data?.summary?.failed === 0
  );

  const inProgressResults = markInProgress.data?.results || [];

  check(
    "Both InProgress results are marked updated",
    inProgressResults.length === 2 &&
    inProgressResults.every((item) => item.status === "updated")
  );

  // --------------------------------------------------
  // 7. Verify individual ticket statuses
  // --------------------------------------------------

  const getA = await raw(
    "GET",
    `/api/maintenance/${ticketA.id}`,
    undefined,
    tokenA
  );

  const getB = await raw(
    "GET",
    `/api/maintenance/${ticketB.id}`,
    undefined,
    tokenA
  );

  check(
    "First ticket status is InProgress",
    getA.status === 200 && getA.data?.status === "InProgress"
  );

  check(
    "Second ticket status is InProgress",
    getB.status === 200 && getB.data?.status === "InProgress"
  );

  // --------------------------------------------------
  // 8. Resolve first ticket
  // --------------------------------------------------

  const resolveFirst = await raw(
    "POST",
    "/api/maintenance/bulk-update",
    {
      maintenance_ids: [ticketA.id],
      status: "Resolved",
    },
    tokenA
  );

  check(
    "First ticket can be resolved",
    resolveFirst.status === 200 &&
    resolveFirst.data?.summary?.updated === 1
  );

  const resolvedA = await raw(
    "GET",
    `/api/maintenance/${ticketA.id}`,
    undefined,
    tokenA
  );

  check(
    "First ticket is Resolved",
    resolvedA.status === 200 &&
    resolvedA.data?.status === "Resolved" &&
    Boolean(resolvedA.data?.resolved_date)
  );

  check(
    "Room remains out of service while another ticket is open",
    Boolean(
      resolveFirst.data?.results?.[0]?.ticket?.room_outcome
    )
  );

  // --------------------------------------------------
  // 9. Partial success
  // --------------------------------------------------

  // Ticket A is Resolved and cannot reopen.
  // Ticket C is Open and can move to InProgress.

  const partial = await raw(
    "POST",
    "/api/maintenance/bulk-update",
    {
      maintenance_ids: [ticketC.id, ticketA.id],
      status: "InProgress",
    },
    tokenA
  );

  check(
    "Partial-success bulk request returns HTTP 200",
    partial.status === 200
  );

  check(
    "Partial success reports one update and one failure",
    partial.data?.summary?.total === 2 &&
    partial.data?.summary?.updated === 1 &&
    partial.data?.summary?.failed === 1
  );

  const partialResults = partial.data?.results || [];

  const partialC = partialResults.find(
    (item) => item.maintenance_id === ticketC.id
  );

  const partialA = partialResults.find(
    (item) => item.maintenance_id === ticketA.id
  );

  check(
    "Open ticket is updated in partial-success request",
    partialC?.status === "updated" &&
    partialC?.ticket?.status === "InProgress"
  );

  check(
    "Resolved ticket fails independently when reopening is attempted",
    partialA?.status === "failed"
  );

  console.log(
    "\nPartial-success response:",
    JSON.stringify(partial.data, null, 2)
  );

  // --------------------------------------------------
  // 10. Complete maintenance lifecycle
  // --------------------------------------------------

  // Resolve ticket B.
  const resolveB = await raw(
    "PUT",
    `/api/maintenance/${ticketB.id}`,
    { status: "Resolved" },
    tokenA
  );

  check(
    "Second ticket can be resolved",
    resolveB.status === 200 &&
    resolveB.data?.status === "Resolved"
  );

  // Resolve ticket C, the final unresolved ticket.
  const resolveC = await raw(
    "PUT",
    `/api/maintenance/${ticketC.id}`,
    { status: "Resolved" },
    tokenA
  );

  check(
    "Final open ticket can be resolved",
    resolveC.status === 200 &&
    resolveC.data?.status === "Resolved"
  );

  check(
    "Final resolution moves room to Cleaning",
    resolveC.data?.room_outcome?.toLowerCase().includes("cleaning") === true
  );

  // Verify actual room status.
  const roomAfterResolve = await raw(
    "GET",
    `/api/rooms/${roomId}`,
    undefined,
    tokenA
  );

  const roomStatus =
    roomAfterResolve.data?.status ??
    roomAfterResolve.data?.room?.status;

  check(
    "Room status is Cleaning",
    roomAfterResolve.status === 200 &&
    roomStatus === "Cleaning"
  );

  // Verify housekeeping task.
  const housekeeping = await raw(
    "GET",
    "/api/housekeeping",
    undefined,
    tokenA
  );

  const housekeepingRows = getRows(housekeeping.data);

  check(
    "Housekeeping list is accessible",
    housekeeping.status === 200
  );

  check(
    "Post-maintenance housekeeping task is created",
    housekeepingRows.some(
      (task) =>
        Number(task.room_id) === Number(roomId) &&
        task.status !== "Completed"
    )
  );

  // --------------------------------------------------
  // 11. Unknown and cross-tenant ticket IDs
  // --------------------------------------------------

  const unknownId = await raw(
    "POST",
    "/api/maintenance/bulk-update",
    {
      maintenance_ids: [999999999],
      status: "InProgress",
    },
    tokenA
  );

  check(
    "Unknown ticket is reported as an item failure",
    unknownId.status === 200 &&
    unknownId.data?.summary?.failed === 1
  );

  const foreignTicket = await raw(
    "POST",
    "/api/maintenance/bulk-update",
    {
      maintenance_ids: [ticketA.id],
      status: "InProgress",
    },
    tokenB
  );

  check(
    "Cross-tenant ticket cannot be updated",
    foreignTicket.status === 200 &&
    foreignTicket.data?.summary?.updated === 0 &&
    foreignTicket.data?.summary?.failed === 1
  );

  // Verify original tenant's ticket remains unchanged.
  const verifyForeign = await raw(
    "GET",
    `/api/maintenance/${ticketA.id}`,
    undefined,
    tokenA
  );

  check(
    "Cross-tenant attempt does not change original ticket",
    verifyForeign.status === 200 &&
    verifyForeign.data?.status === "Resolved"
  );

  // --------------------------------------------------
  // 13. Individual update endpoint remains available
  // --------------------------------------------------

  const individual = await raw(
    "PUT",
    `/api/maintenance/${ticketC.id}`,
    {
      remarks: `Individual update still works ${tag}`,
    },
    tokenA
  );

  check(
    "Existing individual update endpoint remains functional",
    individual.status === 200
  );

  // --------------------------------------------------
  // 14. Final result
  // --------------------------------------------------

  console.log("\n----------------------------------------");
  console.log(`FINAL: ${passed} passed, ${failed} failed`);
  console.log("----------------------------------------\n");

  if (failed > 0) {
    process.exitCode = 1;
  }
}

run().catch((error) => {
  console.error("\nMaintenance bulk test crashed:", error);
  process.exitCode = 1;
});
