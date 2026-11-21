
/**
 * Housekeeping assignment rule - focused regression test.
 *
 * Run:
 *   node test-housekeeping.js
 *
 * API running and migrations applied.
 *
 * RULE:
 * Pending tasks may have no employee.
 * InProgress and Completed tasks MUST have an employee.
 *
 * Tested through API and directly against PostgreSQL.
 */

import { BASE, signIn, authHeaders } from "./test-helpers.js";
import { pool } from "./src/config/db.js";
import { errorHandler } from "./src/middleware/error.js";

let passed = 0;
let failed = 0;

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

async function call(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: authHeaders(body !== undefined),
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

async function t(name, expected, method, path, body) {
  const { status, body: payload } = await call(
    method,
    path,
    body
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

async function mustCall(
  name,
  expected,
  method,
  path,
  body,
  requiredFields = []
) {
  const { status, body: payload } = await call(
    method,
    path,
    body
  );

  if (status !== expected) {
    throw new Error(
      `${name} failed: expected ${expected}, got ${status}. ` +
      `Response: ${JSON.stringify(payload)}`
    );
  }

  for (const field of requiredFields) {
    if (payload?.[field] === undefined || payload?.[field] === null) {
      throw new Error(
        `${name} succeeded but response is missing ${field}: ` +
        `${JSON.stringify(payload)}`
      );
    }
  }

  console.log(`FIXTURE ${status} ${name}`);

  return payload;
}

async function mustGetTask(id) {
  const { status, body } = await call(
    "GET",
    `/api/housekeeping/${id}`
  );

  if (status !== 200 || !body?.housekeeping_id) {
    throw new Error(
      `Could not read housekeeping task ${id}: ` +
      `${status} ${JSON.stringify(body)}`
    );
  }

  return body;
}

async function mustGetRoomTasks(roomId) {
  const { status, body } = await call(
    "GET",
    `/api/housekeeping?room_id=${roomId}`
  );

  if (status !== 200 || !Array.isArray(body)) {
    throw new Error(
      `Could not list housekeeping tasks for room ${roomId}: ` +
      `${status} ${JSON.stringify(body)}`
    );
  }

  return body;
}

/**
 * SQL that must be refused by the named constraint.
 * Every statement is rolled back.
 */
async function mustReject(name, sql, params, constraint) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query(sql, params);

    failed += 1;
    console.log(`FAIL      ${name} - the database ACCEPTED it`);
  } catch (err) {
    if (
      err.constraint === constraint &&
      err.code === "23514"
    ) {
      passed += 1;
      console.log(`PASS      ${name}`);
    } else {
      failed += 1;
      console.log(
        `FAIL      ${name} - rejected by ` +
        `${err.constraint || err.code || err.message}, ` +
        `expected ${constraint}`
      );
    }
  } finally {
    await client.query("ROLLBACK").catch(() => {});
    client.release();
  }
}

/**
 * SQL that must be accepted.
 * The inserted row is rolled back.
 */
async function mustAccept(name, sql, params) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query(sql, params);

    passed += 1;
    console.log(`PASS      ${name}`);
  } catch (err) {
    failed += 1;
    console.log(
      `FAIL      ${name} - rejected: ` +
      `${err.constraint || err.message}`
    );
  } finally {
    await client.query("ROLLBACK").catch(() => {});
    client.release();
  }
}

async function main() {
  console.log(`Testing ${BASE}\n`);

  await signIn();

  // -------------------------------------------------------------------------
  // Fixtures
  // -------------------------------------------------------------------------

  const room = await mustCall(
    "create test room",
    201,
    "POST",
    "/api/rooms",
    {
      room_number: `H${tag}`,
      floor: 3,
      room_type: "Standard",
      price_per_night: 900,
      capacity: 2,
    },
    ["room_id"]
  );

  const cleaner = await mustCall(
    "create test housekeeping employee",
    201,
    "POST",
    "/api/employees",
    {
      full_name: `HK Cleaner ${tag}`,
      phone: `95${tag}`,
      department: "Housekeeping",
      role: "Cleaner",
      joining_date: "2026-01-01",
      salary: 15000,
    },
    ["employee_id"]
  );

  // -------------------------------------------------------------------------
  // MULTI-TENANT FIX:
  // Fetch hotel_id from the room created for this test.
  // Direct SQL inserts must include hotel_id.
  // -------------------------------------------------------------------------

  const { rows: roomRows } = await pool.query(
    `SELECT hotel_id
       FROM rooms
      WHERE room_id = $1`,
    [room.room_id]
  );

  if (!roomRows.length || roomRows[0].hotel_id == null) {
    throw new Error(
      `Could not resolve hotel_id for test room ${room.room_id}`
    );
  }

  const hotelId = roomRows[0].hotel_id;

  console.log(`FIXTURE hotel_id resolved: ${hotelId}`);

  const task = (id) => mustGetTask(id);
  const roomTasks = () => mustGetRoomTasks(room.room_id);

  // =========================================================================
  console.log(
    "\n--- 1. Create Pending with no assignee -> allowed ---"
  );
  // =========================================================================

  const pending = await mustCall(
    "create Pending without employee",
    201,
    "POST",
    "/api/housekeeping",
    {
      room_id: room.room_id,
      status: "Pending",
    },
    ["housekeeping_id"]
  );

  check(
    "stored as Pending with no employee",
    pending.status === "Pending" &&
      pending.employee_id === null,
    JSON.stringify(pending)
  );

  const spare = await mustCall(
    "create without status or employee",
    201,
    "POST",
    "/api/housekeeping",
    {
      room_id: room.room_id,
    },
    ["housekeeping_id"]
  );

  check(
    "defaults to Pending with no employee",
    spare.status === "Pending" &&
      spare.employee_id === null,
    JSON.stringify(spare)
  );

  await t(
    "create InProgress without employee",
    400,
    "POST",
    "/api/housekeeping",
    {
      room_id: room.room_id,
      status: "InProgress",
    }
  );

  await t(
    "create Completed without employee",
    400,
    "POST",
    "/api/housekeeping",
    {
      room_id: room.room_id,
      status: "Completed",
    }
  );

  await t(
    "create Completed with explicit null employee",
    400,
    "POST",
    "/api/housekeeping",
    {
      room_id: room.room_id,
      status: "Completed",
      employee_id: null,
    }
  );

  const afterRejectedCreates = await roomTasks();

  check(
    "rejected creates did not write extra rows",
    afterRejectedCreates.length === 2 &&
      afterRejectedCreates.every(
        (item) =>
          item.status === "Pending" &&
          item.employee_id === null
      ),
    JSON.stringify(afterRejectedCreates)
  );

  // =========================================================================
  console.log(
    "\n--- 2. Move to InProgress without employee -> rejected ---"
  );
  // =========================================================================

  const refused = await t(
    "Pending -> InProgress without employee",
    400,
    "PUT",
    `/api/housekeeping/${pending.housekeeping_id}`,
    {
      status: "InProgress",
    }
  );

  check(
    "refusal explains that an employee must be assigned",
    /Assign a housekeeping employee/.test(
      refused?.message ?? ""
    ),
    refused?.message
  );

  await t(
    "Pending -> InProgress with explicit null employee",
    400,
    "PUT",
    `/api/housekeeping/${pending.housekeeping_id}`,
    {
      status: "InProgress",
      employee_id: null,
    }
  );

  let current = await task(pending.housekeeping_id);

  check(
    "task remains Pending and unassigned",
    current.status === "Pending" &&
      current.employee_id === null &&
      current.start_time === null,
    JSON.stringify(current)
  );

  // =========================================================================
  console.log(
    "\n--- 3. Move to Completed without employee -> rejected ---"
  );
  // =========================================================================

  await t(
    "Pending -> Completed without employee",
    400,
    "PUT",
    `/api/housekeeping/${pending.housekeeping_id}`,
    {
      status: "Completed",
    }
  );

  current = await task(pending.housekeeping_id);

  check(
    "task remains Pending and has no end_time",
    current.status === "Pending" &&
      current.employee_id === null &&
      current.end_time === null,
    JSON.stringify(current)
  );

  // =========================================================================
  console.log(
    "\n--- 4. Assigned employee -> allowed ---"
  );
  // =========================================================================

  const started = await mustCall(
    "assign employee and start task",
    200,
    "PUT",
    `/api/housekeeping/${pending.housekeeping_id}`,
    {
      status: "InProgress",
      employee_id: cleaner.employee_id,
    },
    ["housekeeping_id", "start_time"]
  );

  check(
    "InProgress task has employee and start_time",
    started.status === "InProgress" &&
      started.employee_id === cleaner.employee_id &&
      Boolean(started.start_time),
    JSON.stringify(started)
  );

  await t(
    "cannot unassign an InProgress task",
    400,
    "PUT",
    `/api/housekeeping/${pending.housekeeping_id}`,
    {
      employee_id: null,
    }
  );

  current = await task(pending.housekeeping_id);

  check(
    "InProgress task remains assigned after rejected unassignment",
    current.status === "InProgress" &&
      current.employee_id === cleaner.employee_id,
    JSON.stringify(current)
  );

  const done = await mustCall(
    "complete the assigned task",
    200,
    "PUT",
    `/api/housekeeping/${pending.housekeeping_id}`,
    {
      status: "Completed",
    },
    ["housekeeping_id", "end_time"]
  );

  check(
    "Completed task remains assigned and has end_time",
    done.status === "Completed" &&
      done.employee_id === cleaner.employee_id &&
      Boolean(done.end_time),
    JSON.stringify(done)
  );

  const createdInProgress = await mustCall(
    "create InProgress with employee",
    201,
    "POST",
    "/api/housekeeping",
    {
      room_id: room.room_id,
      status: "InProgress",
      employee_id: cleaner.employee_id,
    },
    ["housekeeping_id"]
  );

  check(
    "new InProgress task is assigned",
    createdInProgress.status === "InProgress" &&
      createdInProgress.employee_id === cleaner.employee_id,
    JSON.stringify(createdInProgress)
  );

  const createdCompleted = await mustCall(
    "create Completed with employee",
    201,
    "POST",
    "/api/housekeeping",
    {
      room_id: room.room_id,
      status: "Completed",
      employee_id: cleaner.employee_id,
    },
    ["housekeeping_id"]
  );

  check(
    "new Completed task is assigned",
    createdCompleted.status === "Completed" &&
      createdCompleted.employee_id === cleaner.employee_id,
    JSON.stringify(createdCompleted)
  );

  // =========================================================================
  console.log(
    "\n--- 5. The TABLE enforces the rule too (direct SQL) ---"
  );
  // =========================================================================

  const { rows: constraints } = await pool.query(
    `SELECT convalidated
       FROM pg_constraint
      WHERE conrelid = 'housekeeping'::regclass
        AND conname = 'housekeeping_assignee_check'`
  );

  check(
    "housekeeping_assignee_check constraint exists",
    constraints.length === 1
  );

  if (constraints.length === 1 && !constraints[0].convalidated) {
    console.log(
      "NOTE      Constraint is NOT VALIDATED. It still enforces new writes; " +
      "older invalid rows may remain."
    );
  }

  // FIXED: hotel_id is included in every direct SQL INSERT.

  await mustAccept(
    "SQL: Pending without employee is accepted",
    `INSERT INTO housekeeping
       (hotel_id, room_id, status)
     VALUES ($1, $2, 'Pending')`,
    [hotelId, room.room_id]
  );

  await mustReject(
    "SQL: InProgress without employee is refused",
    `INSERT INTO housekeeping
       (hotel_id, room_id, status)
     VALUES ($1, $2, 'InProgress')`,
    [hotelId, room.room_id],
    "housekeeping_assignee_check"
  );

  await mustReject(
    "SQL: Completed without employee is refused",
    `INSERT INTO housekeeping
       (hotel_id, room_id, status)
     VALUES ($1, $2, 'Completed')`,
    [hotelId, room.room_id],
    "housekeeping_assignee_check"
  );

  await mustAccept(
    "SQL: InProgress with employee is accepted",
    `INSERT INTO housekeeping
       (hotel_id, room_id, employee_id, status)
     VALUES ($1, $2, $3, 'InProgress')`,
    [hotelId, room.room_id, cleaner.employee_id]
  );

  await mustReject(
    "SQL: Pending -> InProgress without employee is refused",
    `UPDATE housekeeping
        SET status = 'InProgress'
      WHERE housekeeping_id = $1`,
    [spare.housekeeping_id],
    "housekeeping_assignee_check"
  );

  await mustReject(
    "SQL: Pending -> Completed without employee is refused",
    `UPDATE housekeeping
        SET status = 'Completed'
      WHERE housekeeping_id = $1`,
    [spare.housekeeping_id],
    "housekeeping_assignee_check"
  );

  await mustReject(
    "SQL: removing employee from Completed task is refused",
    `UPDATE housekeeping
        SET employee_id = NULL
      WHERE housekeeping_id = $1`,
    [pending.housekeeping_id],
    "housekeeping_assignee_check"
  );

  // =========================================================================
  console.log(
    "\n--- 6. Database constraint errors become readable API errors ---"
  );
  // =========================================================================

  const fakeResponse = {
    code: 0,
    body: null,

    status(statusCode) {
      this.code = statusCode;
      return this;
    },

    json(body) {
      this.body = body;
      return this;
    },
  };

  errorHandler(
    {
      code: "23514",
      constraint: "housekeeping_assignee_check",
    },
    {
      method: "PUT",
      originalUrl: "/api/housekeeping/0",
    },
    fakeResponse,
    () => {}
  );

  check(
    "database refusal becomes 400 with readable message",
    fakeResponse.code === 400 &&
      /Assign a housekeeping employee/.test(
        fakeResponse.body?.message ?? ""
      ),
    JSON.stringify(fakeResponse.body)
  );

  console.log("\n----------------------------------------");
  console.log(`PASSED: ${passed}   FAILED: ${failed}`);
  console.log("----------------------------------------");

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main()
  .catch((err) => {
    console.error("\nHousekeeping test aborted:");
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end().catch((err) => {
      console.error("Could not close database pool:", err.message);
      process.exitCode = 1;
    });
  });
