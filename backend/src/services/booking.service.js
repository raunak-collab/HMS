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
import { randomUUID } from "node:crypto";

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
  COALESCE(
  (b.pricing_override_snapshot->>'final_room_total')::numeric,
  (b.rate_plan_snapshot->>'room_total')::numeric,
  (b.check_out - b.check_in) * r.price_per_night
  ) AS room_charge
`;

const FROM = `
  FROM bookings b
  JOIN guests g
    ON g.guest_id = b.guest_id
   AND g.hotel_id = b.hotel_id
  JOIN rooms r
    ON r.room_id = b.room_id
   AND r.hotel_id = b.hotel_id`;


const RETURNING = `
  booking_id, guest_id, room_id, check_in, check_out,
  booking_status, adults, children, special_request, source,
  rate_plan_id, rate_plan_snapshot, pricing_override_snapshot
`;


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

/** Escape LIKE wildcards so a search for "50%" means 50%, not "50 then anything". */
const likeEscape = (text) => text.replace(/[\\%_]/g, "\\$&");

/**
 * "BKG-012", "bkg012" and "12" all mean booking number 12. Anything else is not
 * a booking number, and the booking-number clause simply matches nothing.
 */
function bookingNumberFrom(search) {
  const m = /^(?:bkg-?)?0*(\d{1,15})$/i.exec(search);
  return m ? Number(m[1]) : null;
}

/**
 * Digits of a phone-looking search, so "98765 43210" finds "+91-9876543210".
 * Only used when the search is made of phone characters and has 3+ digits;
 * a name search never turns into a phone search.
 */
function phoneDigitsFrom(search) {
  if (!/^[\d\s+\-()]+$/.test(search)) return null;
  const digits = search.replace(/\D/g, "");
  return digits.length >= 3 ? digits : null;
}

/**
 * Reservations list with search and filters.
 *
 * `query` must already have been through validateBookingListQuery - every
 * value reaches Postgres as a bound parameter, never as SQL text.
 *
 * display_booking_number is numbered in the CTE BEFORE any filter runs, so
 * "BKG-012" is the same booking whatever the search or filter is. Filtering
 * the numbered rows (not numbering the filtered rows) is what keeps that true.
 */

export async function listBookings(query = {}, hotelId, rawPaging = {}) {
  const { limit, offset, page } = pagination(rawPaging);

  const search = query.search ?? null;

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
   b.booking_id, b.reservation_group_id,
b.guest_id, b.room_id, b.check_in, b.check_out,
   b.booking_status, b.adults, b.children, b.special_request,
   COALESCE(rg.source, b.source, 'Other') AS source,
   b.created_at,
   (b.check_out - b.check_in) AS nights,
   g.full_name AS guest_name, g.phone AS guest_phone, g.email AS guest_email,
   r.room_number, r.room_type, r.price_per_night,
   COALESCE(
  (b.pricing_override_snapshot->>'final_room_total')::numeric,
  (b.rate_plan_snapshot->>'room_total')::numeric,
  (b.check_out - b.check_in) * r.price_per_night
) AS room_charge,
   COUNT(*) OVER () AS total_count
 FROM numbered_bookings b
 JOIN guests g
   ON g.guest_id = b.guest_id
  AND g.hotel_id = b.hotel_id
 JOIN rooms r
   ON r.room_id = b.room_id
  AND r.hotel_id = b.hotel_id
 LEFT JOIN reservation_groups rg
   ON rg.reservation_group_id = b.reservation_group_id
  AND rg.hotel_id = b.hotel_id
 WHERE b.hotel_id = $1
   AND ($2::text IS NULL OR b.booking_status = $2)
   AND ($3::int IS NULL OR b.guest_id = $3)
   AND ($4::int IS NULL OR b.room_id = $4)
   AND ($5::date IS NULL OR b.check_out > $5)
   AND ($6::date IS NULL OR b.check_in < $6)
   AND ($7::date IS NULL OR b.check_in >= $7)
   AND ($8::date IS NULL OR b.check_in <= $8)
   AND ($9::date IS NULL OR b.check_out >= $9)
   AND ($10::date IS NULL OR b.check_out <= $10)
   AND ($11::date IS NULL OR b.created_at::date >= $11)
   AND ($12::date IS NULL OR b.created_at::date <= $12)
   AND ($13::text IS NULL OR COALESCE(rg.source, b.source, 'Other') = $13)
   AND (
        $14::text IS NULL
     OR g.full_name ILIKE $14
     OR g.phone ILIKE $14
     OR r.room_number ILIKE $14
     OR ($15::bigint IS NOT NULL AND b.display_booking_number = $15::bigint)
     OR ($16::text IS NOT NULL
         AND regexp_replace(g.phone, '\\D', '', 'g') LIKE $16)
   )
 ORDER BY b.check_in DESC, b.booking_id DESC
 LIMIT $17 OFFSET $18`,
    [
      hotelId,
      query.status ?? null,
      query.guest_id ?? null,
      query.room_id ?? null,
      query.from ?? null,
      query.to ?? null,
      query.arrival_from ?? null,
      query.arrival_to ?? null,
      query.departure_from ?? null,
      query.departure_to ?? null,
      query.reserved_from ?? null,
      query.reserved_to ?? null,
      query.source ?? null,
      search ? `%${likeEscape(search)}%` : null,
      search ? bookingNumberFrom(search) : null,
      search && phoneDigitsFrom(search)
        ? `%${phoneDigitsFrom(search)}%`
        : null,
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
 * Every stay occupying a room category on one night - what the Room Matrix's
 * "booked" number is counting, as a list.
 *
 * The overlap rule is the calendar's own (check_in <= date < check_out,
 * cancelled excluded), so the list and the number it opens from agree. The
 * category match mirrors the matrix, which files a room with no type under
 * "Other". room_type is optional: leave it out for the whole hotel.
 */
export async function occupancyForDate({ date, roomType }, hotelId) {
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
   b.booking_id, b.reservation_group_id,
b.guest_id, b.room_id, b.check_in, b.check_out,
   b.booking_status, b.adults, b.children, b.special_request, b.created_at,
   (b.check_out - b.check_in) AS nights,
   g.full_name AS guest_name, g.phone AS guest_phone, g.email AS guest_email,
   r.room_number, r.room_type
 FROM numbered_bookings b
 JOIN guests g
   ON g.guest_id = b.guest_id
  AND g.hotel_id = b.hotel_id
 JOIN rooms r
   ON r.room_id = b.room_id
  AND r.hotel_id = b.hotel_id
 WHERE b.hotel_id = $1
   AND b.booking_status <> 'Cancelled'
   AND b.check_in <= $2::date
   AND COALESCE(b.released_on, b.check_out) > $2::date
   AND ($3::text IS NULL
        OR COALESCE(NULLIF(r.room_type, ''), 'Other') = $3)
 ORDER BY r.room_number, b.booking_id`,
    [hotelId, date, roomType],
  );

  return { date, room_type: roomType, count: rows.length, data: rows };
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
            COALESCE(rg.source, b.source, 'Other') AS source,
            g.full_name AS guest_name
       FROM bookings b
       JOIN rooms r
         ON r.room_id = b.room_id
        AND r.hotel_id = b.hotel_id
       JOIN guests g
         ON g.guest_id = b.guest_id
        AND g.hotel_id = b.hotel_id
       LEFT JOIN reservation_groups rg
         ON rg.reservation_group_id = b.reservation_group_id
        AND rg.hotel_id = b.hotel_id
      WHERE b.hotel_id = $1
        AND b.booking_status <> 'Cancelled'
        AND COALESCE(b.released_on, b.check_out) > $2::date   -- overlaps the window...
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
  { forUpdate = false } = {}
) {
  const { rows } = await client.query(
    `SELECT booking_id, guest_id, room_id, check_in, check_out,
            booking_status, adults, children, special_request,
            rate_plan_id, rate_plan_snapshot,
            pricing_override_snapshot
       FROM bookings
      WHERE booking_id = $1
        AND hotel_id = $2
      ${forUpdate ? "FOR UPDATE" : ""}`,
    [bookingId, hotelId]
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
   b.rate_plan_id,
   b.rate_plan_snapshot,
   b.pricing_override_snapshot,
   b.booking_id, b.reservation_group_id,
b.guest_id, b.room_id, b.check_in, b.check_out,
   b.booking_status, b.adults, b.children, b.special_request,
   COALESCE(rg.source, b.source, 'Other') AS source,
   b.created_at,
   (b.check_out - b.check_in) AS nights,
   g.full_name AS guest_name, g.phone AS guest_phone, g.email AS guest_email,
   r.room_number, r.room_type, r.price_per_night,
   COALESCE(
  (b.pricing_override_snapshot->>'final_room_total')::numeric,
  (b.rate_plan_snapshot->>'room_total')::numeric,
  (b.check_out - b.check_in) * r.price_per_night
) AS room_charge
 FROM numbered_bookings b
 JOIN guests g
   ON g.guest_id = b.guest_id
  AND g.hotel_id = b.hotel_id
 JOIN rooms r
   ON r.room_id = b.room_id
  AND r.hotel_id = b.hotel_id
 LEFT JOIN reservation_groups rg
   ON rg.reservation_group_id = b.reservation_group_id
  AND rg.hotel_id = b.hotel_id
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
    let invoiceIsStale = false;

    if (invoiceRow) {
      const { rows: staleCheck } = await client.query(
        `SELECT $1::numeric <> $2::numeric AS is_stale`,
        [charges.subtotal, invoiceRow.subtotal]
      );

      invoiceIsStale = staleCheck[0].is_stale;
    }


    // Fetch the complete reservation group, if this booking belongs to one.
    // Each child booking remains independently billed and managed.
    let reservationGroup = null;

    if (rows[0].reservation_group_id) {
      const groupId = rows[0].reservation_group_id;

      const { rows: groupRows } = await client.query(
        `SELECT
           reservation_group_id,
           group_reference,
           guest_id,
           check_in,
           check_out,
           source,
           created_at
         FROM reservation_groups
         WHERE reservation_group_id = $1
           AND hotel_id = $2`,
        [groupId, hotelId]
      );

      if (groupRows[0]) {
        const { rows: siblingRows } = await client.query(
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
             b.booking_id,
             b.display_booking_number,
             b.reservation_group_id,
             b.guest_id,
             b.room_id,
             b.check_in,
             b.check_out,
             b.booking_status,
             b.adults,
             b.children,
             b.special_request,
             b.rate_plan_id,
             b.rate_plan_snapshot,
             b.pricing_override_snapshot,
             b.created_at,
             (b.check_out - b.check_in) AS nights,
             g.full_name AS guest_name,
             r.room_number,
             r.room_type,
             COALESCE(
               (b.pricing_override_snapshot->>'final_room_total')::numeric,
               (b.rate_plan_snapshot->>'room_total')::numeric,
               (b.check_out - b.check_in) * r.price_per_night
             ) AS room_charge,
             SUM(
               COALESCE(
                 (b.pricing_override_snapshot->>'final_room_total')::numeric,
                 (b.rate_plan_snapshot->>'room_total')::numeric,
                 (b.check_out - b.check_in) * r.price_per_night
               )
             ) OVER () AS group_room_total
           FROM numbered_bookings b
           JOIN guests g
             ON g.guest_id = b.guest_id
            AND g.hotel_id = b.hotel_id
           JOIN rooms r
             ON r.room_id = b.room_id
            AND r.hotel_id = b.hotel_id
           WHERE b.hotel_id = $1
             AND b.reservation_group_id = $2
           ORDER BY r.room_number, b.booking_id`,
          [hotelId, groupId]
        );

        // Every child booking has its own settlement.
        // Use the central billing helper; never calculate balances here.
        const groupBookings = [];

        for (const sibling of siblingRows) {
          const settlement = await settlementFor(
            client,
            sibling.booking_id,
            hotelId
          );

          groupBookings.push({
            ...sibling,
            payable: settlement.payable,
            paid: settlement.paid,
            refunded: settlement.refunded,
            balance: settlement.balance,
            settled: settlement.settled,
          });
        }

        reservationGroup = {
          ...groupRows[0],
          room_count: groupBookings.length,
          group_room_total:
            siblingRows[0]?.group_room_total ?? "0",
          bookings: groupBookings,
        };
      }
    }


    return {
      ...rows[0],
      reservation_group: reservationGroup,
      food_total: charges.food_total,
      additional_total: charges.additional_total,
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
 * Build an immutable pricing snapshot for a booking.
 * All prices and totals are calculated by PostgreSQL (NUMERIC), not JS floats.
 */
async function buildRatePlanSnapshot(client, data, hotelId, { requirePublic = false } = {}) {
  if (!data.rate_plan_id) return null;

  const { rows: plans } = await client.query(
    `SELECT rate_plan_id, name, code, room_type, meal_plan,
          cancellation_type, cancellation_hours,
          base_rate, min_stay, max_stay
     FROM rate_plans
    WHERE rate_plan_id = $1
      AND hotel_id = $2
      AND is_active = TRUE
      AND ($3::boolean = FALSE OR is_public = TRUE)
    FOR SHARE`,
    [data.rate_plan_id, hotelId, requirePublic]
  );
  const plan = plans[0];

  if (!plan) {
    throw badRequest("Selected rate plan is unavailable or inactive.");
  }

  const { rows: rooms } = await client.query(
    `SELECT room_type
       FROM rooms
      WHERE room_id = $1
        AND hotel_id = $2`,
    [data.room_id, hotelId],
  );

  if (!rooms[0]) {
    throw badRequest("Selected room was not found.");
  }

  if (rooms[0].room_type !== plan.room_type) {
    throw badRequest(
      "Selected rate plan does not belong to this room type.",
    );
  }

  const nights =
    (Date.parse(`${data.check_out}T00:00:00Z`) -
      Date.parse(`${data.check_in}T00:00:00Z`)) /
    86_400_000;

  if (nights < Number(plan.min_stay)) {
    throw badRequest(
      `This rate plan requires a minimum stay of ${plan.min_stay} night(s).`,
    );
  }

  if (
    plan.max_stay !== null &&
    nights > Number(plan.max_stay)
  ) {
    throw badRequest(
      `This rate plan allows a maximum stay of ${plan.max_stay} night(s).`,
    );
  }

  const { rows: pricingRows } = await client.query(
    `WITH nightly AS (
       SELECT
         dates.stay_date::date AS stay_date,
         COALESCE(daily.rate, $4::numeric) AS rate
       FROM generate_series(
         $2::date,
         $3::date - 1,
         INTERVAL '1 day'
       ) AS dates(stay_date)
       LEFT JOIN rate_plan_daily_rates daily
         ON daily.hotel_id = $1
        AND daily.rate_plan_id = $5
        AND daily.stay_date = dates.stay_date::date
     )
     SELECT
       COALESCE(
         jsonb_agg(
           jsonb_build_object(
             'stay_date', to_char(stay_date, 'YYYY-MM-DD'),
             'rate', rate::text
           )
           ORDER BY stay_date
         ),
         '[]'::jsonb
       ) AS nightly_rates,
       COALESCE(SUM(rate), 0)::text AS room_total
     FROM nightly`,
    [
      hotelId,
      data.check_in,
      data.check_out,
      plan.base_rate,
      plan.rate_plan_id,
    ],
  );

  const pricing = pricingRows[0];

  return {
    rate_plan_id: plan.rate_plan_id,
    name: plan.name,
    code: plan.code,
    room_type: plan.room_type,
    meal_plan: plan.meal_plan,
    cancellation_type: plan.cancellation_type,
    cancellation_hours: plan.cancellation_hours,
    min_stay: plan.min_stay,
    max_stay: plan.max_stay,
    nightly_rates: pricing.nightly_rates,
    room_total: pricing.room_total,
    currency: "hotel_default",
  };
}


/**
 * Build a custom pricing snapshot.
 * All monetary calculations happen in PostgreSQL NUMERIC.
 */
async function buildPricingOverrideSnapshot(
  client,
  data,
  ratePlanSnapshot,
  hotelId,
  override
) {

  // For a new booking there is no booking row yet.
  // Calculate the original amount directly from the room and stay.
  const { rows: originalRows } = await client.query(
    `SELECT
       ( $2::date - $1::date ) * price_per_night AS original_room_total
     FROM rooms
     WHERE room_id = $3
       AND hotel_id = $4`,
    [
      data.check_in,
      data.check_out,
      data.room_id,
      hotelId,
    ]
  );

  if (!originalRows[0]) {
    throw badRequest("Selected room was not found.");
  }

  const originalRoomTotal = ratePlanSnapshot?.room_total ??
    String(originalRows[0].original_room_total);

  let grossExpression;
  let grossParams;

  if (override.pricing_mode === "Nightly") {
    const { rows } = await client.query(
      `WITH supplied AS (
         SELECT stay_date::date, rate::numeric
         FROM jsonb_to_recordset($1::jsonb)
           AS x(stay_date text, rate numeric)
       ),
       expected AS (
         SELECT d::date AS stay_date
         FROM generate_series(
           $2::date,
           $3::date - 1,
           INTERVAL '1 day'
         ) d
       )
       SELECT
         COUNT(*) AS supplied_count,
         COUNT(DISTINCT stay_date) AS distinct_count,
         COUNT(*) FILTER (
           WHERE EXISTS (
             SELECT 1 FROM expected e
             WHERE e.stay_date = supplied.stay_date
           )
         ) AS matching_count,
         COALESCE(SUM(rate), 0)::text AS gross_total
       FROM supplied`,
      [
        JSON.stringify(override.nightly_rates),
        data.check_in,
        data.check_out,
      ]
    );

    const expectedNights =
      (Date.parse(`${data.check_out}T00:00:00Z`) -
        Date.parse(`${data.check_in}T00:00:00Z`)) / 86400000;

    if (
      Number(rows[0].supplied_count) !== expectedNights ||
      Number(rows[0].distinct_count) !== expectedNights ||
      Number(rows[0].matching_count) !== expectedNights
    ) {
      throw badRequest(
        "Nightly pricing must contain exactly one rate for every booking night."
      );
    }

    grossExpression = "$1::numeric";
    grossParams = [rows[0].gross_total];
  } else {
    grossExpression = "$1::numeric";
    grossParams = [override.custom_room_total];
  }

  const { rows: calculationRows } = await client.query(
    `WITH pricing AS (
       SELECT
         $1::numeric AS gross,
         $2::text AS discount_type,
         $3::numeric AS discount_value
     ),
     calculated AS (
       SELECT
         gross,
         CASE
           WHEN discount_type = 'Percentage'
             THEN ROUND(gross * discount_value / 100, 2)
           WHEN discount_type = 'Fixed'
             THEN discount_value
           ELSE 0::numeric
         END AS discount_amount
       FROM pricing
     )
     SELECT
       gross::text,
       discount_amount::text,
       (gross - discount_amount)::text AS final_room_total,
       (discount_amount > gross) AS discount_exceeds_total
     FROM calculated`,
    [
      grossParams[0],
      override.discount_type ?? null,
      override.discount_value ?? null,
    ]
  );

  const calculation = calculationRows[0];

  if (calculation.discount_exceeds_total) {
    throw badRequest(
      "Discount cannot exceed the custom room amount."
    );
  }

  return {
    pricing_mode: override.pricing_mode,
    original_room_total: originalRoomTotal,
    custom_room_total:
      override.pricing_mode === "FullStay"
        ? override.custom_room_total
        : calculation.gross,
    nightly_rates:
      override.pricing_mode === "Nightly"
        ? override.nightly_rates
        : null,
    discount_type: override.discount_type ?? null,
    discount_value: override.discount_value ?? null,
    discount_amount: calculation.discount_amount,
    final_room_total: calculation.final_room_total,
    reason: override.reason,
  };
}


/** Write pricing changes to the booking-level audit history. */
async function recordPricingAudit(
  client,
  bookingId,
  action,
  previousData,
  newData,
  reason,
  actorId
) {
  await client.query(
    `INSERT INTO booking_pricing_audit
       (booking_id, action, previous_data, new_data, reason, changed_by)
     SELECT $1, $2, $3::jsonb, $4::jsonb, $5, $6
     WHERE EXISTS (
       SELECT 1
       FROM bookings
       WHERE booking_id = $1
     )`,
    [
      bookingId,
      action,
      previousData ? JSON.stringify(previousData) : null,
      newData ? JSON.stringify(newData) : null,
      reason,
      actorId ?? null,
    ]
  );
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



export async function createBooking(data, hotelId, actorId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const { rows: dateCheck } = await client.query(
      `SELECT $1::date < CURRENT_DATE AS is_past`,
      [data.check_in]
    );

    if (dateCheck[0].is_past) {
      throw badRequest("check_in cannot be before today.");
    }

    // Existing guest, room, capacity and maintenance validations.
    await assertBookingValid(client, data, { hotelId });

    // Freeze selected rate plan terms.
    const ratePlanSnapshot = await buildRatePlanSnapshot(
      client,
      data,
      hotelId
    );

    const pricingOverrideSnapshot = data.pricing_override
      ? await buildPricingOverrideSnapshot(
        client,
        data,
        ratePlanSnapshot,
        hotelId,
        data.pricing_override
      )
      : null;

    const { rows } = await client.query(
      `INSERT INTO bookings
         (hotel_id, guest_id, room_id, check_in, check_out,
          adults, children, special_request, source,
          rate_plan_id, rate_plan_snapshot,
          pricing_override_snapshot, reservation_group_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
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
        data.source,
        ratePlanSnapshot?.rate_plan_id ?? null,
        ratePlanSnapshot,
        pricingOverrideSnapshot,
        null, // Legacy single-room booking has no reservation group.
      ]
    );

    const booking = rows[0];

    if (pricingOverrideSnapshot) {
      await recordPricingAudit(
        client,
        booking.booking_id,
        "RateOverride",
        null,
        pricingOverrideSnapshot,
        data.pricing_override.reason,
        actorId
      );

      if (Number(pricingOverrideSnapshot.discount_amount) > 0) {
        await recordPricingAudit(
          client,
          booking.booking_id,
          "DiscountApplied",
          null,
          pricingOverrideSnapshot,
          data.pricing_override.reason,
          actorId
        );
      }
    }

    // Preserve existing room-status behavior.
    await client.query(
      `UPDATE rooms
          SET status = 'Reserved'
        WHERE room_id = $1
          AND hotel_id = $3
          AND status = 'Available'
          AND $2::date = CURRENT_DATE`,
      [data.room_id, data.check_in, hotelId]
    );

    await client.query("COMMIT");

    return booking;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}


/**
 * Create a multi-room reservation as one atomic operation.
 *
 * One reservation group has one guest and one stay period.
 * Each room remains an independent booking row so existing billing,
 * check-in/out, housekeeping and restaurant workflows continue to work.
 *
 * If any room fails validation or the database rejects an overlapping
 * booking, the complete group is rolled back.
 */

/**
 * Create a reservation group using an existing transaction client.
 *
 * Public and Front Desk flows share the same booking creation logic.
 * The caller owns BEGIN / COMMIT / ROLLBACK.
 */
export async function createReservationGroupWithClient(
  client,
  data,
  hotelId,
  actorId,
  { requirePublicRatePlans = false } = {}
) {

  console.log("[GROUP CREATION INPUT]", {
    roomsIsArray: Array.isArray(data?.rooms),
    roomsCount: data?.rooms?.length,
    requirePublicRatePlans,
  });
  const { rows: dateCheck } = await client.query(
    `SELECT $1::date < CURRENT_DATE AS is_past`,
    [data.check_in]
  );

  if (dateCheck[0].is_past) {
    throw badRequest("check_in cannot be before today.");
  }

  if (!Array.isArray(data.rooms) || data.rooms.length === 0) {
    throw badRequest("At least one room is required for a reservation.");
  }

  const groupReference =
    `RG-${randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;

  const { rows: groupRows } = await client.query(
    `INSERT INTO reservation_groups
       (hotel_id, group_reference, guest_id,
        check_in, check_out, source, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING
       reservation_group_id,
       group_reference,
       guest_id,
       check_in,
       check_out,
       source,
       created_at`,
    [
      hotelId,
      groupReference,
      data.guest_id,
      data.check_in,
      data.check_out,
      data.source,
      actorId ?? null,
    ]
  );

  const group = groupRows[0];
  const createdBookings = [];

  for (const roomData of data.rooms) {
    const bookingData = {
      guest_id: data.guest_id,
      room_id: roomData.room_id,
      check_in: data.check_in,
      check_out: data.check_out,
      adults: roomData.adults,
      children: roomData.children,
      special_request: roomData.special_request,
      rate_plan_id: roomData.rate_plan_id,
      pricing_override: null,
    };

    await assertBookingValid(client, bookingData, { hotelId });

    const ratePlanSnapshot = await buildRatePlanSnapshot(
      client,
      bookingData,
      hotelId,
      { requirePublic: requirePublicRatePlans }
    );

    const { rows: bookingRows } = await client.query(
      `INSERT INTO bookings
         (hotel_id, guest_id, room_id, check_in, check_out,
          adults, children, special_request,
          rate_plan_id, rate_plan_snapshot,
          pricing_override_snapshot, reservation_group_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NULL, $11)
       RETURNING ${RETURNING}`,
      [
        hotelId,
        bookingData.guest_id,
        bookingData.room_id,
        bookingData.check_in,
        bookingData.check_out,
        bookingData.adults,
        bookingData.children,
        bookingData.special_request,
        ratePlanSnapshot?.rate_plan_id ?? null,
        ratePlanSnapshot,
        group.reservation_group_id,
      ]
    );

    const booking = bookingRows[0];

    await client.query(
      `UPDATE rooms
          SET status = 'Reserved'
        WHERE room_id = $1
          AND hotel_id = $3
          AND status = 'Available'
          AND $2::date = CURRENT_DATE`,
      [bookingData.room_id, bookingData.check_in, hotelId]
    );

    createdBookings.push({
      ...booking,
      source: group.source,
      reservation_group_id: group.reservation_group_id,
    });
  }

  return {
    ...group,
    bookings: createdBookings,
    room_count: createdBookings.length,
  };
}

/**
 * Existing Front Desk API preserved.
 * It still owns its transaction exactly as before.
 */
export async function createReservationGroup(data, hotelId, actorId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const result = await createReservationGroupWithClient(
      client,
      data,
      hotelId,
      actorId
    );

    await client.query("COMMIT");

    return result;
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

export async function updateBooking(bookingId, data, hotelId, actorId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const existing = await findBooking(client, bookingId, hotelId, {
      forUpdate: true,
    });

    if (existing.booking_status !== "Confirmed") {
      throw conflict(
        `Only a Confirmed booking can be changed; this one is ${existing.booking_status}.`
      );
    }

    const overrideWasProvided =
      data.pricing_override !== undefined;

    const previousOverride =
      existing.pricing_override_snapshot ?? null;

    if (
      data.pricing_reason !== undefined &&
      !overrideWasProvided
    ) {
      throw badRequest(
        "pricing_reason can only be sent when resetting a pricing override."
      );
    }

    if (
      overrideWasProvided &&
      data.pricing_override !== undefined
    ) {
      const { rows: invoices } = await client.query(
        `SELECT invoice_id
           FROM invoices
          WHERE booking_id = $1
            AND hotel_id = $2`,
        [bookingId, hotelId]
      );

      if (invoices.length) {
        throw conflict(
          "Pricing cannot be changed after an invoice has been generated."
        );
      }
    }

    // Merge existing values with the partial update request.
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

    // Detect changes that affect rate-plan pricing.
    const roomChanged = merged.room_id !== existing.room_id;
    const checkInChanged =
      merged.check_in !== asDate(existing.check_in);
    const checkOutChanged =
      merged.check_out !== asDate(existing.check_out);

    const stayChanged =
      roomChanged || checkInChanged || checkOutChanged;

    const ratePlanWasProvided =
      data.rate_plan_id !== undefined;

    const pricingMayChange =
      overrideWasProvided ||
      ratePlanWasProvided ||
      stayChanged;

    if (pricingMayChange) {
      const { rows: invoices } = await client.query(
        `SELECT invoice_id
       FROM invoices
      WHERE booking_id = $1
        AND hotel_id = $2`,
        [bookingId, hotelId]
      );

      if (invoices.length) {
        throw conflict(
          "Room pricing, rate plan or stay dates cannot be changed after an invoice has been generated."
        );
      }
    }

    // A rate-plan booking must be explicitly repriced when
    // its room or stay dates change.
    if (
      existing.rate_plan_id !== null &&
      existing.rate_plan_id !== undefined &&
      stayChanged &&
      !ratePlanWasProvided
    ) {
      throw badRequest(
        "Room or stay dates changed. Please submit rate_plan_id again to reprice this booking, or send null to remove the rate plan."
      );
    }

    // Preserve the existing rate plan unless the request explicitly
    // supplies a new rate_plan_id or null.
    const ratePlanId = ratePlanWasProvided
      ? data.rate_plan_id
      : existing.rate_plan_id;

    merged.rate_plan_id = ratePlanId ?? null;

    // Preserve the original snapshot when nothing affecting pricing changed.
    // Recalculate when a rate plan is explicitly submitted.
    let ratePlanSnapshot = existing.rate_plan_snapshot ?? null;

    if (ratePlanWasProvided) {
      ratePlanSnapshot = await buildRatePlanSnapshot(
        client,
        merged,
        hotelId
      );
    }

    // A custom pricing snapshot belongs to its exact room and stay dates.
    if (
      previousOverride &&
      stayChanged &&
      !overrideWasProvided
    ) {
      throw badRequest(
        "Room or stay dates changed. Please submit a new pricing_override or explicitly reset it."
      );
    }

    let pricingOverrideSnapshot = previousOverride;

    if (overrideWasProvided) {
      if (data.pricing_override === null) {
        pricingOverrideSnapshot = null;
      } else {
        pricingOverrideSnapshot = await buildPricingOverrideSnapshot(
          client,
          merged,
          ratePlanSnapshot,
          hotelId,
          data.pricing_override
        );
      }
    }

    // Validate guest, room, capacity and maintenance rules.
    await assertBookingValid(client, merged, {
      bookingId,
      hotelId,
    });

    const { rows } = await client.query(
      `UPDATE bookings
          SET guest_id = $2,
              room_id = $3,
              check_in = $4,
              check_out = $5,
              adults = $6,
              children = $7,
              special_request = $8,
              rate_plan_id = $9,
              rate_plan_snapshot = $10,
              pricing_override_snapshot = $11
        WHERE booking_id = $1
          AND hotel_id = $12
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
        merged.rate_plan_id,
        ratePlanSnapshot,
        pricingOverrideSnapshot,
        hotelId,
      ]
    );


    if (overrideWasProvided) {
      if (data.pricing_override === null) {
        await recordPricingAudit(
          client,
          bookingId,
          "PricingReset",
          previousOverride,
          null,
          data.pricing_reason,
          actorId
        );
      } else {
        await recordPricingAudit(
          client,
          bookingId,
          "RateOverride",
          previousOverride,
          pricingOverrideSnapshot,
          data.pricing_override.reason,
          actorId
        );

        const previousDiscount = Number(
          previousOverride?.discount_amount ?? 0
        );

        const currentDiscount = Number(
          pricingOverrideSnapshot.discount_amount ?? 0
        );

        if (currentDiscount > 0 || previousDiscount > 0) {
          await recordPricingAudit(
            client,
            bookingId,
            previousDiscount > 0
              ? "DiscountUpdated"
              : "DiscountApplied",
            previousOverride,
            pricingOverrideSnapshot,
            data.pricing_override.reason,
            actorId
          );
        }
      }
    }


    // Moving to a different room frees the old one if it was only held.
    if (roomChanged) {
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
        [existing.room_id, hotelId]
      );
    }

    // Preserve the existing same-day reservation status behavior.
    await client.query(
      `UPDATE rooms
          SET status = 'Reserved'
        WHERE room_id = $1
          AND hotel_id = $3
          AND status = 'Available'
          AND $2::date = CURRENT_DATE`,
      [merged.room_id, merged.check_in, hotelId]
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



/**
 * Automatically check out all eligible in-house bookings.
 *
 * Eligibility:
 * - Booking is CheckedIn.
 * - Checkout date has arrived (database CURRENT_DATE).
 * - Payment settlement is complete.
 *
 * Each booking is processed in its own transaction. One failed booking
 * never prevents the remaining eligible bookings from being processed.
 */

export async function autoCheckOut(hotelId) {
  const { rows: candidates } = await pool.query(
    `SELECT booking_id
       FROM bookings
      WHERE hotel_id = $1
        AND booking_status = 'CheckedIn'
        AND check_out <= CURRENT_DATE
      ORDER BY check_out, booking_id`,
    [hotelId]
  );

  const processed = [];
  const skipped = [];
  const failed = [];

  for (const candidate of candidates) {
    let client;

    try {
      client = await pool.connect();
      await client.query("BEGIN");

      // Lock and re-read the booking before checking its settlement.
      const booking = await findBooking(
        client,
        candidate.booking_id,
        hotelId,
        { forUpdate: true }
      );

      if (booking.booking_status !== "CheckedIn") {
        await client.query("COMMIT");

        skipped.push({
          booking_id: booking.booking_id,
          reason: "Booking is no longer CheckedIn."
        });

        continue;
      }

      const { rows: dateCheck } = await client.query(
        `SELECT CURRENT_DATE >= $1::date AS due`,
        [booking.check_out]
      );

      if (!dateCheck[0].due) {
        await client.query("COMMIT");

        skipped.push({
          booking_id: booking.booking_id,
          reason: "Checkout date has not arrived."
        });

        continue;
      }

      // Uses the one central billing calculation.
      // The booking row is already locked by this transaction.
      const settlement = await settlementFor(
        client,
        booking.booking_id,
        hotelId
      );

      if (!settlement.settled) {
        await client.query("COMMIT");

        skipped.push({
          booking_id: booking.booking_id,
          reason: "Payment is not fully settled.",
          balance: settlement.balance
        });

        continue;
      }

      assertTransition(booking.booking_status, "CheckedOut");

      // Preserve the scheduled checkout date.
      // released_on records when the room was actually handed back.
      await client.query(
        `UPDATE bookings
            SET booking_status = 'CheckedOut',
                released_on = check_out
          WHERE booking_id = $1
            AND hotel_id = $2`,
        [booking.booking_id, hotelId]
      );

      await client.query(
        `UPDATE rooms
            SET status = 'Cleaning'
          WHERE room_id = $1
            AND hotel_id = $2`,
        [booking.room_id, hotelId]
      );

      // Preserve the existing one-open-housekeeping-task rule.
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
          `Departure clean for booking #${booking.booking_id}`
        ]
      );

      await client.query("COMMIT");

      processed.push({
        booking_id: booking.booking_id,
        room_id: booking.room_id
      });
    } catch (err) {
      // Rollback failure must not prevent processing the next candidate.
      if (client) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackError) {
          console.error(
            `[Auto Check-out] Rollback failed for booking ${candidate.booking_id}:`,
            rollbackError
          );
        }
      }

      // Keep database/internal error details out of the API response.
      console.error(
        `[Auto Check-out] Failed for booking ${candidate.booking_id}:`,
        err
      );

      failed.push({
        booking_id: candidate.booking_id,
        reason: "Checkout failed. Please review the server logs."
      });
    } finally {
      client?.release();
    }
  }

  return {
    summary: {
      candidates: candidates.length,
      checked_out: processed.length,
      skipped: skipped.length,
      failed: failed.length
    },
    processed,
    skipped,
    failed
  };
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
   b.booking_id, b.reservation_group_id,
b.guest_id, b.room_id, b.check_in, b.check_out,
   b.booking_status, b.adults, b.children, b.special_request,
   (b.check_out - b.check_in) AS nights,
   g.full_name AS guest_name, g.phone AS guest_phone,
   r.room_number, r.room_type, r.price_per_night,
   COALESCE(
  (b.pricing_override_snapshot->>'final_room_total')::numeric,
  (b.rate_plan_snapshot->>'room_total')::numeric,
  (b.check_out - b.check_in) * r.price_per_night
) AS room_charge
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
   b.booking_id, b.reservation_group_id,
b.guest_id, b.room_id, b.check_in, b.check_out,
   b.booking_status, b.adults, b.children, b.special_request,
   (b.check_out - b.check_in) AS nights,
   g.full_name AS guest_name, g.phone AS guest_phone,
   r.room_number, r.room_type, r.price_per_night,
   COALESCE(
  (b.pricing_override_snapshot->>'final_room_total')::numeric,
  (b.rate_plan_snapshot->>'room_total')::numeric,
  (b.check_out - b.check_in) * r.price_per_night
) AS room_charge
 FROM numbered_bookings b
 JOIN guests g
   ON g.guest_id = b.guest_id
  AND g.hotel_id = b.hotel_id
 JOIN rooms r
   ON r.room_id = b.room_id
  AND r.hotel_id = b.hotel_id
 WHERE b.hotel_id = $1
  AND b.check_out <= CURRENT_DATE
  AND b.booking_status = 'CheckedIn'
ORDER BY r.room_number`,
      [hotelId],
    ),
  ]);

  return { arrivals: arrivals.rows, departures: departures.rows };
}