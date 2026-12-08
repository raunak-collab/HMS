/**
 * THE ONE DEFINITION OF MONEY.
 *
 * Before this file, three places worked out what a stay cost - getBooking(),
 * the payment guard, and previewInvoice() - each with its own SQL. Three
 * copies of a formula is three chances to disagree, and the one that disagrees
 * is always the one guarding the money.
 *
 *     Total charges  -  Payments received  =  Balance due
 *
 * Every number here is computed by Postgres in `numeric`, never in JavaScript.
 * DECIMAL columns are exact; JavaScript numbers are binary floats where
 * 0.1 + 0.2 is 0.30000000000000004. Fine for a progress bar, wrong for a bill.
 * Values cross the boundary as STRINGS for exactly that reason.
 */
import { notFoundError, badRequest } from "../middleware/error.js";
import { optional } from '../config/env.js'

/**
 * The default tax rate, configurable rather than carved into the code.
 *
 * GST on hotel rooms in India depends on the tariff and on legislation that
 * changes. A number buried in a service is a business rule nobody can find
 * and nobody dares change. The rate actually applied is stamped onto each
 * invoice (invoices.gst_percent), so changing this never rewrites history.
 */
export const DEFAULT_GST_PERCENT = Number(optional('GST_PERCENT', '12'))

if (
  !Number.isFinite(DEFAULT_GST_PERCENT) ||
  DEFAULT_GST_PERCENT < 0 ||
  DEFAULT_GST_PERCENT > 100
) {
  throw new Error('GST_PERCENT must be a number between 0 and 100.')
}

/**
 * What this stay has run up: room nights plus food, before tax.
 *
 * Takes a `client` so it can run inside the caller's transaction. A balance
 * read outside the transaction that is about to change it is a balance that
 * can be stale by the time it is used.
 *
 * hotelId comes from the authenticated user, never from request data.
 */


export async function chargesFor(client, bookingId, hotelId) {
  const { rows } = await client.query(
    `SELECT
       b.booking_id,
       b.booking_status,
       b.check_in,
       b.check_out,
       (b.check_out - b.check_in) AS nights,
       b.rate_plan_id,
       b.rate_plan_snapshot,
       b.pricing_override_snapshot,
       r.room_id,
       r.room_number,
       r.price_per_night,

       COALESCE(
         (b.pricing_override_snapshot->>'final_room_total')::numeric,
         (b.rate_plan_snapshot->>'room_total')::numeric,
         (b.check_out - b.check_in) * r.price_per_night
       ) AS room_charge,

       COALESCE((
         SELECT SUM(fo.total_amount)
           FROM food_orders fo
          WHERE fo.booking_id = b.booking_id
            AND fo.hotel_id = b.hotel_id
            AND fo.status <> 'Cancelled'
       ), 0) AS food_total,

       COALESCE((
         SELECT SUM(ac.total_amount)
           FROM booking_additional_charges ac
          WHERE ac.booking_id = b.booking_id
            AND ac.charge_status = 'Active'
       ), 0) AS additional_total,

       COALESCE(
         (b.pricing_override_snapshot->>'final_room_total')::numeric,
         (b.rate_plan_snapshot->>'room_total')::numeric,
         (b.check_out - b.check_in) * r.price_per_night
       )
       + COALESCE((
         SELECT SUM(fo.total_amount)
           FROM food_orders fo
          WHERE fo.booking_id = b.booking_id
            AND fo.hotel_id = b.hotel_id
            AND fo.status <> 'Cancelled'
       ), 0)
       + COALESCE((
         SELECT SUM(ac.total_amount)
           FROM booking_additional_charges ac
          WHERE ac.booking_id = b.booking_id
            AND ac.charge_status = 'Active'
       ), 0) AS subtotal

     FROM bookings b
     JOIN rooms r
       ON r.room_id = b.room_id
      AND r.hotel_id = b.hotel_id
     WHERE b.booking_id = $1
       AND b.hotel_id = $2`,
    [bookingId, hotelId]
  );

  if (!rows[0]) {
    throw notFoundError(`No booking with id ${bookingId}.`);
  }

  return rows[0];
}

/**
 * Tax and total for a given subtotal. Pure arithmetic, done by Postgres.
 * ROUND() on numeric is half-up on the exact value - what an accountant expects.
 */
export async function applyTax(
  client,
  {
    subtotal,
    gst_percent = DEFAULT_GST_PERCENT,
    discount = "0",
  }
) {
  const { rows } = await client.query(
    `
      SELECT
        $1::numeric AS subtotal,
        $2::numeric AS gst_percent,
        $3::numeric AS discount,

        ($1::numeric - $3::numeric) AS taxable_amount,

        ROUND(
          (($1::numeric - $3::numeric) * $2::numeric) / 100,
          2
        ) AS gst,

        ($1::numeric - $3::numeric)
        +
        ROUND(
          (($1::numeric - $3::numeric) * $2::numeric) / 100,
          2
        ) AS grand_total
    `,
    [subtotal, gst_percent, discount]
  );

  const result = rows[0];

  if (
    Number(result.subtotal) < 0 ||
    Number(result.discount) < 0 ||
    Number(result.discount) > Number(result.subtotal)
  ) {
    throw badRequest("Invalid invoice discount or subtotal");
  }

  if (
    Number(result.gst_percent) < 0 ||
    Number(result.gst_percent) > 100
  ) {
    throw badRequest("GST percentage must be between 0 and 100");
  }

  return result;
}

/**
 * What is owed and what has been paid.
 *
 * PAYABLE is the raised invoice if one exists, otherwise the running estimate.
 * Once an invoice is raised it IS the bill - a later food order must not
 * silently change a total the guest has already been shown.
 *
 * PAID counts only Completed payments. Pending, Failed and Refunded rows stay
 * in the table - financial records are never deleted - they simply do not
 * count toward what has been settled.
 *
 * BALANCE is derived on every read. A stored balance is a second copy of an
 * answer the payments table already holds, and the day someone inserts a row
 * without updating it, the books lie.
 *
 * `forUpdate` locks the booking row. Two payments landing at the same instant
 * would otherwise both read the same balance and both be accepted - a 5000
 * rupee bill taking two 5000 rupee payments, noticed only when the guest
 * complains.
 *
 * hotelId comes from the authenticated user, never from request data.
 */

export async function settlementFor(
  client,
  bookingId,
  hotelId,
  { forUpdate = false } = {}
) {
  const { rows } = await client.query(
    `SELECT
       b.booking_id,
       b.booking_status,
       i.invoice_id,

       COALESCE(
         i.grand_total,
         COALESCE(
           (b.pricing_override_snapshot->>'final_room_total')::numeric,
           (b.rate_plan_snapshot->>'room_total')::numeric,
           (b.check_out - b.check_in) * r.price_per_night
         )
         + COALESCE((
           SELECT SUM(fo.total_amount)
             FROM food_orders fo
            WHERE fo.booking_id = b.booking_id
              AND fo.hotel_id = b.hotel_id
              AND fo.status <> 'Cancelled'
         ), 0)
         + COALESCE((
           SELECT SUM(ac.total_amount)
             FROM booking_additional_charges ac
            WHERE ac.booking_id = b.booking_id
              AND ac.charge_status = 'Active'
         ), 0)
       ) AS payable,

       COALESCE((
         SELECT SUM(p.amount)
           FROM payments p
          WHERE p.booking_id = b.booking_id
            AND p.hotel_id = b.hotel_id
            AND p.payment_status = 'Completed'
       ), 0) AS paid,

       COALESCE((
         SELECT SUM(p.amount)
           FROM payments p
          WHERE p.booking_id = b.booking_id
            AND p.hotel_id = b.hotel_id
            AND p.payment_status = 'Refunded'
       ), 0) AS refunded

     FROM bookings b
     JOIN rooms r
       ON r.room_id = b.room_id
      AND r.hotel_id = b.hotel_id
     LEFT JOIN invoices i
       ON i.booking_id = b.booking_id
      AND i.hotel_id = b.hotel_id
     WHERE b.booking_id = $1
       AND b.hotel_id = $2
     ${forUpdate ? 'FOR UPDATE OF b' : ''}`,
    [bookingId, hotelId]
  );

  if (!rows[0]) {
    throw notFoundError(`No booking with id ${bookingId}.`);
  }

  const { rows: computed } = await client.query(
    `SELECT
       ($1::numeric - $2::numeric) AS balance,
       ($1::numeric - $2::numeric) <= 0 AS settled`,
    [rows[0].payable, rows[0].paid]
  );

  return { ...rows[0], ...computed[0] };
}
