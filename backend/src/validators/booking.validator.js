/**
 * Shape validation only: is this a well-formed request?
 *
 * The BUSINESS rules - does the guest exist, does the party fit, is the room
 * serviceable, which status may follow which - live in lib/booking-rules.js,
 * because they need the database and they must apply identically to create and
 * update. Keeping them out of here is what stopped them being written twice.
 */
import { requireFields, str, int, dateOnly, oneOf } from './common.js'

export const BOOKING_STATUSES = ['Confirmed', 'CheckedIn', 'CheckedOut', 'Cancelled']

export function validateCreateBooking(body) {
  requireFields(body, ['guest_id', 'room_id', 'check_in', 'check_out'])
  return {
    guest_id: int(body.guest_id, 'guest_id', { min: 1 }),
    room_id: int(body.room_id, 'room_id', { min: 1 }),
    check_in: dateOnly(body.check_in, 'check_in'),
    check_out: dateOnly(body.check_out, 'check_out'),
    adults: body.adults === undefined ? 1 : int(body.adults, 'adults', { min: 1, max: 20 }),
    children: body.children === undefined ? 0 : int(body.children, 'children', { min: 0, max: 20 }),
    special_request: body.special_request
      ? str(body.special_request, 'special_request', { max: 1000 })
      : null,
  }
}

/**
 * Update is partial - only what was sent is validated for shape. The service
 * then MERGES it over the existing row and runs the full business-rule check
 * against the result, so a single legal-looking field cannot produce an
 * illegal combination.
 */
export function validateUpdateBooking(body) {
  const clean = {}
  if (body.guest_id !== undefined) clean.guest_id = int(body.guest_id, 'guest_id', { min: 1 })
  if (body.room_id !== undefined) clean.room_id = int(body.room_id, 'room_id', { min: 1 })
  if (body.check_in !== undefined) clean.check_in = dateOnly(body.check_in, 'check_in')
  if (body.check_out !== undefined) clean.check_out = dateOnly(body.check_out, 'check_out')
  if (body.adults !== undefined) clean.adults = int(body.adults, 'adults', { min: 1, max: 20 })
  if (body.children !== undefined) clean.children = int(body.children, 'children', { min: 0, max: 20 })
  if (body.special_request !== undefined) {
    clean.special_request = body.special_request === null
      ? null
      : str(body.special_request, 'special_request', { max: 1000 })
  }

  if (Object.keys(clean).length === 0) {
    requireFields(body, ['check_in']) // produces the standard "missing field" error
  }
  return clean
}

export function validateStatusChange(body) {
  requireFields(body, ['booking_status'])
  return oneOf(body.booking_status, 'booking_status', BOOKING_STATUSES)
}
