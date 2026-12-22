/**
 * Guests - all the SQL, none of the HTTP.
 *
 * Services know about the database. Controllers know about requests and
 * responses. Keeping them apart means this file can be called from a route,
 * a background job or a test without changing a line.
 */
import { pool } from "../config/db.js";
import { notFoundError, conflict } from "../middleware/error.js";
import { buildUpdate, pagination } from "../utils/sql.js";
import {
  findPossibleDuplicates,
  blockingDuplicates,
  describeMatch,
} from "../lib/guest-matching.js";

const COLUMNS = `guest_id, full_name, phone, email, address, id_type, id_number, company_name, gst_no, created_at`;
const UPDATABLE = [
  "full_name",
  "phone",
  "email",
  "address",
  "id_type",
  "id_number",
  "company_name",
  "gst_no",
];

export async function listGuests(query = {}, hotelId) {
  const { limit, offset, page } = pagination(query);
  const search = query.search ? `%${query.search.trim()}%` : null;

  /**
   * One query, two jobs: the page of rows AND the total count.
   * COUNT(*) OVER () is a window function - it counts every row the WHERE
   * matched, before LIMIT cut it down. Without it you would need a second
   * round trip just to render "page 1 of 7".
   */
  const { rows } = await pool.query(
    `SELECT ${COLUMNS}, COUNT(*) OVER () AS total_count
       FROM guests
      WHERE hotel_id = $4
        AND ($1::text IS NULL OR full_name ILIKE $1 OR phone ILIKE $1)
      ORDER BY created_at DESC, guest_id DESC
      LIMIT $2 OFFSET $3`,
    [search, limit, offset, hotelId]
  );

  const total = rows.length ? Number(rows[0].total_count) : 0;

  return {
    data: rows.map(({ total_count, ...guest }) => guest),
    meta: { page, limit, total, pages: Math.ceil(total / limit) },
  };
}

export async function getGuest(guestId, hotelId) {
  const { rows } = await pool.query(
    `SELECT ${COLUMNS}
       FROM guests
      WHERE guest_id = $1
        AND hotel_id = $2`,
    [guestId, hotelId]
  );

  if (!rows[0]) {
    throw notFoundError(`No guest with id ${guestId}.`);
  }

  return rows[0];
}

/**
 * Who might this already be? (§14)
 *
 * Read-only and non-destructive - the front desk calls it while typing, and
 * decides for itself.
 */
export async function searchDuplicates(criteria, hotelId) {
  const client = await pool.connect();

  try {
    return await findPossibleDuplicates(client, criteria, { hotelId });
  } finally {
    client.release();
  }
}

/**
 * Create a guest, stopping first if this looks like someone already on file.
 *
 * A matching ID number or phone returns 409 WITH THE CANDIDATES ATTACHED, so
 * the UI can offer "use this existing guest" instead of a dead end. Passing
 * `force: true` creates the record anyway - because sometimes it really is a
 * different person on the family's one phone number, and only the human at the
 * desk can tell.
 *
 * Note what this does NOT do: merge anything, or refuse outright. A hard block
 * would stop a real check-in at 11pm, and a system people route around
 * protects nothing.
 */
export async function createGuest(data, hotelId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    if (!data.force) {
      const candidates = await findPossibleDuplicates(client, data, { hotelId });
      const blocking = blockingDuplicates(candidates);

      if (blocking.length) {
        const first = blocking[0];
        // "Matched by ID number", "Matched by phone number", or both - named
        // explicitly so the desk knows WHICH detail collided.
        const how = describeMatch(first);

        throw conflict(
          `Matched by ${how}: ${first.full_name} (guest #${first.guest_id}) already has ` +
          (how === "ID number"
            ? `this ${first.id_type ?? "ID"} number.`
            : how === "phone number"
              ? "this phone number."
              : `this ${first.id_type ?? "ID"} number and this phone number.`),
          {
            reason: "possible_duplicate",
            candidates: blocking,
            hint: "Use the existing guest, or send force: true to create a separate record.",
          }
        );
      }
    }

    const { rows } = await client.query(
      `INSERT INTO guests
     (hotel_id, full_name, phone, email, address, id_type, id_number)
   VALUES ($1, $2, $3, $4, $5, $6, $7)
   RETURNING ${COLUMNS}`,
      [
        hotelId,
        data.full_name,
        data.phone,
        data.email ?? null,
        data.address ?? null,
        data.id_type ?? null,
        data.id_number ?? null,
      ]
    );

    await client.query("COMMIT");
    return rows[0];
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("Guest create rollback failed:", rollbackError);
    }

    throw err;
  } finally {
    client.release();
  }
}

export async function updateGuest(guestId, data, hotelId) {
  const { clause, values } = buildUpdate(UPDATABLE, data);
  const hotelPlaceholder = `$${values.length + 2}`;

  const { rows } = await pool.query(
    `UPDATE guests
        SET ${clause}
      WHERE guest_id = $1
        AND hotel_id = ${hotelPlaceholder}
      RETURNING ${COLUMNS}`,
    [guestId, ...values, hotelId]
  );

  if (!rows[0]) {
    throw notFoundError(`No guest with id ${guestId}.`);
  }

  return rows[0];
}

/**
 * Deleting a guest who has stayed with you destroys history - the bookings,
 * their payments, the invoices you are legally required to keep. So we refuse.
 *
 * The foreign key would refuse too, but with a SQLSTATE, not an explanation.
 */
export async function deleteGuest(guestId, hotelId) {
  const { rows: booked } = await pool.query(
    `SELECT COUNT(*)::int AS count
       FROM bookings
      WHERE guest_id = $1
        AND hotel_id = $2`,
    [guestId, hotelId]
  );

  if (booked[0].count > 0) {
    throw conflict(
      `This guest has ${booked[0].count} booking(s) and cannot be deleted. ` +
      `Guest history must be preserved.`
    );
  }

  const { rowCount } = await pool.query(
    `DELETE FROM guests
      WHERE guest_id = $1
        AND hotel_id = $2`,
    [guestId, hotelId]
  );

  if (rowCount === 0) {
    throw notFoundError(`No guest with id ${guestId}.`);
  }
}

/**
 * Guest 360 - everything about one guest in a single response.
 *
 * The guest is fetched first: a missing guest is a 404 here, before any of the
 * history queries run. Once the guest is known to exist, the four
 * booking-scoped reads run in parallel - all keyed off guest_id through the
 * existing indexed foreign keys, so there is no N+1 and no per-booking loop. A
 * guest with no bookings is not an error; the arrays simply come back empty and
 * current_stay is null.
 *
 * Every money column (amount, subtotal, gst, discount, grand_total,
 * total_amount) is returned exactly as Postgres stores it - NUMERIC, serialised
 * as a string. Nothing here adds or converts an amount; the client formats what
 * it is given, and totals that already exist are read, never recomputed.
 */
export async function guestOverview(guestId, hotelId) {
  // 404 early, before spending four more queries on a guest that isn't there.
  const guest = await getGuest(guestId, hotelId);

  const [bookings, payments, invoices, foodOrders, invoiceFood] = await Promise.all([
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
     b.booking_id,
     b.display_booking_number,
     b.check_in,
     b.check_out,
     b.booking_status,
     b.adults,
     b.children,
     r.room_number,
     r.room_type
   FROM numbered_bookings b
   JOIN rooms r
     ON r.room_id = b.room_id
    AND r.hotel_id = b.hotel_id
   WHERE b.guest_id = $1
     AND b.hotel_id = $2
   ORDER BY b.check_in DESC, b.booking_id DESC`,
      [guestId, hotelId]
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
     p.payment_id,
     p.booking_id,
     b.display_booking_number,
     p.amount,
     p.payment_method,
     p.payment_status,
     p.transaction_id,
     p.paid_at
   FROM payments p
   JOIN numbered_bookings b
     ON b.booking_id = p.booking_id
    AND b.hotel_id = p.hotel_id
   WHERE b.guest_id = $1
     AND b.hotel_id = $2
   ORDER BY p.paid_at DESC, p.payment_id DESC`,
      [guestId, hotelId]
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
   ),
   numbered_invoices AS (
     SELECT
       i.invoice_id,
       i.hotel_id,
       ROW_NUMBER() OVER (
         PARTITION BY i.hotel_id
         ORDER BY i.invoice_id ASC
       )::int AS display_invoice_number
     FROM invoices i
   )
   SELECT
     i.invoice_id,
     ni.display_invoice_number,
     i.booking_id,
     b.display_booking_number,
     i.subtotal,
     i.gst,
     i.gst_percent,
     i.discount,
     i.grand_total,
     i.generated_at,
     r.room_number,
     r.price_per_night,
     b.check_out - b.check_in AS nights,
     (b.check_out - b.check_in) * r.price_per_night AS room_charge
   FROM invoices i
   JOIN numbered_invoices ni
     ON ni.invoice_id = i.invoice_id
    AND ni.hotel_id = i.hotel_id
   JOIN numbered_bookings b
     ON b.booking_id = i.booking_id
    AND b.hotel_id = i.hotel_id
   JOIN rooms r
     ON r.room_id = b.room_id
    AND r.hotel_id = b.hotel_id
   WHERE b.guest_id = $1
     AND b.hotel_id = $2
   ORDER BY i.generated_at DESC, i.invoice_id DESC`,
      [guestId, hotelId]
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
     fo.order_id,
     fo.booking_id,
     b.display_booking_number,
     fo.room_id,
     fo.order_time,
     fo.status,
     fo.total_amount,
     r.room_number
   FROM food_orders fo
   JOIN numbered_bookings b
     ON b.booking_id = fo.booking_id
    AND b.hotel_id = fo.hotel_id
   JOIN rooms r
     ON r.room_id = fo.room_id
    AND r.hotel_id = fo.hotel_id
   WHERE b.guest_id = $1
     AND b.hotel_id = $2
   ORDER BY fo.order_time DESC, fo.order_id DESC`,
      [guestId, hotelId]
    ),
    /**
     * The food lines INSIDE each invoice - so invoice history shows what the
     * bill was for, not just its totals.
     *
     * Same rule as invoice.service.js#getInvoiceByBooking: an order counts
     * toward an invoice when it is not cancelled and was placed at or before
     * the invoice was raised. Grouped by (invoice, order), so each order
     * appears exactly once however many lines it has - the items are
     * aggregated inside it, never joined out into repeated order rows.
     *
     * Display only: nothing here is added up into a new total. The invoice's
     * own subtotal/GST/grand total are read as stamped.
     */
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
     i.invoice_id,
     fo.order_id,
     fo.order_time,
     fo.total_amount,
     b.display_booking_number,
     COALESCE(
       json_agg(
         json_build_object(
           'food_name', fi.food_name,
           'quantity', fi.quantity,
           'price', fi.price
         )
         ORDER BY fi.item_id
       ) FILTER (WHERE fi.item_id IS NOT NULL),
       '[]'::json
     ) AS items
   FROM invoices i
   JOIN numbered_bookings b
     ON b.booking_id = i.booking_id
    AND b.hotel_id = i.hotel_id
   JOIN food_orders fo
     ON fo.booking_id = i.booking_id
    AND fo.hotel_id = i.hotel_id
    AND fo.status <> 'Cancelled'
    AND fo.order_time <= i.generated_at
   LEFT JOIN food_order_items fi
     ON fi.order_id = fo.order_id
    AND fi.hotel_id = fo.hotel_id
   WHERE b.guest_id = $1
     AND b.hotel_id = $2
   GROUP BY i.invoice_id, fo.order_id, b.display_booking_number
   ORDER BY i.invoice_id, fo.order_time, fo.order_id`,
      [guestId, hotelId]
    ), pool.query(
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
     i.invoice_id,
     fo.order_id,
     fo.order_time,
     fo.total_amount,
     b.display_booking_number,
     COALESCE(
       json_agg(
         json_build_object(
           'food_name', fi.food_name,
           'quantity', fi.quantity,
           'price', fi.price
         )
         ORDER BY fi.item_id
       ) FILTER (WHERE fi.item_id IS NOT NULL),
       '[]'::json
     ) AS items
   FROM invoices i
   JOIN numbered_bookings b
     ON b.booking_id = i.booking_id
    AND b.hotel_id = i.hotel_id
   JOIN food_orders fo
     ON fo.booking_id = i.booking_id
    AND fo.hotel_id = i.hotel_id
    AND fo.status <> 'Cancelled'
    AND fo.order_time <= i.generated_at
   LEFT JOIN food_order_items fi
     ON fi.order_id = fo.order_id
    AND fi.hotel_id = fo.hotel_id
   WHERE b.guest_id = $1
     AND b.hotel_id = $2
   GROUP BY i.invoice_id, fo.order_id, b.display_booking_number
   ORDER BY i.invoice_id, fo.order_time, fo.order_id`,
      [guestId, hotelId]
    ), pool.query(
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
     i.invoice_id,
     fo.order_id,
     fo.order_time,
     fo.total_amount,
     b.display_booking_number,
     COALESCE(
       json_agg(
         json_build_object(
           'food_name', fi.food_name,
           'quantity', fi.quantity,
           'price', fi.price
         )
         ORDER BY fi.item_id
       ) FILTER (WHERE fi.item_id IS NOT NULL),
       '[]'::json
     ) AS items
   FROM invoices i
   JOIN numbered_bookings b
     ON b.booking_id = i.booking_id
    AND b.hotel_id = i.hotel_id
   JOIN food_orders fo
     ON fo.booking_id = i.booking_id
    AND fo.hotel_id = i.hotel_id
    AND fo.status <> 'Cancelled'
    AND fo.order_time <= i.generated_at
   LEFT JOIN food_order_items fi
     ON fi.order_id = fo.order_id
    AND fi.hotel_id = fo.hotel_id
   WHERE b.guest_id = $1
     AND b.hotel_id = $2
   GROUP BY i.invoice_id, fo.order_id, b.display_booking_number
   ORDER BY i.invoice_id, fo.order_time, fo.order_id`,
      [guestId, hotelId]
    ), pool.query(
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
     i.invoice_id,
     fo.order_id,
     fo.order_time,
     fo.total_amount,
     b.display_booking_number,
     COALESCE(
       json_agg(
         json_build_object(
           'food_name', fi.food_name,
           'quantity', fi.quantity,
           'price', fi.price
         )
         ORDER BY fi.item_id
       ) FILTER (WHERE fi.item_id IS NOT NULL),
       '[]'::json
     ) AS items
   FROM invoices i
   JOIN numbered_bookings b
     ON b.booking_id = i.booking_id
    AND b.hotel_id = i.hotel_id
   JOIN food_orders fo
     ON fo.booking_id = i.booking_id
    AND fo.hotel_id = i.hotel_id
    AND fo.status <> 'Cancelled'
    AND fo.order_time <= i.generated_at
   LEFT JOIN food_order_items fi
     ON fi.order_id = fo.order_id
    AND fi.hotel_id = fo.hotel_id
   WHERE b.guest_id = $1
     AND b.hotel_id = $2
   GROUP BY i.invoice_id, fo.order_id, b.display_booking_number
   ORDER BY i.invoice_id, fo.order_time, fo.order_id`,
      [guestId, hotelId]
    ),
  ]);

  const foodByInvoice = new Map();

  for (const row of invoiceFood.rows) {
    const { invoice_id, ...order } = row;

    if (!foodByInvoice.has(invoice_id)) {
      foodByInvoice.set(invoice_id, []);
    }

    foodByInvoice.get(invoice_id).push(order);
  }

  /**
   * The current stay is the guest's active booking - the one they are actually
   * in the building for. booking_status is the single source of truth (a room's
   * own status can lag), so we read CheckedIn straight from the bookings we
   * already have rather than issuing another query. Most recent wins if two
   * ever coexist.
   */
  const active = bookings.rows.find((b) => b.booking_status === "CheckedIn");

  const current_stay = active
    ? {
      booking_id: active.booking_id,
      display_booking_number: active.display_booking_number,
      room_number: active.room_number,
      check_in: active.check_in,
      check_out: active.check_out,
      booking_status: active.booking_status,
    }
    : null;

  return {
    guest,
    current_stay,
    bookings: bookings.rows,
    payments: payments.rows,
    invoices: invoices.rows.map((inv) => ({
      ...inv,
      food_orders: foodByInvoice.get(inv.invoice_id) ?? [],
    })),
    food_orders: foodOrders.rows,
  };
}

/** Every stay this guest has had. Used by the guest detail page. */
export async function guestHistory(guestId, hotelId) {
  await getGuest(guestId, hotelId); // 404 early rather than returning an empty list

  const { rows } = await pool.query(
    `SELECT b.booking_id, b.check_in, b.check_out, b.booking_status,
            r.room_number, r.room_type,
            COALESCE(
              SUM(p.amount) FILTER (WHERE p.payment_status = 'Completed'),
              0
            ) AS paid
       FROM bookings b
       JOIN rooms r
         ON r.room_id = b.room_id
        AND r.hotel_id = b.hotel_id
       LEFT JOIN payments p
         ON p.booking_id = b.booking_id
        AND p.hotel_id = b.hotel_id
      WHERE b.guest_id = $1
        AND b.hotel_id = $2
      GROUP BY b.booking_id, r.room_number, r.room_type
      ORDER BY b.check_in DESC`,
    [guestId, hotelId]
  );

  return rows;
}
