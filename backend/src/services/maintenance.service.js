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
import { notFoundError, badRequest } from "../middleware/error.js";
import { buildUpdate } from "../utils/sql.js";
import { blockedFromAvailable } from "../lib/room-state.js";

const TRANSITIONS = {
  Open: ["InProgress", "Resolved"],
  InProgress: ["Resolved"],
  Resolved: [],
};

export async function listMaintenance(query = {}, hotelId) {
  const { rows } = await pool.query(
    `SELECT m.maintenance_id, m.room_id, m.problem, m.reported_date,
            m.resolved_date, m.status, m.remarks,
            r.room_number, r.floor, r.status AS room_status
       FROM maintenance m
       JOIN rooms r
         ON r.room_id = m.room_id
        AND r.hotel_id = m.hotel_id
      WHERE m.hotel_id = $3
        AND ($1::text IS NULL OR m.status = $1)
        AND ($2::int IS NULL OR m.room_id = $2)
      ORDER BY
        -- open tickets first, then newest. CASE gives a sort key that is not
        -- in the table: Open/InProgress/Resolved sort alphabetically, which
        -- would be meaningless here.
        CASE m.status WHEN 'Open' THEN 0 WHEN 'InProgress' THEN 1 ELSE 2 END,
        m.reported_date DESC`,
    [
      query.status || null,
      query.room_id ? Number(query.room_id) : null,
      hotelId,
    ]
  );

  return rows;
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
