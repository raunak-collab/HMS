/**
 * Shape validation only: is this a well-formed request?
 *
 * The BUSINESS rules - does the guest exist, does the party fit, is the room
 * serviceable, which status may follow which - live in lib/booking-rules.js,
 * because they need the database and they must apply identically to create and
 * update. Keeping them out of here is what stopped them being written twice.
 */
import { requireFields, str, int, dateOnly, oneOf } from './common.js'
import { badRequest } from '../middleware/error.js'

export const BOOKING_STATUSES = ['Confirmed', 'CheckedIn', 'CheckedOut', 'Cancelled']


export function validateCreateBooking(body) {
  requireFields(body, ['guest_id', 'room_id', 'check_in', 'check_out'])

  return {
    guest_id: int(body.guest_id, 'guest_id', { min: 1 }),
    room_id: int(body.room_id, 'room_id', { min: 1 }),
    check_in: dateOnly(body.check_in, 'check_in'),
    check_out: dateOnly(body.check_out, 'check_out'),

    adults: body.adults === undefined
      ? 1
      : int(body.adults, 'adults', { min: 1, max: 20 }),

    children: body.children === undefined
      ? 0
      : int(body.children, 'children', { min: 0, max: 20 }),

    special_request: body.special_request
      ? str(body.special_request, 'special_request', { max: 1000 })
      : null,

    // Optional: existing physical-room bookings remain supported.
    rate_plan_id: body.rate_plan_id === undefined || body.rate_plan_id === null || body.rate_plan_id === ''
      ? null
      : int(body.rate_plan_id, 'rate_plan_id', { min: 1 }),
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

  if (body.guest_id !== undefined) {
    clean.guest_id = int(body.guest_id, 'guest_id', { min: 1 })
  }

  if (body.room_id !== undefined) {
    clean.room_id = int(body.room_id, 'room_id', { min: 1 })
  }

  if (body.check_in !== undefined) {
    clean.check_in = dateOnly(body.check_in, 'check_in')
  }

  if (body.check_out !== undefined) {
    clean.check_out = dateOnly(body.check_out, 'check_out')
  }

  if (body.adults !== undefined) {
    clean.adults = int(body.adults, 'adults', { min: 1, max: 20 })
  }

  if (body.children !== undefined) {
    clean.children = int(body.children, 'children', { min: 0, max: 20 })
  }

  if (body.special_request !== undefined) {
    clean.special_request = body.special_request === null
      ? null
      : str(body.special_request, 'special_request', { max: 1000 })
  }

  // Explicit null removes the selected rate plan.
  // Omitted rate_plan_id preserves the existing plan.
  if (body.rate_plan_id !== undefined) {
    clean.rate_plan_id =
      body.rate_plan_id === null || body.rate_plan_id === ''
        ? null
        : int(body.rate_plan_id, 'rate_plan_id', { min: 1 })
  }

  if (Object.keys(clean).length === 0) {
    requireFields(body, ['check_in'])
  }

  return clean
}


export function validateStatusChange(body) {
  requireFields(body, ['booking_status'])
  return oneOf(body.booking_status, 'booking_status', BOOKING_STATUSES)
}

/**
 * GET /bookings - search and filters.
 *
 * Everything is optional and everything is checked here, so the service can
 * trust what it receives and hand it to Postgres as parameters.
 *
 *   search            guest name, phone, room number, or booking number
 *                     ("BKG-012", "12")
 *   status            one of BOOKING_STATUSES
 *   arrival_*         check_in range            (inclusive both ends)
 *   departure_*       check_out range           (inclusive both ends)
 *   reserved_*        day the booking was made  (inclusive both ends)
 *   from / to         legacy: stays overlapping [from, to)
 *   guest_id/room_id  exact match
 */
const DATE_RANGES = [
  ['arrival_from', 'arrival_to'],
  ['departure_from', 'departure_to'],
  ['reserved_from', 'reserved_to'],
]

function optionalText(query, field) {
  const value = query[field]
  if (value === undefined || value === '') return undefined
  if (typeof value !== 'string') throw badRequest(`${field} must be text.`)
  return value
}

export function validateBookingListQuery(query = {}) {
  const clean = {}

  const status = optionalText(query, 'status')
  if (status !== undefined) clean.status = oneOf(status, 'status', BOOKING_STATUSES)

  const search = optionalText(query, 'search')
  if (search !== undefined && search.trim() !== '') {
    clean.search = str(search, 'search', { max: 100 })
  }

  for (const field of ['guest_id', 'room_id']) {
    if (query[field] !== undefined && query[field] !== '') {
      clean[field] = int(query[field], field, { min: 1 })
    }
  }

  for (const field of ['from', 'to', ...DATE_RANGES.flat()]) {
    const value = optionalText(query, field)
    if (value !== undefined) clean[field] = dateOnly(value, field)
  }

  for (const [lo, hi] of DATE_RANGES) {
    if (clean[lo] && clean[hi] && clean[lo] > clean[hi]) {
      throw badRequest(`${lo} cannot be after ${hi}.`)
    }
  }

  return clean
}

/** GET /bookings/occupancy - which stays fill a room category on one night. */
export function validateOccupancyQuery(query = {}) {
  requireFields(query, ['date'])
  const roomType = optionalText(query, 'room_type')
  return {
    date: dateOnly(query.date, 'date'),
    roomType: roomType === undefined ? null : str(roomType, 'room_type', { max: 30 }),
  }
}
