/**
 * Invoices.
 *
 * Every number comes from lib/billing.js, so the figure previewed at the desk,
 * the figure on the invoice and the payment guard enforces are consistent.
 *
 * Invoice-time component snapshots prevent later booking changes from silently
 * rewriting the historical room/food revenue split.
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

const COLUMNS = `
  invoice_id,
  booking_id,
  subtotal,
  gst,
  gst_percent,
  discount,
  grand_total,
  room_charge,
  food_charge,
  additional_charge,
  charge_breakdown,
  generated_at,
  hotel_name_snapshot,
  hotel_address_snapshot,
  hotel_phone_snapshot,
  hotel_gstin_snapshot,
  hotel_state_snapshot,
  hotel_logo_url_snapshot
`;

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

  // Keep financial validation in PostgreSQL numeric, not JS floating point.
  const { rows: validation } = await client.query(
    `SELECT $1::numeric < 0 AS is_negative`,
    [money.grand_total]
  );

  if (validation[0].is_negative) {
    throw badRequest(
      "Discount is larger than the bill; grand total cannot be negative."
    );
  }

  const roomCharge = charges.room_charge;
  const foodCharge = charges.food_total;
  const additionalCharge = charges.additional_total;

  const chargeBreakdown = {
    version: 2,
    items: [
      {
        type: "room",
        amount: roomCharge,
      },
      {
        type: "food",
        amount: foodCharge,
      },
      {
        type: "additional",
        amount: additionalCharge,
      },
    ],
  };

  return {
    booking_id: charges.booking_id,
    nights: charges.nights,
    room_number: charges.room_number,
    price_per_night: charges.price_per_night,

    room_charge: roomCharge,
    food_charge: foodCharge,
    food_total: foodCharge,
    additional_charge: additionalCharge,
    charge_breakdown: chargeBreakdown,

    ...money,
    is_draft: true,
  };
}

/**
 * Raise the invoice.
 *
 * One per booking, enforced by a UNIQUE constraint on booking_id.
 * Component amounts are frozen at invoice generation time.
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


    const { rows: hotelRows } = await client.query(
      `SELECT
     hotel_name,
     hotel_address,
     hotel_phone,
     gstin,
     state,
     logo_url
   FROM hotels
   WHERE hotel_id = $1
   FOR SHARE`,
      [hotelId]
    );

    if (!hotelRows[0]) {
      throw notFoundError("Hotel not found.");
    }

    const hotelSnapshot = hotelRows[0];


    const draft = await buildDraft(
      client,
      bookingId,
      options,
      hotelId
    );

    const { rows } = await client.query(
      `INSERT INTO invoices
  (
    hotel_id,
    booking_id,
    subtotal,
    gst,
    gst_percent,
    discount,
    grand_total,
    room_charge,
    food_charge,
    additional_charge,
    charge_breakdown,
    generated_by,
    hotel_name_snapshot,
    hotel_address_snapshot,
    hotel_phone_snapshot,
    hotel_gstin_snapshot,
    hotel_state_snapshot,
    hotel_logo_url_snapshot
  )
VALUES (
  $1, $2, $3, $4, $5, $6, $7,
  $8, $9, $10, $11::jsonb, $12,
  $13, $14, $15, $16, $17, $18
)
RETURNING ${COLUMNS}`,
      [
        hotelId,
        bookingId,
        draft.subtotal,
        draft.gst,
        draft.gst_percent,
        draft.discount,
        draft.grand_total,
        draft.room_charge,
        draft.food_charge,
        draft.additional_charge,
        JSON.stringify(draft.charge_breakdown),
        actor?.user_id ?? null,
        hotelSnapshot.hotel_name,
        hotelSnapshot.hotel_address,
        hotelSnapshot.hotel_phone,
        hotelSnapshot.gstin,
        hotelSnapshot.state,
        hotelSnapshot.logo_url,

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
        SELECT
          i.invoice_id,
          ni.display_invoice_number,
          i.booking_id,
          i.subtotal,
          i.gst,
          i.gst_percent,
          i.discount,
          i.grand_total,
          i.room_charge AS frozen_room_charge,
          i.food_charge AS frozen_food_charge,
          i.additional_charge,
          i.charge_breakdown,
          i.generated_at,
          i.hotel_name_snapshot,
          i.hotel_address_snapshot,
          i.hotel_phone_snapshot,
          i.hotel_gstin_snapshot,
          i.hotel_state_snapshot,
          i.hotel_logo_url_snapshot,


          b.check_in,
          b.check_out,
          b.check_out - b.check_in AS nights,

          g.full_name AS guest_name,
          g.phone AS guest_phone,
          g.address AS guest_address,

          r.room_number,
          r.room_type,
          r.price_per_night,

          -- New invoices use the frozen invoice-time room charge.
          -- Old invoices fall back to the booking's available room pricing.
          
  COALESCE(
  i.room_charge,
  (b.pricing_override_snapshot->>'final_room_total')::numeric,
  (b.rate_plan_snapshot->>'room_total')::numeric,
  (b.check_out - b.check_in) * r.price_per_night
 ) AS room_charge,

          -- Legacy invoices have no frozen food component.
          -- Their food component is estimated from subtotal minus room charge.
         
    COALESCE(
    i.food_charge,
    i.subtotal - COALESCE(
    i.room_charge,
    (b.pricing_override_snapshot->>'final_room_total')::numeric,
    (b.rate_plan_snapshot->>'room_total')::numeric,
    (b.check_out - b.check_in) * r.price_per_night
   ) - COALESCE(i.additional_charge, 0)
   ) AS food_charge,


          COALESCE(i.additional_charge, 0) AS additional_charge,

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
          AND i.hotel_id = $2
      `,
      [bookingId, hotelId]
    );

    if (!rows[0]) {
      throw notFoundError(`No invoice for booking ${bookingId}.`);
    }

    // Paid and balance from the ONE definition, not recomputed here.
    const money = await settlementFor(client, bookingId, hotelId);

    // Current live charges are used only to detect drift.
    const charges = await chargesFor(client, bookingId, hotelId);

    const { rows: orders } = await client.query(
      `SELECT
          fo.order_id,
          fo.order_time,
          fo.total_amount,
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

    // Every order remains visible in invoice history.
    // Orders placed after invoice generation are not part of that invoice.
    const generatedAt = new Date(rows[0].generated_at);

    const taggedOrders = orders.map((o) => ({
      ...o,
      included_in_total: new Date(o.order_time) <= generatedAt,
    }));

    // Detect changes in the current live bill without changing the frozen invoice.
    const { rows: staleCheck } = await client.query(
      `SELECT $1::numeric <> $2::numeric AS is_stale`,
      [charges.subtotal, rows[0].subtotal]
    );

    const invoiceIsStale = staleCheck[0].is_stale;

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
  // Preserve the legacy array response when pagination is not requested.
  const paginated =
    query.page !== undefined || query.limit !== undefined;

  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(
    100,
    Math.max(1, Number.parseInt(query.limit, 10) || 50),
  );
  const offset = (page - 1) * limit;

  const search = String(query.search || "").trim();
  const searchTerm = `%${search}%`;
  const invoiceDigits = `%${search.replace(/\D/g, "")}%`;

  const filters = `
    WHERE i.hotel_id = $1
      AND ($2::date IS NULL OR i.generated_at >= $2)
      AND ($3::date IS NULL OR i.generated_at < $3::date + 1)
      AND (
        $4 = ''
        OR g.full_name ILIKE $5
        OR r.room_number::text ILIKE $5
        OR i.booking_id::text ILIKE $5
        OR ni.display_invoice_number::text ILIKE $5
        OR (
          $6 <> '%%'
          AND ni.display_invoice_number::text ILIKE $6
        )
      )
  `;

  const numberedInvoices = `
    WITH numbered_invoices AS (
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
  `;

  const joins = `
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
  `;

  const values = [
    hotelId,
    query.from || null,
    query.to || null,
    search,
    searchTerm,
    invoiceDigits,
  ];

  const paginationSql = paginated
    ? "LIMIT $7 OFFSET $8"
    : "";

  const invoiceQuery = `
    ${numberedInvoices}
    SELECT
      i.invoice_id,
      ni.display_invoice_number,
      i.booking_id,
      i.subtotal,
      i.gst,
      i.gst_percent,
      i.discount,
      i.grand_total,
      i.room_charge,
      i.food_charge,
      i.additional_charge,
      i.charge_breakdown,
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
    ${joins}
    ${filters}
    ORDER BY i.generated_at DESC, i.invoice_id DESC
    ${paginationSql}
  `;

  const invoiceValues = paginated
    ? [...values, limit, offset]
    : values;

  const { rows } = await pool.query(invoiceQuery, invoiceValues);

  // Legacy callers, such as Dashboard, continue receiving an array.
  if (!paginated) {
    return rows;
  }

  // Billing page receives paginated data and metadata.
  const { rows: countRows } = await pool.query(
    `
      ${numberedInvoices}
      SELECT COUNT(*)::int AS total
      ${joins}
      ${filters}
    `,
    values,
  );

  const total = countRows[0]?.total ?? 0;

  return {
    data: rows,
    meta: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  };
}

export async function getInvoicePdfData(bookingId, hotelId) {
  // getInvoiceByBooking is already tenant-scoped and returns
  // the immutable invoice-time hotel details.
  return getInvoiceByBooking(bookingId, hotelId);
}
