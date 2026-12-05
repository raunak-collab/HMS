/**
 * Invoices.
 *
 * Every number comes from lib/billing.js, so the figure previewed at the desk,
 * the figure on the invoice and the figure the payment guard enforces are the
 * same figure - computed once, by Postgres, in exact decimal.
 */
import { pool } from "../config/db.js";
import {
  notFoundError,
  conflict,
  badRequest,
} from "../middleware/error.js";
import {
  chargesFor,
  applyTax,
  settlementFor,
  DEFAULT_GST_PERCENT,
} from "../lib/billing.js";

const COLUMNS = `invoice_id, booking_id, subtotal, gst, gst_percent, discount,
                 grand_total, generated_at`;

/**
 * What the stay costs right now, whether or not an invoice exists yet.
 * The front desk needs this before check-out, to quote a figure.
 */
export async function previewInvoice(bookingId, options = {}, hotelId) {
  const client = await pool.connect();

  try {
    return await buildDraft(client, bookingId, options, hotelId);
  } finally {
    client.release();
  }
}

async function buildDraft(
  client,
  bookingId,
  { gst_percent, discount = "0" } = {},
  hotelId
) {
  const charges = await chargesFor(client, bookingId, hotelId);

  const rate =
    gst_percent === undefined ? DEFAULT_GST_PERCENT : gst_percent;

  const money = await applyTax(client, {
    subtotal: charges.subtotal,
    gst_percent: rate,
    discount,
  });

  if (Number(money.grand_total) < 0) {
    throw badRequest(
      "Discount is larger than the bill; grand total cannot be negative."
    );
  }

  return {
    booking_id: charges.booking_id,
    nights: charges.nights,
    room_number: charges.room_number,
    price_per_night: charges.price_per_night,
    room_charge: charges.room_charge,
    food_total: charges.food_total,
    ...money,
    is_draft: true,
  };
}

/**
 * Raise the invoice.
 *
 * One per booking, enforced by a UNIQUE constraint on booking_id - so two
 * clicks on "Generate" cannot produce two bills, however fast they arrive.
 *
 * gst_percent is STAMPED onto the row. A rate that changes next year must not
 * silently rewrite last year's invoices.
 */
export async function generateInvoice(
  bookingId,
  options,
  actor = null,
  hotelId
) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const { rows: booking } = await client.query(
      `SELECT booking_status
         FROM bookings
        WHERE booking_id = $1
          AND hotel_id = $2
        FOR UPDATE`,
      [bookingId, hotelId]
    );

    if (!booking[0]) {
      throw notFoundError(`No booking with id ${bookingId}.`);
    }

    if (booking[0].booking_status === "Cancelled") {
      throw conflict("A cancelled booking cannot be invoiced.");
    }

    const { rows: existing } = await client.query(
      `SELECT invoice_id
         FROM invoices
        WHERE booking_id = $1
          AND hotel_id = $2`,
      [bookingId, hotelId]
    );

    if (existing[0]) {
      throw conflict(
        `Invoice #${existing[0].invoice_id} already exists for this booking.`
      );
    }

    const draft = await buildDraft(
      client,
      bookingId,
      options,
      hotelId
    );

    const { rows } = await client.query(
      `INSERT INTO invoices
         (hotel_id, booking_id, subtotal, gst, gst_percent, discount,
          grand_total, generated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING ${COLUMNS}`,
      [
        hotelId,
        bookingId,
        draft.subtotal,
        draft.gst,
        draft.gst_percent,
        draft.discount,
        draft.grand_total,
        actor?.user_id ?? null,
      ]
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

export async function getInvoiceByBooking(bookingId, hotelId) {
  const client = await pool.connect();

  try {
    const { rows } = await client.query(
      `
        WITH numbered_invoices AS (
        SELECT
        invoice_id,
        hotel_id,
        ROW_NUMBER() OVER (
        PARTITION BY hotel_id
        ORDER BY invoice_id ASC
          )::int AS display_invoice_number
        FROM invoices
        WHERE hotel_id = $2
     )
      SELECT i.invoice_id, ni.display_invoice_number, i.booking_id, i.subtotal, i.gst, i.gst_percent,
              i.discount, i.grand_total, i.generated_at,
              b.check_in, b.check_out, b.check_out - b.check_in AS nights,
              g.full_name AS guest_name, g.phone AS guest_phone,
              g.address AS guest_address,
              r.room_number, r.room_type, r.price_per_night,
              COALESCE(
  (b.rate_plan_snapshot->>'room_total')::numeric,
  (b.check_out - b.check_in) * r.price_per_night
) AS room_charge,
              u.full_name AS generated_by_name
         FROM invoices i
         JOIN numbered_invoices ni
         ON ni.invoice_id = i.invoice_id
         AND ni.hotel_id = i.hotel_id
         JOIN bookings b
           ON b.booking_id = i.booking_id
          AND b.hotel_id = i.hotel_id
         JOIN guests g
           ON g.guest_id = b.guest_id
          AND g.hotel_id = b.hotel_id
         JOIN rooms r
           ON r.room_id = b.room_id
          AND r.hotel_id = b.hotel_id
         LEFT JOIN users u
           ON u.user_id = i.generated_by
          AND u.hotel_id = i.hotel_id
        WHERE i.booking_id = $1
          AND i.hotel_id = $2`,
      [bookingId, hotelId]
    );

    if (!rows[0]) {
      throw notFoundError(`No invoice for booking ${bookingId}.`);
    }

    // Paid and balance from the ONE definition, not recomputed here.
    const money = await settlementFor(client, bookingId, hotelId);

    // What the stay adds up to RIGHT NOW - used only to detect drift from the
    // frozen invoice below, never to recompute the invoice itself.
    const charges = await chargesFor(client, bookingId, hotelId);

    const { rows: orders } = await client.query(
      `SELECT fo.order_id, fo.order_time, fo.total_amount,
              json_agg(
                json_build_object(
                  'food_name', fi.food_name,
                  'quantity', fi.quantity,
                  'price', fi.price
                )
                ORDER BY fi.item_id
              ) FILTER (WHERE fi.item_id IS NOT NULL) AS items
         FROM food_orders fo
         LEFT JOIN food_order_items fi
           ON fi.order_id = fo.order_id
          AND fi.hotel_id = fo.hotel_id
        WHERE fo.booking_id = $1
          AND fo.hotel_id = $2
          AND fo.status <> 'Cancelled'
        GROUP BY fo.order_id
        ORDER BY fo.order_time`,
      [bookingId, hotelId]
    );

    // Every order is still shown - "must be visible in invoice detail/
    // history" - but only the ones placed at or before this invoice was
    // raised are actually baked into its Subtotal/GST/Total. Anything later
    // is tagged so the UI can separate "included" from "placed since, not
    // yet billed" instead of implying every order here already counts.
    const generatedAt = new Date(rows[0].generated_at);

    const taggedOrders = orders.map((o) => ({
      ...o,
      included_in_total: new Date(o.order_time) <= generatedAt,
    }));

    // See booking.service.js#getBooking for the same comparison and why it is
    // done this way (a direct live-vs-stamped subtotal check, not a guess at
    // every possible cause of drift).
    const invoiceIsStale =
      Number(charges.subtotal) !== Number(rows[0].subtotal);

    return {
      ...rows[0],
      paid: money.paid,
      refunded: money.refunded,
      balance: money.balance,
      invoice_stale: invoiceIsStale,
      food_orders: taggedOrders,
    };
  } finally {
    client.release();
  }
}

export async function listInvoices(query = {}, hotelId) {
  const { rows } = await pool.query(
    `WITH numbered_invoices AS (
       SELECT
         invoice_id,
         hotel_id,
         ROW_NUMBER() OVER (
           PARTITION BY hotel_id
           ORDER BY invoice_id ASC
         )::int AS display_invoice_number
       FROM invoices
       WHERE hotel_id = $1
     )
     SELECT
       i.invoice_id,
       ni.display_invoice_number,
       i.booking_id,
       i.subtotal,
       i.gst,
       i.gst_percent,
       i.discount,
       i.grand_total,
       i.generated_at,
       g.full_name AS guest_name,
       r.room_number,
       COALESCE(
         (
           SELECT SUM(p.amount)
           FROM payments p
           WHERE p.booking_id = i.booking_id
             AND p.hotel_id = i.hotel_id
             AND p.payment_status = 'Completed'
         ),
         0
       ) AS paid,
       i.grand_total - COALESCE(
         (
           SELECT SUM(p.amount)
           FROM payments p
           WHERE p.booking_id = i.booking_id
             AND p.hotel_id = i.hotel_id
             AND p.payment_status = 'Completed'
         ),
         0
       ) AS balance
     FROM invoices i
     JOIN numbered_invoices ni
       ON ni.invoice_id = i.invoice_id
       AND ni.hotel_id = i.hotel_id
     JOIN bookings b
       ON b.booking_id = i.booking_id
       AND b.hotel_id = i.hotel_id
     JOIN guests g
       ON g.guest_id = b.guest_id
       AND g.hotel_id = b.hotel_id
     JOIN rooms r
       ON r.room_id = b.room_id
       AND r.hotel_id = b.hotel_id
     WHERE i.hotel_id = $1
       AND ($2::date IS NULL OR i.generated_at >= $2)
       AND ($3::date IS NULL OR i.generated_at < $3::date + 1)
     ORDER BY i.generated_at DESC`,
    [
      hotelId,
      query.from || null,
      query.to || null,
    ]
  );

  return rows;
}