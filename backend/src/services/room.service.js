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
  const hasPagination =
    query.page !== undefined || query.limit !== undefined;

  const status = query.status?.trim() || null;
  const roomType = query.room_type?.trim() || null;
  const search = query.search?.trim() || null;

  let floor = null;

  if (query.floor !== undefined && query.floor !== "") {
    floor = Number(query.floor);

    if (!Number.isSafeInteger(floor)) {
      throw badRequest("floor must be a valid integer.");
    }
  }

  if (search && search.length > 100) {
    throw badRequest("search must not exceed 100 characters.");
  }

  const checkIn = query.check_in?.trim() || null;
  const checkOut = query.check_out?.trim() || null;

  if (Boolean(checkIn) !== Boolean(checkOut)) {
    throw badRequest("Both check_in and check_out are required.");
  }

  if (checkIn) {
    const validDate = (value) =>
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
      new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

    if (!validDate(checkIn) || !validDate(checkOut)) {
      throw badRequest("check_in and check_out must be valid dates.");
    }

    if (checkOut <= checkIn) {
      throw badRequest("check_out must be after check_in.");
    }
  }

  const values = [
    status,
    roomType,
    floor,
    search,
    hotelId,
    checkIn,
    checkOut,
  ];

  const roomQuery = `
    WITH room_rows AS (
      SELECT
        r.room_id,
        r.room_number,
        r.floor,
        r.room_type,
        r.price_per_night,
        r.capacity,
        r.status,

        CASE
          WHEN $6::date IS NULL THEN r.status

          WHEN EXISTS (
            SELECT 1
              FROM bookings b
             WHERE b.room_id = r.room_id
               AND b.hotel_id = r.hotel_id
               AND b.booking_status = 'CheckedIn'
               AND b.check_in < $7::date
               AND COALESCE(b.released_on, b.check_out) > $6::date
          ) THEN 'Occupied'

          WHEN EXISTS (
            SELECT 1
              FROM bookings b
             WHERE b.room_id = r.room_id
               AND b.hotel_id = r.hotel_id
               AND b.booking_status = 'Confirmed'
               AND b.check_in < $7::date
               AND COALESCE(b.released_on, b.check_out) > $6::date
          ) THEN 'Reserved'

          WHEN r.status IN ('Cleaning', 'Maintenance')
            THEN r.status

          WHEN r.status = 'Available'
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
                 AND b.check_in < $7::date
                 AND COALESCE(b.released_on, b.check_out) > $6::date
            )
            THEN 'Available'

          WHEN r.status = 'Available'
            THEN 'Unavailable'

          ELSE r.status
        END AS display_status

      FROM rooms r
      WHERE r.hotel_id = $5
    )

    SELECT *
      FROM room_rows
     WHERE ($1::text IS NULL OR display_status = $1)
       AND ($2::text IS NULL OR room_type = $2)
       AND ($3::int IS NULL OR floor = $3)
       AND (
         $4::text IS NULL
         OR room_number ILIKE '%' || $4 || '%'
         OR room_type ILIKE '%' || $4 || '%'
         OR status ILIKE '%' || $4 || '%'
         OR display_status ILIKE '%' || $4 || '%'
         OR floor::text ILIKE '%' || $4 || '%'
       )
  `;

  // Preserve the existing complete-list response for non-paginated callers.
  if (!hasPagination) {
    const { rows } = await pool.query(
      `${roomQuery} ORDER BY room_number`,
      values
    );

    return rows;
  }

  const page =
    query.page === undefined ? 1 : Number(query.page);

  const limit =
    query.limit === undefined ? 30 : Number(query.limit);

  if (!Number.isSafeInteger(page) || page < 1) {
    throw badRequest("page must be a positive integer.");
  }

  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
    throw badRequest("limit must be between 1 and 100.");
  }

  const offset = (page - 1) * limit;

  if (!Number.isSafeInteger(offset)) {
    throw badRequest("Requested page is too large.");
  }

  const [roomsResult, countResult] = await Promise.all([
    pool.query(
      `${roomQuery}
       ORDER BY room_number
       LIMIT $8 OFFSET $9`,
      [...values, limit, offset]
    ),

    pool.query(
      `SELECT COUNT(*)::int AS total
         FROM (${roomQuery}) AS filtered_rooms`,
      values
    ),
  ]);

  const total = countResult.rows[0].total;

  return {
    data: roomsResult.rows,
    meta: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  };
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
/**
 * Rooms free for a date range.
 *
 * Availability rules remain unchanged:
 * - Half-open booking range [check_in, check_out)
 * - released_on is respected
 * - Cancelled bookings do not block rooms
 * - Maintenance/Cleaning rooms are excluded
 * - Unresolved maintenance blocks availability
 * - Capacity and room_type filters are respected
 *
 * Backward compatibility:
 * - Without page/limit: returns the existing array response.
 * - With page/limit: returns { data, meta }.
 */
export async function availableRooms(
  {
    check_in,
    check_out,
    capacity,
    room_type,
    search,
    page: requestedPage,
    limit: requestedLimit,
  },
  hotelId
) {
  if (check_out <= check_in) {
    throw badRequest("check_out must be after check_in.");
  }

  const normalizedSearch = search?.trim() || null;
  const normalizedRoomType = room_type?.trim() || null;

  if (normalizedSearch && normalizedSearch.length > 100) {
    throw badRequest("search must not exceed 100 characters.");
  }

  const hasPagination =
    requestedPage !== undefined || requestedLimit !== undefined;

  const page =
    requestedPage === undefined ? 1 : Number(requestedPage);

  const limit =
    requestedLimit === undefined ? 20 : Number(requestedLimit);

  if (hasPagination) {
    if (!Number.isSafeInteger(page) || page < 1) {
      throw badRequest("page must be a positive integer.");
    }

    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      throw badRequest("limit must be between 1 and 100.");
    }
  }

  const offset = (page - 1) * limit;

  if (hasPagination && !Number.isSafeInteger(offset)) {
    throw badRequest("Requested page is too large.");
  }

  const values = [
    check_in,
    check_out,
    capacity ? Number(capacity) : null,
    normalizedRoomType,
    hotelId,
    normalizedSearch,
  ];

  const availabilityQuery = `
    SELECT
      r.room_id,
      r.room_number,
      r.floor,
      r.room_type,
      r.price_per_night,
      r.capacity,
      r.status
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

      AND ($3::int IS NULL OR r.capacity >= $3)

      AND ($4::text IS NULL OR r.room_type = $4)

      AND (
        $6::text IS NULL
        OR r.room_number ILIKE '%' || $6 || '%'
        OR r.room_type ILIKE '%' || $6 || '%'
        OR r.floor::text ILIKE '%' || $6 || '%'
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
  `;

  // Existing callers without pagination continue receiving an array.
  if (!hasPagination) {
    const { rows } = await pool.query(
      `${availabilityQuery}
       ORDER BY r.price_per_night, r.room_number`,
      values
    );

    return rows;
  }

  const [roomsResult, countResult] = await Promise.all([
    pool.query(
      `${availabilityQuery}
       ORDER BY r.price_per_night, r.room_number
       LIMIT $7 OFFSET $8`,
      [...values, limit, offset]
    ),

    pool.query(
      `SELECT COUNT(*)::int AS total
       FROM (${availabilityQuery}) AS available_rooms`,
      values
    ),
  ]);

  const total = countResult.rows[0].total;

  return {
    data: roomsResult.rows,
    meta: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  };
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