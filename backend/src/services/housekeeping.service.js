/**
 * Housekeeping - the loop that closes the room lifecycle.
 *
 *   Available -> Reserved -> Occupied -> Cleaning -> Available
 *
 * Lock order:
 *   Booking operation: booking -> room -> housekeeping
 *   Housekeeping operation: room -> housekeeping
 *
 * A room row is the serialization point for task creation, completion,
 * deletion and room lifecycle changes.
 */
import { pool } from "../config/db.js";
import { notFoundError, badRequest, conflict } from "../middleware/error.js";
import { buildUpdate } from "../utils/sql.js";
import { blockedFromAvailable } from "../lib/room-state.js";

const TRANSITIONS = {
  Pending: ["InProgress", "Completed"],
  InProgress: ["Completed"],
  Completed: [],
};

const NEEDS_ASSIGNEE = new Set(["InProgress", "Completed"]);

function requireAssignee(status, employeeId) {
  if (NEEDS_ASSIGNEE.has(status) && !employeeId) {
    throw badRequest(
      `Assign a housekeeping employee before moving this task to ${status}.`
    );
  }
}

async function requireActiveEmployee(client, employeeId, hotelId) {
  if (!employeeId) return;

  const { rows } = await client.query(
    `SELECT employee_id, status
       FROM employees
      WHERE employee_id = $1
        AND hotel_id = $2`,
    [employeeId, hotelId]
  );

  if (!rows[0]) {
    throw badRequest(`No employee with id ${employeeId}.`);
  }

  if (rows[0].status !== "Active") {
    throw badRequest("That employee is no longer active.");
  }
}

/**
 * Lock the room before locking or changing its housekeeping tasks.
 */
async function lockRoom(client, roomId, hotelId) {
  const { rows } = await client.query(
    `SELECT room_id, status
       FROM rooms
      WHERE room_id = $1
        AND hotel_id = $2
      FOR UPDATE`,
    [roomId, hotelId]
  );

  if (!rows[0]) {
    throw badRequest(`No room with id ${roomId}.`);
  }

  return rows[0];
}

export async function listTasks(query = {}, hotelId) {
  const status = query.status ?? null;
  const roomId = query.room_id ?? null;
  const employeeId = query.employee_id ?? null;

  const search = query.search
    ? `%${query.search}%`
    : null;

  const filters = [
    status,
    roomId,
    employeeId,
    search,
    hotelId,
  ];

  const where = `
    WHERE h.hotel_id = $5
      AND ($1::text IS NULL OR h.status = $1)
      AND ($2::int IS NULL OR h.room_id = $2)
      AND ($3::int IS NULL OR h.employee_id = $3)
      AND (
        $4::text IS NULL
        OR r.room_number::text ILIKE $4
        OR COALESCE(e.full_name, '') ILIKE $4
        OR COALESCE(h.remarks, '') ILIKE $4
      )
  `;

  const joins = `
    FROM housekeeping h
    JOIN rooms r
      ON r.room_id = h.room_id
     AND r.hotel_id = h.hotel_id
    LEFT JOIN employees e
      ON e.employee_id = h.employee_id
     AND e.hotel_id = h.hotel_id
  `;

  const orderBy = `
    ORDER BY
      CASE h.status
        WHEN 'Pending' THEN 0
        WHEN 'InProgress' THEN 1
        ELSE 2
      END,
      r.room_number,
      h.housekeeping_id DESC
  `;

  // Backward compatibility:
  // Old consumers without page/limit continue receiving an array.
  if (query.page === undefined && query.limit === undefined) {
    const { rows } = await pool.query(
      `SELECT
          h.housekeeping_id,
          h.room_id,
          h.employee_id,
          h.status,
          h.start_time,
          h.end_time,
          h.remarks,
          r.room_number,
          r.floor,
          r.status AS room_status,
          e.full_name AS employee_name
       ${joins}
       ${where}
       ${orderBy}`,
      filters
    );

    return rows;
  }

  const page = query.page ?? 1;
  const limit = query.limit ?? 30;
  const offset = (page - 1) * limit;

  // Count only matching tasks.
  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS total
       ${joins}
       ${where}`,
    filters
  );

  const total = countResult.rows[0].total;
  const pages = Math.ceil(total / limit);

  // Fetch only the requested page.
  const { rows } = await pool.query(
    `SELECT
        h.housekeeping_id,
        h.room_id,
        h.employee_id,
        h.status,
        h.start_time,
        h.end_time,
        h.remarks,
        r.room_number,
        r.floor,
        r.status AS room_status,
        e.full_name AS employee_name
     ${joins}
     ${where}
     ${orderBy}
     LIMIT $6
     OFFSET $7`,
    [...filters, limit, offset]
  );

  return {
    data: rows,
    meta: {
      page,
      limit,
      total,
      pages,
    },
  };
}

export async function getTask(id, hotelId) {
  const { rows } = await pool.query(
    `SELECT h.housekeeping_id, h.room_id, h.employee_id, h.status,
            h.start_time, h.end_time, h.remarks,
            r.room_number, r.status AS room_status,
            e.full_name AS employee_name
       FROM housekeeping h
       JOIN rooms r
         ON r.room_id = h.room_id
        AND r.hotel_id = h.hotel_id
       LEFT JOIN employees e
         ON e.employee_id = h.employee_id
        AND e.hotel_id = h.hotel_id
      WHERE h.housekeeping_id = $1
        AND h.hotel_id = $2`,
    [id, hotelId]
  );

  if (!rows[0]) {
    throw notFoundError(`No housekeeping task with id ${id}.`);
  }

  return rows[0];
}


export async function createTask(data, hotelId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Lock the room before creating its housekeeping task.
    await lockRoom(client, data.room_id, hotelId);

    const status = data.status ?? "Pending";
    const employeeId = data.employee_id ?? null;

    // Pending may be unassigned; InProgress and Completed may not.
    requireAssignee(status, employeeId);

    // An assigned employee must belong to this hotel and be active.
    await requireActiveEmployee(client, employeeId, hotelId);

    const { rows } = await client.query(
      `INSERT INTO housekeeping (
         hotel_id,
         room_id,
         employee_id,
         status,
         remarks
       )
       VALUES ($1, $2, $3, $4, $5)
       RETURNING housekeeping_id,
                 room_id,
                 employee_id,
                 status,
                 start_time,
                 end_time,
                 remarks`,
      [
        hotelId,
        data.room_id,
        employeeId,
        status,
        data.remarks ?? null
      ]
    );

    await client.query("COMMIT");

    return rows[0];
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("Housekeeping rollback failed:", rollbackError);
    }

    throw err;
  } finally {
    client.release();
  }
}


export async function updateTask(id, data, hotelId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Read the room identity without locking the task.
    const { rows: identity } = await client.query(
      `SELECT room_id
         FROM housekeeping
        WHERE housekeeping_id = $1
          AND hotel_id = $2`,
      [id, hotelId]
    );

    if (!identity[0]) {
      throw notFoundError(`No housekeeping task with id ${id}.`);
    }

    // Always lock room before task to maintain a consistent lock order.
    const roomId = identity[0].room_id;
    await lockRoom(client, roomId, hotelId);

    // Re-read and lock the task after acquiring the room lock.
    const { rows: current } = await client.query(
      `SELECT housekeeping_id, room_id, employee_id, status
         FROM housekeeping
        WHERE housekeeping_id = $1
          AND hotel_id = $2
        FOR UPDATE`,
      [id, hotelId]
    );

    if (!current[0]) {
      throw notFoundError(`No housekeeping task with id ${id}.`);
    }

    if (current[0].room_id !== roomId) {
      throw conflict("The housekeeping task's room changed. Please retry.");
    }

    if (data.status && data.status !== current[0].status) {
      const allowed = TRANSITIONS[current[0].status] ?? [];

      if (!allowed.includes(data.status)) {
        throw badRequest(
          allowed.length
            ? `A ${current[0].status} task cannot become ${data.status}. Allowed: ${allowed.join(", ")}.`
            : `A ${current[0].status} task is finished and cannot be reopened.`
        );
      }
    }

    const nextStatus = data.status ?? current[0].status;
    const nextEmployee =
      data.employee_id !== undefined
        ? data.employee_id
        : current[0].employee_id;

    // Validate the resulting state, not only fields that changed.
    if (
      data.status !== undefined ||
      data.employee_id !== undefined
    ) {
      requireAssignee(nextStatus, nextEmployee);
    }

    await requireActiveEmployee(client, nextEmployee, hotelId);

    const statusChanged =
      data.status !== undefined &&
      data.status !== current[0].status;

    const stamps =
      statusChanged && data.status === "InProgress"
        ? ", start_time = COALESCE(start_time, NOW())"
        : statusChanged && data.status === "Completed"
          ? ", end_time = NOW(), start_time = COALESCE(start_time, NOW())"
          : "";

    const { clause, values } = buildUpdate(
      ["status", "employee_id", "remarks"],
      data
    );

    const { rows } = await client.query(
      `UPDATE housekeeping
          SET ${clause}${stamps}
        WHERE housekeeping_id = $1
          AND hotel_id = $${values.length + 2}
       RETURNING housekeeping_id, room_id, employee_id, status,
                 start_time, end_time, remarks`,
      [id, ...values, hotelId]
    );

    let room_outcome = null;

    if (
      statusChanged &&
      data.status === "Completed"
    ) {
      // The task is now Completed, so this task no longer blocks availability.
      // Other unfinished tasks, checked-in guests and unresolved faults still do.
      const blocked = await blockedFromAvailable(
        client,
        roomId,
        hotelId
      );

      if (blocked) {
        room_outcome = `Cleaned, but the room is still held: ${blocked}.`;
      } else {
        const { rowCount } = await client.query(
          `UPDATE rooms
              SET status = 'Available'
            WHERE room_id = $1
              AND hotel_id = $2
              AND status = 'Cleaning'`,
          [roomId, hotelId]
        );

        room_outcome =
          rowCount > 0
            ? "Room is back on sale."
            : "Cleaned, but the room status was not Cleaning; no status change was made.";
      }
    }

    await client.query("COMMIT");

    return room_outcome
      ? { ...rows[0], room_outcome }
      : rows[0];
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("Housekeeping rollback failed:", rollbackError);
    }

    throw err;
  } finally {
    client.release();
  }
}

export async function deleteTask(id, hotelId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Identify room without locking task, then follow room -> task lock order.
    const { rows: identity } = await client.query(
      `SELECT room_id
         FROM housekeeping
        WHERE housekeeping_id = $1
          AND hotel_id = $2`,
      [id, hotelId]
    );

    if (!identity[0]) {
      throw notFoundError(`No housekeeping task with id ${id}.`);
    }

    const roomId = identity[0].room_id;
    const room = await lockRoom(client, roomId, hotelId);

    const { rows: current } = await client.query(
      `SELECT housekeeping_id, room_id, status
         FROM housekeeping
        WHERE housekeeping_id = $1
          AND hotel_id = $2
        FOR UPDATE`,
      [id, hotelId]
    );

    if (!current[0]) {
      throw notFoundError(`No housekeeping task with id ${id}.`);
    }

    if (current[0].status !== "Pending") {
      throw badRequest(
        "Only Pending housekeeping tasks can be deleted. Active and completed task history must be preserved."
      );
    }

    // Do not remove the only clean task while the room is in Cleaning.
    if (room.status === "Cleaning") {
      throw conflict(
        "This room is in Cleaning status. Complete its housekeeping task instead of deleting it."
      );
    }

    await client.query(
      `DELETE FROM housekeeping
        WHERE housekeeping_id = $1
          AND hotel_id = $2`,
      [id, hotelId]
    );

    await client.query("COMMIT");
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("Housekeeping rollback failed:", rollbackError);
    }

    throw err;
  } finally {
    client.release();
  }
}

/**
 * Bulk status update.
 *
 * Each task uses updateTask() independently:
 * - Existing transition and assignee validation is preserved.
 * - Existing room locking and lifecycle logic is preserved.
 * - One task failure does not rollback successful tasks.
 * - Sequential processing avoids competing room locks.
 */
export async function bulkUpdateTasks(data, hotelId) {
  const results = [];

  for (const id of data.housekeeping_ids) {
    try {
      const task = await updateTask(
        id,
        { status: data.status },
        hotelId
      );

      results.push({
        housekeeping_id: id,
        success: true,
        task,
      });
    } catch (err) {
      const statusCode = Number(err?.statusCode ?? err?.status);

      const reason =
        statusCode >= 400 &&
        statusCode < 500 &&
        typeof err.message === "string"
          ? err.message
          : "Could not update this task. Please try again.";

      results.push({
        housekeeping_id: id,
        success: false,
        reason,
      });
    }
  }

  const updated = results.filter((item) => item.success).length;
  const failed = results.length - updated;

  return {
    summary: {
      total: results.length,
      updated,
      failed,
    },
    results,
  };
}