/**
 * Error handling for the whole API.
 *
 * Rule: routes and services THROW. They never build an error response.
 * Exactly one place turns an error into JSON - the handler at the bottom of
 * this file. That is why every error looks the same to the frontend.
 */

/**
 * An error we raised on purpose, with the HTTP status it deserves.
 *
 * `details` is optional structured data the CLIENT can act on - not debugging
 * information. The duplicate-guest check uses it to return the matching
 * records, so the receptionist can pick one instead of being told "no" with
 * no way forward. It is only ever set by us, never derived from a driver
 * error, so it cannot leak database internals.
 */
export class AppError extends Error {
  constructor(message, statusCode = 400, details = null) {
    super(message)
    this.name = 'AppError'
    this.statusCode = statusCode
    if (details) this.details = details
  }
}

export const badRequest = (m) => new AppError(m, 400)
export const unauthorized = (m) => new AppError(m, 401)
export const forbidden = (m) => new AppError(m, 403)
export const notFoundError = (m) => new AppError(m, 404)
export const conflict = (m, details) => new AppError(m, 409, details)

/**
 * Named constraints, translated into sentences a receptionist can act on.
 *
 * WHY BY NAME: the previous version pasted Postgres's own `detail` into the
 * response - "Key (room_number)=(101) already exists". That is a database
 * internal leaking to a client: it exposes column names, table structure and
 * stored values, and it reads like a crash rather than an answer.
 *
 * Naming every constraint in the migrations is what makes this possible, and
 * it is why they are named rather than left to Postgres's auto-generated
 * spelling.
 */
const CONSTRAINT_MESSAGES = {
  // --- bookings ---
  prevent_overlapping_bookings: [
    'Room is already booked for the selected dates.', 409,
  ],
  bookings_dates_check: ['Check-out must be after check-in.', 400],
  bookings_adults_check: ['A booking needs at least one adult.', 400],
  bookings_children_check: ['Children cannot be negative.', 400],
  bookings_status_check: ['That is not a valid booking status.', 400],
  bookings_guest_id_fkey: ['That guest does not exist.', 400],
  bookings_room_id_fkey: ['That room does not exist.', 400],

  // --- rooms ---
  rooms_room_number_key: ['A room with that number already exists.', 409],
  rooms_status_check: ['That is not a valid room status.', 400],
  rooms_capacity_check: ['Room capacity must be at least 1.', 400],
  rooms_price_per_night_check: ['Room price cannot be negative.', 400],

  // --- money ---
  payments_amount_check: ['Payment amount must be greater than zero.', 400],
  payments_method_check: ['That is not a valid payment method.', 400],
  payments_status_check: ['That is not a valid payment status.', 400],
  payments_booking_id_fkey: ['That booking does not exist.', 400],
  invoices_booking_id_key: ['This booking already has an invoice.', 409],
  invoices_total_check: ['Invoice totals do not add up.', 400],
  invoices_discount_within_total_check: [
    'The discount is larger than the bill.', 400,
  ],

  // --- inventory ---
  inventory_item_name_key: ['An item with that name already exists.', 409],
  inventory_quantity_check: ['Stock cannot go below zero.', 400],
  inventory_status_check: ['That is not a valid inventory status.', 400],
  inventory_movements_math_check: [
    'Stock movement does not balance.', 400,
  ],

  // --- restaurant ---
  food_orders_status_check: ['That is not a valid order status.', 400],
  food_order_items_quantity_check: ['Item quantity must be at least 1.', 400],
  food_order_items_price_check: ['Item price cannot be negative.', 400],

  // --- menu ---
  uniq_menu_category_active_name: ['A category with that name already exists.', 409],
  uniq_menu_item_active_name: ['An item with that name already exists in this category.', 409],
  menu_items_price_check: ['A menu price must be greater than zero.', 400],
  menu_items_name_check: ['A menu item needs a name.', 400],
  menu_categories_name_check: ['A category needs a name.', 400],
  menu_items_category_id_fkey: ['That menu category does not exist.', 400],
  food_order_items_menu_item_id_fkey: ['That menu item does not exist.', 400],

  // --- operations ---
  housekeeping_status_check: ['That is not a valid housekeeping status.', 400],
  housekeeping_time_order_check: [
    'A task cannot finish before it started.', 400,
  ],
  housekeeping_assignee_check: [
    'Assign a housekeeping employee before a task can be InProgress or Completed.', 400,
  ],
  maintenance_status_check: ['That is not a valid maintenance status.', 400],
  maintenance_resolved_check: [
    'A resolved ticket needs a resolved date, and an open one must not have.', 400,
  ],
  employees_status_check: ['That is not a valid employee status.', 400],

  // --- accounts ---
  users_email_key: ['An account with that email already exists.', 409],
  users_role_check: ['That is not a valid role.', 400],
  users_status_check: ['That is not a valid account status.', 400],
}

/**
 * Postgres reports rule violations as five-character SQLSTATE codes.
 * The database is the last line of defence - validators should catch most of
 * this first - but when a constraint DOES fire the client must get a sentence,
 * not a driver message.
 *
 * Note what is NOT used anywhere below: err.detail, err.table, err.column,
 * err.schema, err.query. Those are database internals.
 */
function fromPostgres(err) {
  const named = err.constraint && CONSTRAINT_MESSAGES[err.constraint]
  if (named) return new AppError(named[0], named[1])

  switch (err.code) {
    case '23505': return conflict('That value is already in use.')
    case '23503': return badRequest('A record this refers to does not exist.')
    case '23502': return badRequest('A required field is missing.')
    case '23514': return badRequest('That value breaks a business rule.')
    case '23P01': return conflict('That conflicts with an existing record.')
    case '22P02': return badRequest('Invalid value format.')
    case '22003': return badRequest('That number is out of range.')
    case '40001': return new AppError('Busy - please try again.', 409)
    case '40P01': return new AppError('Busy - please try again.', 409)
    // undefined_table / undefined_column: the code is newer than the
    // database - a migration has not been applied. Say so, instead of the
    // generic 500 that sent people chasing validation errors downstream.
    case '42P01':
    case '42703':
      return new AppError(
        'The database is missing a recent update. Run "npm run migrate" in the backend, then restart the server.',
        500
      )
    case 'ECONNREFUSED':
    case '57P01':
      return new AppError('Database is unavailable.', 503)
    default:
      return null
  }
}

/** Reached only when no route matched. */
export function notFound(req, res) {
  res.status(404).json({
    error: 'Not Found',
    message: `No route for ${req.method} ${req.originalUrl}`,
  })
}

const STATUS_NAMES = {
  400: 'BadRequest',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'NotFound',
  409: 'Conflict',
  413: 'PayloadTooLarge',
  429: 'TooManyRequests',
  503: 'ServiceUnavailable',
}



function fromMulter(err) {
  if (err?.name !== "MulterError") {
    return null;
  }

  switch (err.code) {
    case "LIMIT_FILE_SIZE":
      return badRequest("Logo image must be 2 MB or smaller.");

    case "LIMIT_FILE_COUNT":
      return badRequest("Only one logo image can be uploaded.");

    case "LIMIT_UNEXPECTED_FILE":
      return badRequest("Invalid upload field. Use the 'logo' field.");

    default:
      return badRequest("Invalid logo upload.");
  }
}


/**
 * The error handler. Express recognises it by its FOUR arguments - drop
 * `next` and it silently becomes ordinary middleware that never runs.
 */
export function errorHandler(err, req, res, next) {
  const mapped =
    err instanceof AppError
      ? err
      : fromMulter(err) || fromPostgres(err) || err;
  const statusCode = Number(mapped.statusCode) || 500

  /**
   * 5xx means WE broke: log the real error, with the stack, server-side.
   * 4xx is the caller's mistake - expected, not worth a log line.
   */
  if (statusCode >= 500) {
    console.error(`${req.method} ${req.originalUrl} ->`, err)
  }

  /**
   * WHAT THE CLIENT IS TOLD.
   *
   * A 5xx never carries our message: an unmapped database error, a TypeError,
   * a driver failure - any of them can contain SQL text, file paths, column
   * values or a connection string. The client gets a fixed sentence; the
   * detail stays in the server log where it belongs.
   */
  const isOurs = mapped instanceof AppError
  const isServerError = statusCode >= 500

  res.status(statusCode).json({
    error: STATUS_NAMES[statusCode] ||
      (isServerError ? 'InternalServerError' : 'Error'),

    message: isServerError
      ? 'Something went wrong. Please try again.'
      : isOurs
        ? mapped.message
        : 'Something went wrong. Please try again.',

    ...(
      !isServerError && isOurs && mapped.details
        ? { details: mapped.details }
        : {}
    ),
  })
}
