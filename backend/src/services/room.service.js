import { pool } from '../config/db.js'
import { notFoundError, conflict, badRequest } from '../middleware/error.js'
import { buildUpdate } from '../utils/sql.js'
import { manualTransitionError, blockedFromAvailable } from '../lib/room-state.js'

const COLUMNS = `room_id, room_number, floor, room_type, price_per_night, capacity, status`

/**
 * `status` is NOT in this list.
 *
 * A room's status is a consequence of bookings, cleans and faults, so it moves
 * through setStatus() where the transition rules apply - not through a general
 * PUT that would let any field be asserted alongside it.
 */
const UPDATABLE = ['room_number', 'floor', 'room_type', 'price_per_night', 'capacity']

export async function listRooms(query = {}, hotelId) {
  const { rows } = await pool.query(
    `SELECT ${COLUMNS} FROM rooms
      WHERE hotel_id = $4
        AND ($1::text IS NULL OR status    = $1)
        AND ($2::text IS NULL OR room_type = $2)
        AND ($3::int  IS NULL OR floor     = $3)
      ORDER BY room_number`,
    [
      query.status || null,
      query.room_type || null,
      query.floor ? Number(query.floor) : null,
      hotelId,
    ]
  )

  return rows
}

export async function getRoom(roomId, hotelId) {
  const { rows } = await pool.query(
    `SELECT ${COLUMNS}
       FROM rooms
      WHERE room_id = $1
        AND hotel_id = $2`,
    [roomId, hotelId]
  )

  if (!rows[0]) throw notFoundError(`No room with id ${roomId}.`)

  return rows[0]
}

export async function createRoom(data, hotelId) {
  const { rows } = await pool.query(
    `INSERT INTO rooms
       (hotel_id, room_number, floor, room_type, price_per_night, capacity, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING ${COLUMNS}`,
    [
      hotelId,
      data.room_number,
      data.floor,
      data.room_type,
      data.price_per_night,
      data.capacity,
      data.status,
    ]
  )

  return rows[0]
}

export async function updateRoom(roomId, data, hotelId) {
  const { clause, values } = buildUpdate(UPDATABLE, data)

  const { rows } = await pool.query(
    `UPDATE rooms
        SET ${clause}
      WHERE room_id = $1
        AND hotel_id = $${values.length + 2}
      RETURNING ${COLUMNS}`,
    [roomId, ...values, hotelId]
  )

  if (!rows[0]) throw notFoundError(`No room with id ${roomId}.`)

  return rows[0]
}

/**
 * A HUMAN changing a room's status.
 *
 * This used to accept any valid-looking value, which meant one API call could
 * contradict the bookings table - a room marked Occupied with nobody checked
 * in, or marked Available with a guest asleep in it.
 *
 * Now: only the transitions a person is actually allowed to make, and
 * Available additionally requires that nothing is outstanding against the room.
 * Occupied and Reserved are not on the list at all - those are consequences of
 * check-in and of booking, and are set by those operations.
 */

export async function setStatus(roomId, status, hotelId) {
  const client = await pool.connect()

  try {
    await client.query('BEGIN')

    const { rows: current } = await client.query(
      `SELECT ${COLUMNS}
         FROM rooms
        WHERE room_id = $1
          AND hotel_id = $2
        FOR UPDATE`,
      [roomId, hotelId]
    )

    if (!current[0]) {
      throw notFoundError(`No room with id ${roomId}.`)
    }

    const from = current[0].status

    // No change needed.
    if (from === status) {
      await client.query('COMMIT')
      return current[0]
    }

    const refusal = manualTransitionError(from, status)

    if (refusal) {
      throw conflict(refusal)
    }

    if (status === 'Available') {
      const blocked = await blockedFromAvailable(
        client,
        roomId,
        hotelId
      )

      if (blocked) {
        throw conflict(
          `Room ${current[0].room_number} cannot be made Available: ${blocked}.`
        )
      }
    }

    const { rows } = await client.query(
      `UPDATE rooms
          SET status = $2
        WHERE room_id = $1
          AND hotel_id = $3
        RETURNING ${COLUMNS}`,
      [roomId, status, hotelId]
    )

    await client.query('COMMIT')

    return rows[0]
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
}


export async function deleteRoom(roomId, hotelId) {
  const client = await pool.connect()

  try {
    await client.query('BEGIN')

    // Lock the room and verify tenant ownership.
    const { rows: room } = await client.query(
      `SELECT room_id, room_number
         FROM rooms
        WHERE room_id = $1
          AND hotel_id = $2
        FOR UPDATE`,
      [roomId, hotelId]
    )

    if (!room[0]) {
      throw notFoundError(`No room with id ${roomId}.`)
    }

    // Check all records that reference this room.
    const { rows } = await client.query(
      `SELECT
         (SELECT COUNT(*) FROM bookings
           WHERE room_id = $1 AND hotel_id = $2)::int AS bookings,
         (SELECT COUNT(*) FROM maintenance
           WHERE room_id = $1 AND hotel_id = $2)::int AS maintenance,
         (SELECT COUNT(*) FROM housekeeping
           WHERE room_id = $1 AND hotel_id = $2)::int AS housekeeping`,
      [roomId, hotelId]
    )

    const { bookings, maintenance, housekeeping } = rows[0]

    if (bookings + maintenance + housekeeping > 0) {
      throw conflict(
        `Room ${room[0].room_number} cannot be deleted because it has ` +
        `${bookings} booking(s), ${maintenance} maintenance record(s), and ` +
        `${housekeeping} housekeeping record(s).`
      )
    }

    await client.query(
      `DELETE FROM rooms
        WHERE room_id = $1
          AND hotel_id = $2`,
      [roomId, hotelId]
    )

    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
}

/**
 * Rooms free for a date range.
 *
 * "Free" is not rooms.status - that is the room's state RIGHT NOW and says
 * nothing about next Tuesday. Availability is a question about the bookings
 * table.
 *
 * The overlap test is the classic one: two ranges overlap when each starts
 * before the other ends. Half-open [check_in, check_out) means a guest leaving
 * on the 13th and one arriving on the 13th do NOT clash - the same rule as the
 * exclusion constraint, so this query and the database cannot disagree.
 */
export async function availableRooms(
  { check_in, check_out, capacity, room_type },
  hotelId
) {
  if (check_out <= check_in) throw badRequest('check_out must be after check_in.')

  const { rows } = await pool.query(
    `SELECT ${COLUMNS}
       FROM rooms r
      WHERE r.hotel_id = $5
        AND r.status NOT IN ('Maintenance', 'Cleaning')
        AND NOT EXISTS (
          SELECT 1
            FROM maintenance m
           WHERE m.room_id = r.room_id
             AND m.hotel_id = r.hotel_id
             AND m.status <> 'Resolved'
        )
        AND ($3::int  IS NULL OR r.capacity  >= $3)
        AND ($4::text IS NULL OR r.room_type = $4)
        AND NOT EXISTS (
          SELECT 1
            FROM bookings b
           WHERE b.room_id = r.room_id
             AND b.hotel_id = r.hotel_id
             AND b.booking_status <> 'Cancelled'
             AND b.check_in < $2::date
             -- released_on: the day an early check-out handed the room
             -- back (019). Same range the exclusion constraint uses.
             AND COALESCE(b.released_on, b.check_out) > $1::date
        )
      ORDER BY r.price_per_night, r.room_number`,
    [
      check_in,
      check_out,
      capacity ? Number(capacity) : null,
      room_type || null,
      hotelId,
    ]
  )

  return rows
}


/**
 * Room-type-wise availability summary for a date range.
 * Uses the same availability rules as availableRooms().
 */
export async function roomTypeAvailability(
  { check_in, check_out, capacity },
  hotelId
) {
  if (check_out <= check_in) {
    throw badRequest("check_out must be after check_in.");
  }

  const { rows } = await pool.query(
    `SELECT
       COALESCE(NULLIF(r.room_type, ''), 'Other') AS room_type,
       COUNT(*)::int AS total_rooms,
       COUNT(*) FILTER (
         WHERE r.status NOT IN ('Maintenance', 'Cleaning')
           AND NOT EXISTS (
             SELECT 1
               FROM maintenance m
              WHERE m.room_id = r.room_id
                AND m.hotel_id = r.hotel_id
                AND m.status <> 'Resolved'
           )
           AND NOT EXISTS (
             SELECT 1
               FROM bookings b
              WHERE b.room_id = r.room_id
                AND b.hotel_id = r.hotel_id
                AND b.booking_status <> 'Cancelled'
                AND b.check_in < $2::date
                AND COALESCE(b.released_on, b.check_out) > $1::date
           )
       )::int AS available_rooms
     FROM rooms r
     WHERE r.hotel_id = $4
       AND ($3::int IS NULL OR r.capacity >= $3)
     GROUP BY COALESCE(NULLIF(r.room_type, ''), 'Other')
     ORDER BY room_type`,
    [
      check_in,
      check_out,
      capacity ? Number(capacity) : null,
      hotelId,
    ]
  );

  return {
    check_in,
    check_out,
    data: rows,
  };
}


/** Counts per status - the top row of the dashboard. */
export async function roomStats(hotelId) {
  const { rows } = await pool.query(
    `SELECT status, COUNT(*)::int AS count
       FROM rooms
      WHERE hotel_id = $1
      GROUP BY status`,
    [hotelId]
  )

  const counts = {
    Available: 0,
    Reserved: 0,
    Occupied: 0,
    Cleaning: 0,
    Maintenance: 0,
  }

  for (const row of rows) counts[row.status] = row.count

  return {
    ...counts,
    total: Object.values(counts).reduce((a, b) => a + b, 0),
  }
}