/**
 * Housekeeping - the loop that closes the room lifecycle.
 *
 *   Available -> Reserved -> Occupied -> Cleaning -> Available
 *                                       ^             ^
 *                       check-out creates a task,  completing it
 *                       which is what puts the     releases the room
 *                       room in Cleaning
 *
 * Without that last step a checked-out room stays in Cleaning forever and
 * quietly drops out of your sellable stock.
 */
import { pool } from "../config/db.js";
import { notFoundError, badRequest } from "../middleware/error.js";
import { buildUpdate } from "../utils/sql.js";
import { blockedFromAvailable } from "../lib/room-state.js";

const TRANSITIONS = {
  Pending: ["InProgress", "Completed"],
  InProgress: ["Completed"],
  Completed: [],
};

/**
 * A task that is InProgress or Completed MUST have someone assigned.
 * "Somebody is cleaning it" and "nobody is cleaning it" must not look the
 * same in the data - an unassigned InProgress/Completed task is a clean
 * nobody can be asked about.
 *
 * One function, called from BOTH create and update, so the rule cannot hold
 * on one path and leak through the other (which is exactly how it leaked:
 * update checked it, create did not, and update only checked it when the
 * status was changing - so unassigning a task already InProgress slipped by).
 */
const NEEDS_ASSIGNEE = new Set(["InProgress", "Completed"]);

function requireAssignee(status, employeeId) {
  if (NEEDS_ASSIGNEE.has(status) && !employeeId) {
    throw badRequest(
      `Assign a housekeeping employee before moving this task to ${status}.`
    );
  }
}

export async function listTasks(query = {}, hotelId) {
  const { rows } = await pool.query(
    `SELECT h.housekeeping_id, h.room_id, h.employee_id, h.status,
            h.start_time, h.end_time, h.remarks,
            r.room_number, r.floor, r.status AS room_status,
            e.full_name AS employee_name
       FROM housekeeping h
       JOIN rooms r
         ON r.room_id = h.room_id
        AND r.hotel_id = h.hotel_id
       LEFT JOIN employees e
         ON e.employee_id = h.employee_id
        AND e.hotel_id = h.hotel_id
      WHERE h.hotel_id = $4
        AND ($1::text IS NULL OR h.status = $1)
        AND ($2::int IS NULL OR h.room_id = $2)
        AND ($3::int IS NULL OR h.employee_id = $3)
      ORDER BY
        CASE h.status
          WHEN 'Pending' THEN 0
          WHEN 'InProgress' THEN 1
          ELSE 2
        END,
        r.room_number`,
    [
      query.status || null,
      query.room_id ? Number(query.room_id) : null,
      query.employee_id ? Number(query.employee_id) : null,
      hotelId,
    ]
  );

  return rows;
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

    // A housekeeping task can only be created for a room in this hotel.
    const { rows: room } = await client.query(
      `SELECT room_id
         FROM rooms
        WHERE room_id = $1
          AND hotel_id = $2`,
      [data.room_id, hotelId]
    );

    if (!room[0]) {
      throw badRequest(`No room with id ${data.room_id}.`);
    }

    requireAssignee(data.status, data.employee_id);

    if (data.employee_id) {
      const { rows: employee } = await client.query(
        `SELECT employee_id, status
           FROM employees
          WHERE employee_id = $1
            AND hotel_id = $2`,
        [data.employee_id, hotelId]
      );

      if (!employee[0]) {
        throw badRequest(`No employee with id ${data.employee_id}.`);
      }

      if (employee[0].status !== "Active") {
        throw badRequest("That employee is no longer active.");
      }
    }

    const { rows } = await client.query(
      `INSERT INTO housekeeping (
         hotel_id, room_id, employee_id, status, remarks
       )
       VALUES ($1, $2, $3, $4, $5)
       RETURNING housekeeping_id, room_id, employee_id, status,
                 start_time, end_time, remarks`,
      [hotelId, data.room_id, data.employee_id, data.status, data.remarks]
    );

    await client.query("COMMIT");
    return rows[0];
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Timestamps are stamped by the DATABASE (NOW()), never sent by the client.
 * A cleaner's tablet with a wrong clock should not be able to claim a room
 * was finished yesterday.
 */
export async function updateTask(id, data, hotelId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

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

    /**
     * Judge the task as it will be AFTER this update, not just the fields
     * that changed: the employee_id in THIS request wins if one was sent
     * (including an explicit null), otherwise whoever is already assigned.
     * That covers both "move to InProgress with nobody" and "unassign a task
     * that is already InProgress". A remarks-only edit touches neither, so
     * it is left alone.
     */
    if (data.status !== undefined || data.employee_id !== undefined) {
      requireAssignee(
        data.status ?? current[0].status,
        data.employee_id !== undefined
          ? data.employee_id
          : current[0].employee_id
      );
    }

    if (data.employee_id) {
      const { rows: employee } = await client.query(
        `SELECT status
           FROM employees
          WHERE employee_id = $1
            AND hotel_id = $2`,
        [data.employee_id, hotelId]
      );

      if (!employee[0]) {
        throw badRequest(`No employee with id ${data.employee_id}.`);
      }

      if (employee[0].status !== "Active") {
        throw badRequest("That employee is no longer active.");
      }
    }

    const stamps =
      data.status === "InProgress"
        ? ", start_time = NOW()"
        : data.status === "Completed"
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

    /**
     * Completing a clean is the ONLY route from Cleaning back to Available.
     *
     * blockedFromAvailable() is the same check the manual status endpoint
     * uses, so the two cannot drift apart. It returns a REASON rather than a
     * boolean, which matters: the previous version was a guarded UPDATE that
     * matched zero rows and told nobody, so a room could sit stuck in
     * Cleaning with no explanation anywhere.
     */
    let room_outcome = null;

    if (
      data.status === "Completed" &&
      current[0].status !== "Completed"
    ) {
      const blocked = await blockedFromAvailable(
        client,
        current[0].room_id,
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
          [current[0].room_id, hotelId]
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
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export async function deleteTask(id, hotelId) {
  const { rowCount } = await pool.query(
    `DELETE FROM housekeeping
      WHERE housekeeping_id = $1
        AND hotel_id = $2`,
    [id, hotelId]
  );

  if (rowCount === 0) {
    throw notFoundError(`No housekeeping task with id ${id}.`);
  }
}
