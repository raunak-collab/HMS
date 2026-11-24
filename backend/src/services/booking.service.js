/**
 * Bookings - the centre of the whole system.
 *
 * A booking is not a row you edit freely. It moves through states, and each
 * move drags the room's status along with it. Every one of those pairs is a
 * transaction: both writes land, or neither does.
 */
import { pool } from "../config/db.js";
import { notFoundError, conflict, badRequest } from "../middleware/error.js";
import { pagination } from "../utils/sql.js";
import {
  assertBookingValid,
  assertTransition,
  assertRoomReadyForCheckIn,
} from "../lib/booking-rules.js";
import { chargesFor, settlementFor } from "../lib/billing.js";

/** Booking plus the guest and room names the UI always needs alongside it. */
const SELECT = `
  b.booking_id,
  ROW_NUMBER() OVER (
    PARTITION BY b.hotel_id
    ORDER BY b.booking_id ASC
  ) AS display_booking_number,
  b.guest_id, b.room_id, b.check_in, b.check_out,
  b.booking_status, b.adults, b.children, b.special_request,
  (b.check_out - b.check_in) AS nights,
  g.full_name AS guest_name, g.phone AS guest_phone,
  r.room_number, r.room_type, r.price_per_night,
  (b.check_out - b.check_in) * r.price_per_night AS room_charge`;

const FROM = `
  FROM bookings b
  JOIN guests g
    ON g.guest_id = b.guest_id
   AND g.hotel_id = b.hotel_id
  JOIN rooms r
    ON r.room_id = b.room_id
   AND r.hotel_id = b.hotel_id`;

const RETURNING = `booking_id, guest_id, room_id, check_in, check_out,
                   booking_status, adults, children, special_request`;

/**
 * DATE columns already arrive as 'YYYY-MM-DD' strings - see the type parser in
 * config/db.js. This stays as a belt-and-braces guard for anything that slips
 * through as a Date, and it uses the LOCAL date parts, never toISOString(),
 * because that conversion is the bug this whole arrangement exists to prevent.
 */
const asDate = (value) => {
  if (typeof value === "string") return value.slice(0, 10);
  if (value instanceof Date) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }
  return String(value);
};

export async function listBookings(query = {}, hotelId) {
  const { limit, offset, page } = pagination(query);

  const { rows } = await pool.query(
    `WITH numbered_bookings AS (
   SELECT
     b.*,
     ROW_NUMBER() OVER (
       PARTITION BY b.hotel_id
       ORDER BY b.booking_id ASC
     ) AS display_booking_number
   FROM bookings b
 )
 SELECT
   b.display_booking_number,
   b.booking_id, b.guest_id, b.room_id, b.check_in, b.check_out,
   b.booking_status, b.adults, b.children, b.special_request,
   (b.check_out - b.check_in) AS nights,
   g.full_name AS guest_name, g.phone AS guest_phone,
   r.room_number, r.room_type, r.price_per_night,
   (b.check_out - b.check_in) * r.price_per_night AS room_charge,
   COUNT(*) OVER () AS total_count
 FROM numbered_bookings b
 JOIN guests g
   ON g.guest_id = b.guest_id
  AND g.hotel_id = b.hotel_id
 JOIN rooms r
   ON r.room_id = b.room_id
  AND r.hotel_id = b.hotel_id
 WHERE b.hotel_id = $1
   AND ($2::text IS NULL OR b.booking_status = $2)
   AND ($3::int IS NULL OR b.guest_id = $3)
   AND ($4::int IS NULL OR b.room_id = $4)
   AND ($5::date IS NULL OR b.check_out > $5)
   AND ($6::date IS NULL OR b.check_in < $6)
 ORDER BY b.check_in DESC, b.booking_id DESC
 LIMIT $7 OFFSET $8`,
    [
      hotelId,
      query.status || null,
      query.guest_id ? Number(query.guest_id) : null,
      query.room_id ? Number(query.room_id) : null,
      query.from || null,
      query.to || null,
      limit,
      offset,
    ],
  );

  const total = rows.length ? Number(rows[0].total_count) : 0;

  return {
    data: rows.map(({ total_count, ...b }) => b),
    meta: { page, limit, total, pages: Math.ceil(total / limit) },
  };
}

/**
 * Bookings for the reservation calendar.
 *
 * A lean, unpaginated read for a room-wise timeline: every NON-CANCELLED
 * booking that overlaps the window [from, to), ordered by room then arrival.
 * The overlap test is the same half-open `[check_in, check_out)` rule as
 * availableRooms() and the exclusion constraint - a stay leaving on `from` or
 * arriving on `to` does not count - so the calendar, the availability search
 * and the database all agree.
 *
 * The window is validated and capped (<= 92 days) so a single call cannot ask
 * for an unbounded range. Cancelled bookings are dropped in SQL, not in the
 * client, so they never occupy a lane or the response.
 */
const CALENDAR_MAX_DAYS = 92;

export async function calendarBookings({ from, to }, hotelId) {
  // from/to are already YYYY-MM-DD strings (validated by the controller).
  if (from >= to) throw badRequest("`from` must be before `to`.");

  const span =
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
    86_400_000;

  if (span > CALENDAR_MAX_DAYS) {
    throw badRequest(
      `The calendar window cannot exceed ${CALENDAR_MAX_DAYS} days.`,
    );
  }

  const { rows } = await pool.query(
    `SELECT b.booking_id, b.room_id, r.room_number,
            b.check_in, b.check_out, b.booking_status,
            g.full_name AS guest_name
       FROM bookings b
       JOIN rooms r
         ON r.room_id = b.room_id
        AND r.hotel_id = b.hotel_id
       JOIN guests g
         ON g.guest_id = b.guest_id
        AND g.hotel_id = b.hotel_id
      WHERE b.hotel_id = $1
        AND b.booking_status <> 'Cancelled'
        AND b.check_out > $2::date   -- overlaps the window...
        AND b.check_in  < $3::date   -- ...on the half-open interval
      ORDER BY r.room_number, b.check_in, b.booking_id`,
    [hotelId, from, to],
  );

  return rows;
}

async function findBooking(
  client,
  bookingId,
  hotelId,
  { forUpdate = false } = {},
) {
  const { rows } = await client.query(
    `SELECT booking_id, guest_id, room_id, check_in, check_out,
            booking_status, adults, children
       FROM bookings
      WHERE booking_id = $1
        AND hotel_id = $2
      ${forUpdate ? "FOR UPDATE" : ""}`,
    [bookingId, hotelId],
  );

  if (!rows[0]) {
    throw notFoundError(`No booking with id ${bookingId}.`);
  }

  return rows[0];
}

/**
 * The full picture of one stay: the booking, what it costs, what has been
 * paid, what is still owed.
 *
 * Every money figure comes from lib/billing.js. This used to compute its own,
 * which is how three parts of the system ended up with three definitions of
 * "balance".
 */
export async function getBooking(bookingId, hotelId) {
  const client = await pool.connect();

  try {
    const { rows } = await client.query(
      `WITH numbered_bookings AS (
   SELECT
     b.*,
     ROW_NUMBER() OVER (
       PARTITION BY b.hotel_id
       ORDER BY b.booking_id ASC
     ) AS display_booking_number
   FROM bookings b
 )
 SELECT
   b.display_booking_number,
   b.booking_id, b.guest_id, b.room_id, b.check_in, b.check_out,
   b.booking_status, b.adults, b.children, b.special_request,
   (b.check_out - b.check_in) AS nights,
   g.full_name AS guest_name, g.phone AS guest_phone,
   r.room_number, r.room_type, r.price_per_night,
   (b.check_out - b.check_in) * r.price_per_night AS room_charge
 FROM numbered_bookings b
 JOIN guests g
   ON g.guest_id = b.guest_id
  AND g.hotel_id = b.hotel_id
 JOIN rooms r
   ON r.room_id = b.room_id
  AND r.hotel_id = b.hotel_id
 WHERE b.booking_id = $1
   AND b.hotel_id = $2`,
      [bookingId, hotelId],
    );

    if (!rows[0]) {
      throw notFoundError(`No booking with id ${bookingId}.`);
    }

    const [charges, money, payments, invoice, food] = await Promise.all([
      chargesFor(client, bookingId, hotelId),
      settlementFor(client, bookingId, hotelId),
      client.query(
        `SELECT payment_id, amount, payment_method, payment_status,
                transaction_id, paid_at, status_changed_at, status_reason
           FROM payments
          WHERE booking_id = $1
            AND hotel_id = $2
          ORDER BY paid_at, payment_id`,
        [bookingId, hotelId],
      ),
      client.query(
        `SELECT invoice_id, subtotal, gst, gst_percent, discount, grand_total,
                generated_at
           FROM invoices
          WHERE booking_id = $1
            AND hotel_id = $2`,
        [bookingId, hotelId],
      ),
      client.query(
        `SELECT order_id, order_time, total_amount, status
           FROM food_orders
          WHERE booking_id = $1
            AND hotel_id = $2
          ORDER BY order_time`,
        [bookingId, hotelId],
      ),
    ]);

    const invoiceRow = invoice.rows[0] ?? null;

    // The invoice is stamped at the moment it is raised (see invoice.service.js
    // and lib/billing.js) and deliberately never rewritten afterwards. But
    // what the stay actually adds up to NOW - a food order placed since, an
    // early checkout that shortened the stay, a food order cancelled after
    // the fact - can drift away from that frozen number. invoice_stale
    // compares the two directly (live subtotal vs the invoice's stamped
    // subtotal) rather than guessing at every possible cause of drift, so it
    // catches all of them the same way. The Money panel's "Room" and "Food
    // and extras" lines are always live; this flag is what tells the UI they
    // no longer agree with the Subtotal/GST/Total below.
    const invoiceIsStale = invoiceRow
      ? Number(charges.subtotal) !== Number(invoiceRow.subtotal)
      : false;

    return {
      ...rows[0],
      food_total: charges.food_total,
      payable: money.payable,
      paid: money.paid,
      refunded: money.refunded,
      balance: money.balance,
      invoice: invoiceRow,
      invoice_stale: invoiceIsStale,
      payments: payments.rows,
      food_orders: food.rows,
    };
  } finally {
    client.release();
  }
}

/**
 * Create a booking.
 *
 * Notice what is NOT here: any check for a clashing booking. We could SELECT
 * first, but between that SELECT and our INSERT another receptionist can slip
 * in - the classic check-then-act race. The EXCLUDE constraint on the table
 * makes the database itself refuse the second one, atomically, and the error
 * middleware turns SQLSTATE 23P01 into "Room is already booked for the
 * selected dates."
 *
 * The rule: let the database enforce truth, and make the refusal readable.
 *
 * A NEW booking cannot start in the past - so this check lives here, in
 * createBooking, and nowhere shared with updateBooking. updateBooking already
 * only ever touches a still-Confirmed booking (see below), so a stay that has
 * already run its course cannot be reached through it either way, but the
 * point stands regardless: rejecting a past check_in is a rule about what a
 * NEW reservation may say, not a fact that must hold of every row forever -
 * a historical booking's own check_in is never re-validated by this call.
 * CURRENT_DATE (the database's own clock) is used rather than the API
 * server's, for the same reason the calendar queries elsewhere use it.
 */
export async function createBooking(data, hotelId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const { rows: dateCheck } = await client.query(
      `SELECT $1::date < CURRENT_DATE AS is_past`,
      [data.check_in],
    );

    if (dateCheck[0].is_past) {
      throw badRequest("check_in cannot be before today.");
    }

    await assertBookingValid(client, data, { hotelId });

    const { rows } = await client.query(
      `INSERT INTO bookings
         (hotel_id, guest_id, room_id, check_in, check_out,
          adults, children, special_request)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING ${RETURNING}`,
      [
        hotelId,
        data.guest_id,
        data.room_id,
        data.check_in,
        data.check_out,
        data.adults,
        data.children,
        data.special_request,
      ],
    );

    // A booking starting today reserves the room now. A booking for next month
    // changes nothing today - availability is a question about this table, not
    // about rooms.status.
    await client.query(
      `UPDATE rooms
          SET status = 'Reserved'
        WHERE room_id = $1
          AND hotel_id = $3
          AND status = 'Available'
          AND $2::date = CURRENT_DATE`,
      [data.room_id, data.check_in, hotelId],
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
 * Change dates, guests or room - and run EVERY rule creation runs.
 *
 * The old version validated nothing. It is now the same call, against the
 * merged result of what exists plus what was sent, so a partial update cannot
 * smuggle an invalid combination past a rule that only looked at one field.
 */
export async function updateBooking(bookingId, data, hotelId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const existing = await findBooking(client, bookingId, hotelId, {
      forUpdate: true,
    });

    if (existing.booking_status !== "Confirmed") {
      throw conflict(
        `Only a Confirmed booking can be changed; this one is ${existing.booking_status}.`,
      );
    }

    /**
     * Merge first, validate second. Validating only the supplied fields is how
     * "children: 3" passes on its own and then puts five people in a room for
     * two - each field legal, the combination not.
     */
    const merged = {
      guest_id: data.guest_id ?? existing.guest_id,
      room_id: data.room_id ?? existing.room_id,
      check_in: data.check_in ?? asDate(existing.check_in),
      check_out: data.check_out ?? asDate(existing.check_out),
      adults: data.adults ?? existing.adults,
      children: data.children ?? existing.children,
      special_request:
        data.special_request !== undefined
          ? data.special_request
          : existing.special_request,
    };

    await assertBookingValid(client, merged, {
      bookingId,
      hotelId,
    });

    /**
     * Every column is written, from the merged object. A dynamically built SET
     * clause would update only what was sent - which is fine until you realise
     * the validation above ran against the merged values, so the row must end
     * up matching exactly what was validated. One shape, no gap.
     */
    const { rows } = await client.query(
      `UPDATE bookings
          SET guest_id = $2, room_id = $3, check_in = $4, check_out = $5,
              adults = $6, children = $7, special_request = $8
        WHERE booking_id = $1
          AND hotel_id = $9
        RETURNING ${RETURNING}`,
      [
        bookingId,
        merged.guest_id,
        merged.room_id,
        merged.check_in,
        merged.check_out,
        merged.adults,
        merged.children,
        merged.special_request,
        hotelId,
      ],
    );

    // Moving to a different room frees the old one if it was only held.
    if (merged.room_id !== existing.room_id) {
      await client.query(
        `UPDATE rooms
            SET status = 'Available'
          WHERE room_id = $1
            AND hotel_id = $2
            AND status = 'Reserved'
            AND NOT EXISTS (
              SELECT 1
                FROM bookings
               WHERE room_id = $1
                 AND hotel_id = $2
                 AND check_in = CURRENT_DATE
                 AND booking_status = 'Confirmed'
            )`,
        [existing.room_id, hotelId],
      );
    }

    await client.query(
      `UPDATE rooms
          SET status = 'Reserved'
        WHERE room_id = $1
          AND hotel_id = $3
          AND status = 'Available'
          AND $2::date = CURRENT_DATE`,
      [merged.room_id, merged.check_in, hotelId],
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
 * The state machine. Every transition is validated, then the room is moved to
 * match - both inside one transaction, so "booking updated but room not
 * updated" is not a state the database can be left in.
 */
async function transition(bookingId, to, hotelId, mutate) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const booking = await findBooking(client, bookingId, hotelId, {
      forUpdate: true,
    });

    assertTransition(booking.booking_status, to);

    // The guard runs BEFORE the write, so a refusal rolls back nothing.
    if (mutate) await mutate(client, booking, hotelId);

    const { rows } = await client.query(
      `UPDATE bookings
          SET booking_status = $2
        WHERE booking_id = $1
          AND hotel_id = $3
        RETURNING ${RETURNING}`,
      [bookingId, to, hotelId],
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

/** Guest arrives: booking CheckedIn, room Occupied. */
export async function checkIn(bookingId, hotelId) {
  return transition(
    bookingId,
    "CheckedIn",
    hotelId,
    async (client, booking, hotelId) => {
      const { rows } = await client.query(
        `SELECT CURRENT_DATE < $1::date AS too_early,
                CURRENT_DATE >= $2::date AS already_over`,
        [booking.check_in, booking.check_out],
      );

      if (rows[0].too_early) {
        throw badRequest(
          `This booking starts on ${asDate(booking.check_in)}; ` +
            `it cannot be checked in yet.`,
        );
      }

      if (rows[0].already_over) {
        throw conflict(
          `This booking ended on ${asDate(booking.check_out)}. ` +
            `Create a new booking instead of checking in against an expired one.`,
        );
      }

      // Maintenance, an unfinished clean, or another guest still in the room.
      await assertRoomReadyForCheckIn(
        client,
        booking.room_id,
        booking.booking_id,
        hotelId,
      );

      await client.query(
        `UPDATE rooms
            SET status = 'Occupied'
          WHERE room_id = $1
            AND hotel_id = $2`,
        [booking.room_id, hotelId],
      );
    },
  );
}

/**
 * Guest leaves: booking CheckedOut, room Cleaning, and a housekeeping task
 * appears. The task is the point - a room nobody was told to clean is a room
 * that gets sold dirty. The room does NOT go straight to Available.
 *
 * Payments and the invoice are untouched: the stay is over, the money is
 * history, and history is not edited.
 *
 * EARLY CHECKOUT releases the unused nights. Availability (`availableRooms`,
 * the calendar, and the exclusion constraint itself) all key off
 * `check_out` - not room.status - so a booking originally for five nights
 * that ends after two must have its `check_out` brought in to match, or
 * those three unused nights stay invisibly "booked" and cannot be resold
 * even once the room is cleaned and ready. Only ever shrinks the stay
 * (never extends it), and never touches a stay that already ran its full
 * course or one that has not started - CURRENT_DATE must fall at or after
 * check_in and strictly before the original check_out. History is
 * preserved: this updates the same row to reflect what actually happened,
 * exactly as booking_status already does at every other transition, and
 * check_in and every other field are untouched.
 *
 * released_on = CURRENT_DATE records the day the room was handed back, and
 * is what availability and the double-booking guard (migration 019) use as
 * the end of the blocked range. It is needed because of the same-day case:
 * a guest who checks in and out on the same day is still billed one night,
 * so check_out cannot move below check_in + 1 (bookings_dates_check) - but
 * the room is free again from today, and must be sellable for tonight once
 * it has been cleaned. For any stay that has run at least one night,
 * check_out and released_on are both exactly CURRENT_DATE.
 */
export async function checkOut(bookingId, hotelId) {
  return transition(
    bookingId,
    "CheckedOut",
    hotelId,
    async (client, booking, hotelId) => {
      await client.query(
        `UPDATE bookings
            SET check_out   = GREATEST(CURRENT_DATE, check_in + 1),
                released_on = CURRENT_DATE
          WHERE booking_id = $1
            AND hotel_id = $2
            AND CURRENT_DATE >= check_in
            AND CURRENT_DATE < check_out`,
        [booking.booking_id, hotelId],
      );

      await client.query(
        `UPDATE rooms
            SET status = 'Cleaning'
          WHERE room_id = $1
            AND hotel_id = $2`,
        [booking.room_id, hotelId],
      );

      // One open task per departure, not one per click.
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
          booking.room_id,
          `Departure clean for booking #${booking.booking_id}`,
        ],
      );
    },
  );
}

/** Cancel: the room goes back on sale immediately if it was only Reserved. */
export async function cancelBooking(bookingId, hotelId) {
  return transition(
    bookingId,
    "Cancelled",
    hotelId,
    async (client, booking, hotelId) => {
      await client.query(
        `UPDATE rooms
            SET status = 'Available'
          WHERE room_id = $1
            AND hotel_id = $3
            AND status = 'Reserved'
            AND NOT EXISTS (
              SELECT 1
                FROM bookings
               WHERE room_id = $1
                 AND hotel_id = $3
                 AND booking_id <> $2
                 AND check_in = CURRENT_DATE
                 AND booking_status = 'Confirmed'
            )`,
        [booking.room_id, booking.booking_id, hotelId],
      );
    },
  );
}

/**
 * Today's arrivals and departures - the receptionist's morning screen.
 *
 * CURRENT_DATE is the DATABASE's today. The API server's clock and timezone
 * are not the record of truth, and a container running in UTC would otherwise
 * disagree with the front desk standing in India by five and a half hours.
 */
export async function todayMovements(hotelId) {
  const [arrivals, departures] = await Promise.all([
    pool.query(
     `WITH numbered_bookings AS (
   SELECT
     b.*,
     ROW_NUMBER() OVER (
       PARTITION BY b.hotel_id
       ORDER BY b.booking_id ASC
     ) AS display_booking_number
   FROM bookings b
 )
 SELECT
   b.display_booking_number,
   b.booking_id, b.guest_id, b.room_id, b.check_in, b.check_out,
   b.booking_status, b.adults, b.children, b.special_request,
   (b.check_out - b.check_in) AS nights,
   g.full_name AS guest_name, g.phone AS guest_phone,
   r.room_number, r.room_type, r.price_per_night,
   (b.check_out - b.check_in) * r.price_per_night AS room_charge
 FROM numbered_bookings b
 JOIN guests g
   ON g.guest_id = b.guest_id
  AND g.hotel_id = b.hotel_id
 JOIN rooms r
   ON r.room_id = b.room_id
  AND r.hotel_id = b.hotel_id
 WHERE b.hotel_id = $1
   AND b.check_in = CURRENT_DATE
   AND b.booking_status = 'Confirmed'
 ORDER BY r.room_number`,
      [hotelId],
    ),
    pool.query(
     `WITH numbered_bookings AS (
   SELECT
     b.*,
     ROW_NUMBER() OVER (
       PARTITION BY b.hotel_id
       ORDER BY b.booking_id ASC
     ) AS display_booking_number
   FROM bookings b
 )
 SELECT
   b.display_booking_number,
   b.booking_id, b.guest_id, b.room_id, b.check_in, b.check_out,
   b.booking_status, b.adults, b.children, b.special_request,
   (b.check_out - b.check_in) AS nights,
   g.full_name AS guest_name, g.phone AS guest_phone,
   r.room_number, r.room_type, r.price_per_night,
   (b.check_out - b.check_in) * r.price_per_night AS room_charge
 FROM numbered_bookings b
 JOIN guests g
   ON g.guest_id = b.guest_id
  AND g.hotel_id = b.hotel_id
 JOIN rooms r
   ON r.room_id = b.room_id
  AND r.hotel_id = b.hotel_id
 WHERE b.hotel_id = $1
  AND b.check_out = CURRENT_DATE
  AND b.booking_status = 'CheckedIn'
ORDER BY r.room_number`,
      [hotelId],
    ),
  ]);

  return { arrivals: arrivals.rows, departures: departures.rows };
}
