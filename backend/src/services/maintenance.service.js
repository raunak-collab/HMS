/**
 * Maintenance.
 *
 * A fault ticket and the room's status are two halves of one fact, so every
 * operation here writes both inside a transaction. A ticket for a room still
 * being sold, or a room stuck out of service with no open ticket, are both
 * states this file exists to prevent.
 *
 * Every maintenance ticket belongs to one hotel. Room and housekeeping
 * operations are always scoped to that same hotel.
 */
import { pool } from "../config/db.js";
import {
  notFoundError,
  badRequest,
  AppError,
} from "../middleware/error.js";
import { buildUpdate } from "../utils/sql.js";
import { blockedFromAvailable } from "../lib/room-state.js";

const TRANSITIONS = {
  Open: ["InProgress", "Resolved"],
  InProgress: ["Resolved"],
  Resolved: [],
};

/**
 * List maintenance tickets for the current hotel.
 *
 * Supports:
 * - Status filtering
 * - Room filtering
 * - Search by room number, problem and remarks
 * - Optional server-side pagination
 *
 * Legacy requests without page/limit continue returning an array.
 */
export async function listMaintenance(query = {}, hotelId) {
  const status = query.status || null;
  const roomId = query.room_id ?? null;
  const search = query.search?.trim()
    ? `%${query.search.trim()}%`
    : null;

  const where = `
    WHERE m.hotel_id = $4
      AND ($1::text IS NULL OR m.status = $1)
      AND ($2::int IS NULL OR m.room_id = $2)
      AND (
        $3::text IS NULL
        OR r.room_number::text ILIKE $3
        OR m.problem ILIKE $3
        OR COALESCE(m.remarks, '') ILIKE $3
      )
  `;

  const values = [
    status,
    roomId,
    search,
    hotelId,
  ];

  const select = `
    SELECT
      m.maintenance_id,
      m.room_id,
      m.problem,
      m.reported_date,
      m.resolved_date,
      m.status,
      m.remarks,
      r.room_number,
      r.floor,
      r.status AS room_status
    FROM maintenance m
    JOIN rooms r
      ON r.room_id = m.room_id
     AND r.hotel_id = m.hotel_id
    ${where}
    ORDER BY
      CASE m.status
        WHEN 'Open' THEN 0
        WHEN 'InProgress' THEN 1
        ELSE 2
      END,
      m.reported_date DESC,
      m.maintenance_id DESC
  `;

  // Backward compatibility for existing API consumers.
  if (query.page === undefined && query.limit === undefined) {
    const { rows } = await pool.query(select, values);
    return rows;
  }

  const page = query.page ?? 1;
  const limit = query.limit ?? 30;
  const offset = (page - 1) * limit;

  // Count only records matching the current filters.
  const { rows: countRows } = await pool.query(
    `SELECT COUNT(*)::int AS total
       FROM maintenance m
       JOIN rooms r
         ON r.room_id = m.room_id
        AND r.hotel_id = m.hotel_id
       ${where}`,
    values
  );

  const total = countRows[0].total;

  // Fetch only the requested page.
  const { rows } = await pool.query(
    `${select}
     LIMIT $5
     OFFSET $6`,
    [...values, limit, offset]
  );

  return {
    data: rows,
    meta: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  };
}

export async function getTicket(id, hotelId) {
  const { rows } = await pool.query(
    `SELECT m.maintenance_id, m.room_id, m.problem, m.reported_date,
            m.resolved_date, m.status, m.remarks,
            r.room_number, r.status AS room_status
       FROM maintenance m
       JOIN rooms r
         ON r.room_id = m.room_id
        AND r.hotel_id = m.hotel_id
      WHERE m.maintenance_id = $1
        AND m.hotel_id = $2`,
    [id, hotelId]
  );

  if (!rows[0]) {
    throw notFoundError(`No maintenance ticket with id ${id}.`);
  }

  return rows[0];
}

/**
 * Reporting a fault also takes the room out of service.
 *
 * Two writes that must both happen or neither. Without BEGIN/COMMIT a crash
 * between them leaves a ticket for a room still being sold.
 *
 * An OCCUPIED room is not flagged - the guest is still in it, and marking it
 * Maintenance would contradict the bookings table. The ticket is the record;
 * the room is taken out of service when they leave, because check-out sends it
 * to Cleaning and housekeeping's completion check sees the open ticket and
 * refuses to release it.
 */
export async function createTicket(data, hotelId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const { rows: room } = await client.query(
      `SELECT room_id, status
         FROM rooms
        WHERE room_id = $1
          AND hotel_id = $2
        FOR UPDATE`,
      [data.room_id, hotelId]
    );

    if (!room[0]) {
      throw badRequest(`No room with id ${data.room_id}.`);
    }

    const { rows } = await client.query(
      `INSERT INTO maintenance
         (hotel_id, room_id, problem, status, remarks)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING maintenance_id, room_id, problem, reported_date,
                 resolved_date, status, remarks`,
      [hotelId, data.room_id, data.problem, data.status, data.remarks]
    );

    await client.query(
      `UPDATE rooms
          SET status = 'Maintenance'
        WHERE room_id = $1
          AND hotel_id = $2
          AND status IN ('Available', 'Cleaning', 'Reserved')`,
      [data.room_id, hotelId]
    );

    await client.query("COMMIT");
    return rows[0];
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("Maintenance create rollback failed:", rollbackError);
    }

    throw err;
  } finally {
    client.release();
  }
}

/**
 * Resolving stamps resolved_date and hands the room to housekeeping.
 *
 * NOT straight to Available: a room that has had work done in it needs
 * cleaning before it is sold. That is the same rule as check-out, and the
 * same rule the manual status endpoint enforces.
 *
 * The date is set by the DATABASE (NOW()), not by JavaScript - the server's
 * clock and timezone are not the record of truth, Postgres is. A CHECK
 * constraint enforces that status and resolved_date agree.
 */
export async function updateTicket(id, data, hotelId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const { rows: current } = await client.query(
      `SELECT maintenance_id, room_id, status
         FROM maintenance
        WHERE maintenance_id = $1
          AND hotel_id = $2
        FOR UPDATE`,
      [id, hotelId]
    );

    if (!current[0]) {
      throw notFoundError(`No maintenance ticket with id ${id}.`);
    }

    // Lock the room too: maintenance and room status are one operation.
    const { rows: room } = await client.query(
      `SELECT room_id, status
         FROM rooms
        WHERE room_id = $1
          AND hotel_id = $2
        FOR UPDATE`,
      [current[0].room_id, hotelId]
    );

    if (!room[0]) {
      throw notFoundError(`No room with id ${current[0].room_id}.`);
    }

    if (data.status && data.status !== current[0].status) {
      const allowed = TRANSITIONS[current[0].status] ?? [];

      if (!allowed.includes(data.status)) {
        throw badRequest(
          allowed.length
            ? `A ${current[0].status} ticket cannot become ${data.status}. Allowed: ${allowed.join(", ")}.`
            : `A ${current[0].status} ticket is closed and cannot be reopened.`
        );
      }
    }

    // Only run the room handoff when the ticket actually transitions to Resolved.
    const resolving =
      data.status === "Resolved" && current[0].status !== "Resolved";

    const { clause, values } = buildUpdate(
      ["problem", "status", "remarks"],
      data
    );

    const hotelPlaceholder = `$${values.length + 2}`;

    const { rows } = await client.query(
      `UPDATE maintenance
          SET ${clause}${resolving ? ", resolved_date = NOW()" : ""}
        WHERE maintenance_id = $1
          AND hotel_id = ${hotelPlaceholder}
        RETURNING maintenance_id, room_id, problem, reported_date,
                  resolved_date, status, remarks`,
      [id, ...values, hotelId]
    );

    let room_outcome = null;

    if (resolving) {
      const { rows: stillBroken } = await client.query(
        `SELECT COUNT(*)::int AS count
           FROM maintenance
          WHERE room_id = $1
            AND hotel_id = $2
            AND status <> 'Resolved'`,
        [current[0].room_id, hotelId]
      );

      if (stillBroken[0].count > 0) {
        room_outcome =
          `Room stays out of service: ${stillBroken[0].count} other open ticket(s).`;
      } else {
        await client.query(
          `UPDATE rooms
              SET status = 'Cleaning'
            WHERE room_id = $1
              AND hotel_id = $2
              AND status = 'Maintenance'`,
          [current[0].room_id, hotelId]
        );

        // Give housekeeping something to act on, unless they already have one.
        await client.query(
          `INSERT INTO housekeeping (hotel_id, room_id, status, remarks)
           SELECT $1, $2, 'Pending', $3
            WHERE NOT EXISTS (
              SELECT 1
                FROM housekeeping
               WHERE room_id = $2
                 AND hotel_id = $1
                 AND status <> 'Completed'
            )`,
          [
            hotelId,
            current[0].room_id,
            `Post-maintenance clean for ticket #${id}`,
          ]
        );

        const blocked = await blockedFromAvailable(
          client,
          current[0].room_id,
          hotelId
        );

        room_outcome = blocked
          ? `Fault cleared. Room sent for cleaning (${blocked}).`
          : "Fault cleared. Room sent for cleaning.";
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
      console.error("Maintenance update rollback failed:", rollbackError);
    }

    throw err;
  } finally {
    client.release();
  }
}

export async function deleteTicket(id, hotelId) {
  const { rowCount } = await pool.query(
    `DELETE FROM maintenance
      WHERE maintenance_id = $1
        AND hotel_id = $2`,
    [id, hotelId]
  );

  if (rowCount === 0) {
    throw notFoundError(`No maintenance ticket with id ${id}.`);
  }
}


/**
 * Bulk update maintenance tickets.
 *
 * Each ticket uses updateTicket(), which owns its transaction and applies
 * the same status, room and housekeeping rules as an individual update.
 *
 * Tickets are processed sequentially. This avoids competing room locks
 * when multiple selected tickets belong to the same room.
 *
 * Partial success is intentional: one failed ticket does not roll back
 * tickets that have already been updated successfully.
 */

export async function bulkUpdateTickets(data, hotelId) {
  const results = [];

  for (const id of data.maintenance_ids) {
    try {
      const ticket = await updateTicket(
        id,
        { status: data.status },
        hotelId
      );

      results.push({
        maintenance_id: id,
        status: "updated",
        ticket,
      });
    } catch (err) {
      const statusCode = Number(err?.statusCode);

      results.push({
        maintenance_id: id,
        status: "failed",
        reason:
          err instanceof AppError &&
            statusCode >= 400 &&
            statusCode < 500
            ? err.message
            : "Could not update this ticket. Please try again.",
      });
    }
  }

  const updated = results.filter(
    (item) => item.status === "updated"
  ).length;

  return {
    summary: {
      total: results.length,
      updated,
      failed: results.length - updated,
    },
    results,
  };
}
