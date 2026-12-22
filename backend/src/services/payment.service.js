/**
 * Payments.
 *
 * Two rules govern this whole file:
 *
 *  1. FINANCIAL ROWS ARE NEVER DELETED OR REWRITTEN. A refund does not erase
 *     a payment; it changes its status and records who did it, when and why.
 *     The original amount, method, reference and timestamp stay exactly as
 *     they were. "It was refunded" and "it never happened" must never look
 *     the same in the database.
 *
 *  2. THE BALANCE IS DERIVED, NEVER STORED - and it is derived by exactly one
 *     function, lib/billing.js. This service used to compute its own, which
 *     is how the guard protecting the money ended up disagreeing with the
 *     figure shown on screen.
 */
import { pool } from "../config/db.js";
import {
  notFoundError,
  badRequest,
  conflict,
} from "../middleware/error.js";
import { settlementFor } from "../lib/billing.js";

const COLUMNS = `payment_id, booking_id, amount, payment_method, payment_status,
                 transaction_id, paid_at, status_changed_at, status_changed_by,
                 status_reason, recorded_by`;

/**
 * Which payment status may follow which.
 *
 *   Pending   -> Completed | Failed     (a gateway result arrives)
 *   Completed -> Refunded               (money goes back)
 *   Failed    -> nothing                (retry means a NEW payment row)
 *   Refunded  -> nothing                (final)
 *
 * The bug this fixes: createPayment validated carefully, then the status
 * endpoint let any value be written over any other - Refunded back to
 * Completed, Failed to Completed - each one silently changing the balance.
 */
export const PAYMENT_TRANSITIONS = {
  Pending: ["Completed", "Failed"],
  Completed: ["Refunded"],
  Failed: [],
  Refunded: [],
};

export async function bookingBalance(bookingId, hotelId) {
  const client = await pool.connect();

  try {
    return await settlementFor(client, bookingId, hotelId);
  } finally {
    client.release();
  }
}

/**
 * Take a payment.
 *
 * The balance is read under FOR UPDATE on the booking row, in the same
 * transaction as the insert. Without that lock two payments landing at the
 * same instant both read the same balance and both are accepted.
 */
export async function createPayment(data, actor = null, hotelId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const state = await settlementFor(
      client,
      data.booking_id,
      hotelId,
      { forUpdate: true }
    );

    if (state.booking_status === "Cancelled") {
      throw conflict("A cancelled booking cannot take a payment.");
    }

    /**
     * Overpayment is a data-entry error, not a tip. Only a payment that will
     * COUNT toward the balance is checked - a Pending row has not moved any
     * money yet, and is checked when it completes.
     *
     * The comparison is done by Postgres in exact decimal, not in JavaScript.
     */
    if (data.payment_status === "Completed") {
      const { rows } = await client.query(
        `SELECT $1::numeric > $2::numeric AS too_much`,
        [data.amount, state.balance]
      );

      if (rows[0].too_much) {
        throw badRequest(
          `Payment of ${data.amount} exceeds the outstanding balance of ${state.balance}.`
        );
      }
    }

    const { rows } = await client.query(
      `INSERT INTO payments
         (hotel_id, booking_id, amount, payment_method, payment_status,
          transaction_id, recorded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING ${COLUMNS}`,
      [
        hotelId,
        data.booking_id,
        data.amount,
        data.payment_method,
        data.payment_status,
        data.transaction_id,
        actor?.user_id ?? null,
      ]
    );

    await client.query("COMMIT");
    return rows[0];
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error(`Seed rollback failed: ${rollbackError.message}`);
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function listPayments(query = {}, hotelId) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(
    100,
    Math.max(1, Number.parseInt(query.limit, 10) || 50),
  );
  const offset = (page - 1) * limit;

  const search = String(query.search || "").trim();
  const searchTerm = `%${search}%`;

  const filters = `
    WHERE p.hotel_id = $1
      AND ($2::int IS NULL OR p.booking_id = $2)
      AND ($3::text IS NULL OR p.payment_status = $3)
      AND ($4::text IS NULL OR p.payment_method = $4)
      AND (
        $5 = ''
        OR g.full_name ILIKE $6
        OR r.room_number::text ILIKE $6
        OR p.booking_id::text ILIKE $6
        OR p.payment_id::text ILIKE $6
        OR COALESCE(p.transaction_id, '') ILIKE $6
        OR p.payment_method ILIKE $6
        OR p.payment_status ILIKE $6
      )
  `;

  const joins = `
    FROM payments p
    JOIN bookings b
      ON b.booking_id = p.booking_id
     AND b.hotel_id = p.hotel_id
    JOIN guests g
      ON g.guest_id = b.guest_id
     AND g.hotel_id = b.hotel_id
    JOIN rooms r
      ON r.room_id = b.room_id
     AND r.hotel_id = b.hotel_id
    LEFT JOIN users u
      ON u.user_id = p.recorded_by
     AND u.hotel_id = p.hotel_id
  `;

  const values = [
    hotelId,
    query.booking_id ? Number(query.booking_id) : null,
    query.payment_status || null,
    query.payment_method || null,
    search,
    searchTerm,
  ];

  const [{ rows }, { rows: countRows }] = await Promise.all([
    pool.query(
      `SELECT
         p.payment_id,
         p.booking_id,
         p.amount,
         p.payment_method,
         p.payment_status,
         p.transaction_id,
         p.paid_at,
         p.status_changed_at,
         p.status_reason,
         g.full_name AS guest_name,
         r.room_number,
         u.full_name AS recorded_by_name
       ${joins}
       ${filters}
       ORDER BY p.paid_at DESC, p.payment_id DESC
       LIMIT $7 OFFSET $8`,
      [...values, limit, offset],
    ),

    pool.query(
      `SELECT COUNT(*)::int AS total
       ${joins}
       ${filters}`,
      values,
    ),
  ]);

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

export async function getPayment(paymentId, hotelId) {
  const { rows } = await pool.query(
    `SELECT ${COLUMNS}
       FROM payments
      WHERE payment_id = $1
        AND hotel_id = $2`,
    [paymentId, hotelId]
  );

  if (!rows[0]) {
    throw notFoundError(`No payment with id ${paymentId}.`);
  }

  return rows[0];
}

/**
 * Change a payment's status - the only way a payment is ever modified.
 *
 * Nothing else about the row can change: not the amount, not the method, not
 * the reference, not the timestamp. Those are what happened. Only the status
 * moves, along with a record of who moved it and why.
 */

export async function setPaymentStatus(
  paymentId,
  { payment_status, reason },
  actor = null,
  hotelId
) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // First identify the booking. Do not lock the payment row yet:
    // all financial operations must acquire locks in booking -> payment order.
    const { rows: identity } = await client.query(
      `SELECT booking_id
         FROM payments
        WHERE payment_id = $1
          AND hotel_id = $2`,
      [paymentId, hotelId]
    );

    if (!identity[0]) {
      throw notFoundError(`No payment with id ${paymentId}.`);
    }

    // Lock the booking first. This serializes payment changes with
    // createPayment() and the automatic checkout process.
    const state = await settlementFor(
      client,
      identity[0].booking_id,
      hotelId,
      { forUpdate: true }
    );

    // Now lock and re-read the payment after obtaining the booking lock.
    const { rows: current } = await client.query(
      `SELECT payment_id, booking_id, amount, payment_status
         FROM payments
        WHERE payment_id = $1
          AND hotel_id = $2
        FOR UPDATE`,
      [paymentId, hotelId]
    );

    if (!current[0]) {
      throw notFoundError(`No payment with id ${paymentId}.`);
    }

    const from = current[0].payment_status;

    if (from === payment_status) {
      throw badRequest(`This payment is already ${from}.`);
    }

    const allowed = PAYMENT_TRANSITIONS[from] ?? [];

    if (!allowed.includes(payment_status)) {
      throw badRequest(
        allowed.length
          ? `A ${from} payment cannot become ${payment_status}. Allowed: ${allowed.join(", ")}.`
          : `A ${from} payment is final. Record a new payment instead.`
      );
    }

    // Completing a Pending payment is when it starts counting toward
    // the balance. Compare using Postgres exact decimal arithmetic.
    if (payment_status === "Completed") {
      const { rows } = await client.query(
        `SELECT $1::numeric > $2::numeric AS too_much`,
        [current[0].amount, state.balance]
      );

      if (rows[0].too_much) {
        throw badRequest(
          `Completing this payment of ${current[0].amount} would exceed the ` +
          `outstanding balance of ${state.balance}.`
        );
      }
    }

    if (payment_status === "Refunded" && !reason) {
      throw badRequest("A refund needs a reason.");
    }

    const { rows } = await client.query(
      `UPDATE payments
          SET payment_status = $3,
              status_changed_at = NOW(),
              status_changed_by = $4,
              status_reason = $5
        WHERE payment_id = $1
          AND hotel_id = $2
        RETURNING ${COLUMNS}`,
      [
        paymentId,
        hotelId,
        payment_status,
        actor?.user_id ?? null,
        reason ?? null,
      ]
    );

    await client.query("COMMIT");
    return rows[0];
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      console.error(err)
    }

    throw err;
  } finally {
    client.release();
  }
}