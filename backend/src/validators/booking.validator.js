/**
 * Shape validation only: is this a well-formed request?
 *
 * The BUSINESS rules - does the guest exist, does the party fit, is the room
 * serviceable, which status may follow which - live in lib/booking-rules.js,
 * because they need the database and they must apply identically to create and
 * update. Keeping them out of here is what stopped them being written twice.
 */
import {
  requireFields,
  str,
  int,
  dateOnly,
  oneOf,
  decimal,
} from './common.js'

import { badRequest } from '../middleware/error.js'

export const BOOKING_STATUSES = [
  'Confirmed',
  'CheckedIn',
  'CheckedOut',
  'Cancelled',
]

const PRICING_MODES = ['Nightly', 'FullStay']
const DISCOUNT_TYPES = ['Fixed', 'Percentage']

const RESERVATION_SOURCES = [
  "WalkIn",
  "Phone",
  "Website",
  "BookingCom",
  "Expedia",
  "Other",
];


/**
 * Validate a pricing override's request shape.
 *
 * Nightly:
 *   pricing_mode: "Nightly"
 *   nightly_rates: [{ stay_date, rate }]
 *
 * FullStay:
 *   pricing_mode: "FullStay"
 *   custom_room_total: "5000.00"
 *
 * Discount is optional. If supplied, both type and value are required.
 * The service performs the final calculation using PostgreSQL NUMERIC.
 */
function validatePricingOverride(value, stay = null) {
  if (
    value === null ||
    typeof value !== 'object' ||
    Array.isArray(value)
  ) {
    throw badRequest('pricing_override must be an object.')
  }

  requireFields(value, ['pricing_mode', 'reason'])

  const clean = {
    pricing_mode: oneOf(
      value.pricing_mode,
      'pricing_override.pricing_mode',
      PRICING_MODES
    ),

    reason: str(value.reason, 'pricing_override.reason', {
      min: 3,
      max: 1000,
    }),
  }

  if (clean.pricing_mode === 'Nightly') {
    if (value.custom_room_total !== undefined) {
      throw badRequest(
        'custom_room_total is not allowed in Nightly pricing mode.'
      )
    }

    if (
      !Array.isArray(value.nightly_rates) ||
      value.nightly_rates.length < 1 ||
      value.nightly_rates.length > 366
    ) {
      throw badRequest(
        'Nightly pricing requires between 1 and 366 nightly rates.'
      )
    }

    const seenDates = new Set()

    clean.nightly_rates = value.nightly_rates.map((item, index) => {
      if (
        !item ||
        typeof item !== 'object' ||
        Array.isArray(item)
      ) {
        throw badRequest(
          `nightly_rates[${index}] must be an object.`
        )
      }

      requireFields(item, ['stay_date', 'rate'])

      const stayDate = dateOnly(
        item.stay_date,
        `nightly_rates[${index}].stay_date`
      )

      if (seenDates.has(stayDate)) {
        throw badRequest(
          `Duplicate nightly rate date: ${stayDate}.`
        )
      }

      seenDates.add(stayDate)

      if (stay && (
        stayDate < stay.check_in ||
        stayDate >= stay.check_out
      )) {
        throw badRequest(
          `Nightly rate date ${stayDate} must fall within the booking stay.`
        )
      }

      return {
        stay_date: stayDate,
        rate: decimal(
          item.rate,
          `nightly_rates[${index}].rate`,
          { min: 0.01 }
        ),
      }
    })

    // When the complete stay is known, require one rate for every night.
    if (stay) {
      const expectedNights =
        (Date.parse(`${stay.check_out}T00:00:00Z`) -
          Date.parse(`${stay.check_in}T00:00:00Z`)) /
        86400000

      if (
        !Number.isInteger(expectedNights) ||
        expectedNights < 1 ||
        expectedNights !== clean.nightly_rates.length
      ) {
        throw badRequest(
          'Nightly pricing must contain exactly one rate for every night of the booking.'
        )
      }
    }
  }

  if (clean.pricing_mode === 'FullStay') {
    if (value.nightly_rates !== undefined) {
      throw badRequest(
        'nightly_rates is not allowed in FullStay pricing mode.'
      )
    }

    requireFields(value, ['custom_room_total'])

    clean.custom_room_total = decimal(
      value.custom_room_total,
      'pricing_override.custom_room_total',
      { min: 0 }
    )
  }

  const hasDiscountType = value.discount_type !== undefined &&
    value.discount_type !== null &&
    value.discount_type !== ''

  const hasDiscountValue = value.discount_value !== undefined &&
    value.discount_value !== null &&
    value.discount_value !== ''

  if (hasDiscountType !== hasDiscountValue) {
    throw badRequest(
      'discount_type and discount_value must be supplied together.'
    )
  }

  if (hasDiscountType) {
    clean.discount_type = oneOf(
      value.discount_type,
      'pricing_override.discount_type',
      DISCOUNT_TYPES
    )

    clean.discount_value = decimal(
      value.discount_value,
      'pricing_override.discount_value',
      { min: 0.01 }
    )

    if (
      clean.discount_type === 'Percentage' &&
      Number(clean.discount_value) > 100
    ) {
      throw badRequest(
        'Percentage discount cannot exceed 100.'
      )
    }
  } else {
    clean.discount_type = null
    clean.discount_value = null
  }

  return clean
}

export function validateCreateBooking(body) {
  requireFields(body, [
    'guest_id',
    'room_id',
    'check_in',
    'check_out',
  ])

  const checkIn = dateOnly(body.check_in, 'check_in')
  const checkOut = dateOnly(body.check_out, 'check_out')

  const clean = {
    guest_id: int(body.guest_id, 'guest_id', { min: 1 }),
    room_id: int(body.room_id, 'room_id', { min: 1 }),
    check_in: checkIn,
    check_out: checkOut,

    adults: body.adults === undefined
      ? 1
      : int(body.adults, 'adults', { min: 1, max: 20 }),

    children: body.children === undefined
      ? 0
      : int(body.children, 'children', { min: 0, max: 20 }),

    special_request: body.special_request
      ? str(body.special_request, 'special_request', { max: 1000 })
      : null,

    // Booking source is captured for independent single-room reservations.
    // Multi-room reservations use reservation_groups.source as the source of truth.
    source: body.source === undefined
      ? 'WalkIn'
      : oneOf(body.source, 'source', RESERVATION_SOURCES),

    // Optional: existing physical-room bookings remain supported.
    rate_plan_id:
      body.rate_plan_id === undefined ||
        body.rate_plan_id === null ||
        body.rate_plan_id === ''
        ? null
        : int(body.rate_plan_id, 'rate_plan_id', { min: 1 }),
  }

  if (body.pricing_override !== undefined &&
    body.pricing_override !== null) {
    clean.pricing_override = validatePricingOverride(
      body.pricing_override,
      { check_in: checkIn, check_out: checkOut }
    )
  } else {
    clean.pricing_override = null
  }

  return clean
}

/**
 * Update is partial - only what was sent is validated for shape.
 *
 * pricing_override:
 *   omitted = preserve existing override
 *   null    = explicitly reset override
 *   object  = replace with the supplied override
 *
 * The service merges the booking first and validates the final stay/pricing
 * combination before saving.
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

  if (body.pricing_override !== undefined) {
    clean.pricing_override =
      body.pricing_override === null
        ? null
        : validatePricingOverride(body.pricing_override)
  }

  if (body.pricing_reason !== undefined) {
    clean.pricing_reason = str(
      body.pricing_reason,
      'pricing_reason',
      { min: 3, max: 1000 }
    )
  }

  if (
    body.pricing_override === null &&
    !clean.pricing_reason
  ) {
    throw badRequest(
      'pricing_reason is required when resetting a pricing override.'
    )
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
 */
const DATE_RANGES = [
  ['arrival_from', 'arrival_to'],
  ['departure_from', 'departure_to'],
  ['reserved_from', 'reserved_to'],
]

function optionalText(query, field) {
  const value = query[field]
  if (value === undefined || value === '') return undefined
  if (typeof value !== 'string') {
    throw badRequest(`${field} must be text.`)
  }
  return value
}

export function validateBookingListQuery(query = {}) {
  const clean = {}

  const status = optionalText(query, 'status')
  if (status !== undefined) {
    clean.status = oneOf(status, 'status', BOOKING_STATUSES)
  }

  const source = optionalText(query, 'source')
  if (source !== undefined) {
    clean.source = oneOf(source, 'source', RESERVATION_SOURCES)
  }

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
    if (value !== undefined) {
      clean[field] = dateOnly(value, field)
    }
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
    roomType: roomType === undefined
      ? null
      : str(roomType, 'room_type', { max: 30 }),
  }
}



export function validateCreateReservationGroup(body) {
  requireFields(body, [
    "guest_id",
    "check_in",
    "check_out",
    "rooms",
  ]);

  const checkIn = dateOnly(body.check_in, "check_in");
  const checkOut = dateOnly(body.check_out, "check_out");

  if (checkOut <= checkIn) {
    throw badRequest("check_out must be after check_in.");
  }

  if (
    !Array.isArray(body.rooms) ||
    body.rooms.length < 2 ||
    body.rooms.length > 20
  ) {
    throw badRequest(
      "A reservation group must contain between 2 and 20 rooms."
    );
  }

  const guestId = int(body.guest_id, "guest_id", { min: 1 });
  const seenRoomIds = new Set();

  const rooms = body.rooms.map((item, index) => {
    if (
      !item ||
      typeof item !== "object" ||
      Array.isArray(item)
    ) {
      throw badRequest(`rooms[${index}] must be an object.`);
    }

    requireFields(item, ["room_id"]);

    const roomId = int(
      item.room_id,
      `rooms[${index}].room_id`,
      { min: 1 }
    );

    if (seenRoomIds.has(roomId)) {
      throw badRequest(
        `Duplicate room_id ${roomId} in reservation group.`
      );
    }

    seenRoomIds.add(roomId);

    const room = {
      room_id: roomId,

      adults: item.adults === undefined
        ? 1
        : int(item.adults, `rooms[${index}].adults`, {
            min: 1,
            max: 20,
          }),

      children: item.children === undefined
        ? 0
        : int(item.children, `rooms[${index}].children`, {
            min: 0,
            max: 20,
          }),

      special_request: item.special_request
        ? str(
            item.special_request,
            `rooms[${index}].special_request`,
            { max: 1000 }
          )
        : null,

      rate_plan_id:
        item.rate_plan_id === undefined ||
        item.rate_plan_id === null ||
        item.rate_plan_id === ""
          ? null
          : int(
              item.rate_plan_id,
              `rooms[${index}].rate_plan_id`,
              { min: 1 }
            ),

      pricing_override: null,
    };

    if (
      item.pricing_override !== undefined &&
      item.pricing_override !== null
    ) {
      room.pricing_override = validatePricingOverride(
        item.pricing_override,
        {
          check_in: checkIn,
          check_out: checkOut,
        }
      );
    }

    return room;
  });

  return {
    guest_id: guestId,
    check_in: checkIn,
    check_out: checkOut,

    source: body.source === undefined
      ? "WalkIn"
      : oneOf(
          body.source,
          "source",
          RESERVATION_SOURCES
        ),

    rooms,
  };
}
