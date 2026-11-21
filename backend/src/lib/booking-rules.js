/**
 * The rules a booking must satisfy - written ONCE, applied to create AND
 * update.
 *
 * THE BUG THIS FIXES: createBooking() checked the room existed, was not under
 * maintenance, and could sleep the party. updateBooking() checked none of it.
 * So a booking for 2 adults in a 2-person room could be updated to 4 adults,
 * or moved into a room closed for maintenance - the exact rules creation
 * refused, bypassed by a different verb on the same resource.
 *
 * Validation that lives in one endpoint is not a rule. It is a habit.
 */
import { badRequest, conflict, notFoundError } from '../middleware/error.js'

/**
 * Everything that must be true of a booking, checked inside the caller's
 * transaction so nothing can change underneath it.
 *
 * hotelId comes from the authenticated user, never from request data.
 *
 * Deliberately NOT checked here: whether the dates overlap another stay. The
 * database's EXCLUDE constraint does that atomically - a SELECT here would
 * leave a window between the check and the write, which is precisely the race
 * the constraint exists to close. We let it fire and translate SQLSTATE 23P01
 * into "Room is already booked for the selected dates."
 */
export async function assertBookingValid(
  client,
  data,
  { bookingId = null, hotelId } = {}
) {
  // --- dates ---------------------------------------------------------------
  if (data.check_out <= data.check_in) {
    throw badRequest('Check-out must be after check-in.')
  }

  // --- guest ---------------------------------------------------------------
  const { rows: guest } = await client.query(
    `SELECT guest_id
       FROM guests
      WHERE guest_id = $1
        AND hotel_id = $2`,
    [data.guest_id, hotelId]
  )

  if (!guest[0]) {
    throw badRequest(`No guest with id ${data.guest_id}.`)
  }

  // --- room ----------------------------------------------------------------
  const { rows: room } = await client.query(
    `SELECT room_id, room_number, capacity, status
       FROM rooms
      WHERE room_id = $1
        AND hotel_id = $2`,
    [data.room_id, hotelId]
  )

  if (!room[0]) {
    throw badRequest(`No room with id ${data.room_id}.`)
  }

  if (room[0].status === 'Maintenance') {
    throw conflict(
      `Room ${room[0].room_number} is out of service for maintenance.`
    )
  }

  // An unresolved fault means the room is not sellable even if someone has
  // flipped its status back by hand.
  const { rows: faults } = await client.query(
    `SELECT COUNT(*)::int AS count
       FROM maintenance
      WHERE room_id = $1
        AND hotel_id = $2
        AND status <> 'Resolved'`,
    [data.room_id, hotelId]
  )

  if (faults[0].count > 0) {
    throw conflict(
      `Room ${room[0].room_number} has an unresolved maintenance ticket.`
    )
  }

  // --- occupancy -----------------------------------------------------------
  const guests = data.adults + data.children

  if (guests > room[0].capacity) {
    throw badRequest(
      `Room ${room[0].room_number} sleeps ${room[0].capacity}; ` +
        `you have booked ${guests}.`
    )
  }

  // bookingId is passed on update so the caller knows which row is being
  // changed; the overlap check itself is the database's job either way.
  void bookingId

  return room[0]
}

/**
 * Which booking status may follow which.
 *
 *   Confirmed  -> CheckedIn | Cancelled
 *   CheckedIn  -> CheckedOut          (a guest in the room cannot "cancel")
 *   CheckedOut -> nothing             (the stay is history)
 *   Cancelled  -> nothing
 */
export const ALLOWED_TRANSITIONS = {
  Confirmed: ['CheckedIn', 'Cancelled'],
  CheckedIn: ['CheckedOut'],
  CheckedOut: [],
  Cancelled: [],
}

export function assertTransition(from, to) {
  const allowed = ALLOWED_TRANSITIONS[from] ?? []

  if (!allowed.includes(to)) {
    throw badRequest(
      allowed.length
        ? `A ${from} booking cannot become ${to}. Allowed: ${allowed.join(', ')}.`
        : `A ${from} booking is final and cannot change.`
    )
  }
}

/**
 * Is this room fit for a guest to walk into right now?
 *
 * Checked at CHECK-IN, not at booking time, because all of it can change
 * between the two: the previous guest overstays, a pipe bursts, the clean is
 * not finished.
 *
 * Every check is scoped to the booking's hotel.
 */
export async function assertRoomReadyForCheckIn(
  client,
  roomId,
  bookingId,
  hotelId
) {
  const { rows } = await client.query(
    `SELECT
       r.room_number,
       r.status,
       (SELECT COUNT(*) FROM bookings
         WHERE room_id = $1
           AND hotel_id = $3
           AND booking_status = 'CheckedIn'
           AND booking_id <> $2)::int AS other_guests,
       (SELECT COUNT(*) FROM maintenance
         WHERE room_id = $1
           AND hotel_id = $3
           AND status <> 'Resolved')::int AS faults,
       (SELECT COUNT(*) FROM housekeeping
         WHERE room_id = $1
           AND hotel_id = $3
           AND status <> 'Completed')::int AS cleans
     FROM rooms r
     WHERE r.room_id = $1
       AND r.hotel_id = $3`,
    [roomId, bookingId, hotelId]
  )

  if (!rows[0]) {
    throw notFoundError(`No room with id ${roomId}.`)
  }

  const room = rows[0]

  if (room.other_guests > 0) {
    throw conflict(
      `Room ${room.room_number} is still occupied by another stay. ` +
        `Check that guest out first.`
    )
  }

  if (room.faults > 0 || room.status === 'Maintenance') {
    throw conflict(
      `Room ${room.room_number} is under maintenance and cannot take a guest.`
    )
  }

  if (room.cleans > 0 || room.status === 'Cleaning') {
    throw conflict(
      `Room ${room.room_number} has not been cleaned yet. ` +
        `Complete housekeeping before checking the guest in.`
    )
  }

  return room
}