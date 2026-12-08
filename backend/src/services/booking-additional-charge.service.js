
import { pool } from "../config/db.js";
import {
  notFoundError,
  conflict,
} from "../middleware/error.js";

async function lockEditableBooking(client, bookingId, hotelId) {
  const { rows } = await client.query(
    `SELECT booking_id, booking_status
       FROM bookings
      WHERE booking_id = $1
        AND hotel_id = $2
      FOR UPDATE`,
    [bookingId, hotelId]
  );

  if (!rows[0]) {
    throw notFoundError(`No booking with id ${bookingId}.`);
  }

  if (rows[0].booking_status === "Cancelled") {
    throw conflict("Additional charges cannot be changed on a cancelled booking.");
  }

  const { rows: invoices } = await client.query(
    `SELECT invoice_id
       FROM invoices
      WHERE booking_id = $1
        AND hotel_id = $2
      LIMIT 1`,
    [bookingId, hotelId]
  );

  if (invoices[0]) {
    throw conflict(
      "Additional charges cannot be changed after an invoice has been generated."
    );
  }

  return rows[0];
}

async function recordAudit(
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
       (
         booking_id,
         action,
         previous_data,
         new_data,
         reason,
         changed_by
       )
     VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, $6)`,
    [
      bookingId,
      action,
      previousData == null ? null : JSON.stringify(previousData),
      newData == null ? null : JSON.stringify(newData),
      reason,
      actorId ?? null,
    ]
  );
}

async function inTransaction(work) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function listAdditionalCharges(bookingId, hotelId) {
  const client = await pool.connect();

  try {
    const { rows: bookings } = await client.query(
      `SELECT booking_id
         FROM bookings
        WHERE booking_id = $1
          AND hotel_id = $2`,
      [bookingId, hotelId]
    );

    if (!bookings[0]) {
      throw notFoundError(`No booking with id ${bookingId}.`);
    }

    const { rows: charges } = await client.query(
      `SELECT
         charge_id,
         booking_id,
         charge_type,
         description,
         charge_date,
         quantity,
         unit_price,
         total_amount,
         charge_status,
         notes,
         created_by,
         updated_by,
         created_at,
         updated_at
       FROM booking_additional_charges
       WHERE booking_id = $1
       ORDER BY created_at DESC, charge_id DESC`,
      [bookingId]
    );

    const { rows: audit } = await client.query(
      `SELECT
         a.audit_id,
         a.action,
         a.previous_data,
         a.new_data,
         a.reason,
         a.changed_by,
         a.created_at,
         u.full_name AS changed_by_name
       FROM booking_pricing_audit a
       LEFT JOIN users u
         ON u.user_id = a.changed_by
        AND u.hotel_id = $2
       WHERE a.booking_id = $1
         AND a.action IN (
           'AdditionalChargeAdded',
           'AdditionalChargeUpdated',
           'AdditionalChargeVoided'
         )
       ORDER BY a.created_at DESC, a.audit_id DESC`,
      [bookingId, hotelId]
    );

    return {
      booking_id: bookingId,
      charges,
      audit,
    };
  } finally {
    client.release();
  }
}

export async function addAdditionalCharge(
  bookingId,
  data,
  hotelId,
  actorId
) {
  return inTransaction(async (client) => {
    await lockEditableBooking(client, bookingId, hotelId);

    const { rows } = await client.query(
      `INSERT INTO booking_additional_charges
         (
           booking_id,
           charge_type,
           description,
           charge_date,
           quantity,
           unit_price,
           total_amount,
           notes,
           created_by,
           updated_by
         )
       VALUES (
         $1, $2, $3, $4, $5::numeric, $6::numeric,
         ROUND($5::numeric * $6::numeric, 2),
         $7, $8, $8
       )
       RETURNING *`,
      [
        bookingId,
        data.charge_type,
        data.description,
        data.charge_date,
        data.quantity,
        data.unit_price,
        data.notes,
        actorId,
      ]
    );

    await recordAudit(
      client,
      bookingId,
      "AdditionalChargeAdded",
      null,
      rows[0],
      data.reason,
      actorId
    );

    return rows[0];
  });
}

export async function updateAdditionalCharge(
  bookingId,
  chargeId,
  data,
  hotelId,
  actorId
) {
  return inTransaction(async (client) => {
    await lockEditableBooking(client, bookingId, hotelId);

    const { rows: existingRows } = await client.query(
      `SELECT *
         FROM booking_additional_charges
        WHERE charge_id = $1
          AND booking_id = $2
          AND charge_status = 'Active'
        FOR UPDATE`,
      [chargeId, bookingId]
    );

    const existing = existingRows[0];

    if (!existing) {
      throw notFoundError(`No active additional charge with id ${chargeId}.`);
    }

    const updated = {
      charge_type: data.charge_type ?? existing.charge_type,
      description: data.description ?? existing.description,
      charge_date:
        data.charge_date === undefined
          ? existing.charge_date
          : data.charge_date,
      quantity: data.quantity ?? existing.quantity,
      unit_price: data.unit_price ?? existing.unit_price,
      notes: data.notes === undefined ? existing.notes : data.notes,
    };

    const { rows } = await client.query(
      `UPDATE booking_additional_charges
          SET charge_type = $3,
              description = $4,
              charge_date = $5,
              quantity = $6::numeric,
              unit_price = $7::numeric,
              total_amount = ROUND($6::numeric * $7::numeric, 2),
              notes = $8,
              updated_by = $9,
              updated_at = CURRENT_TIMESTAMP
        WHERE charge_id = $1
          AND booking_id = $2
        RETURNING *`,
      [
        chargeId,
        bookingId,
        updated.charge_type,
        updated.description,
        updated.charge_date,
        updated.quantity,
        updated.unit_price,
        updated.notes,
        actorId,
      ]
    );

    await recordAudit(
      client,
      bookingId,
      "AdditionalChargeUpdated",
      existing,
      rows[0],
      data.reason,
      actorId
    );

    return rows[0];
  });
}

export async function voidAdditionalCharge(
  bookingId,
  chargeId,
  reason,
  hotelId,
  actorId
) {
  return inTransaction(async (client) => {
    await lockEditableBooking(client, bookingId, hotelId);

    const { rows: existingRows } = await client.query(
      `SELECT *
         FROM booking_additional_charges
        WHERE charge_id = $1
          AND booking_id = $2
          AND charge_status = 'Active'
        FOR UPDATE`,
      [chargeId, bookingId]
    );

    const existing = existingRows[0];

    if (!existing) {
      throw notFoundError(`No active additional charge with id ${chargeId}.`);
    }

    const { rows } = await client.query(
      `UPDATE booking_additional_charges
          SET charge_status = 'Voided',
              updated_by = $3,
              updated_at = CURRENT_TIMESTAMP
        WHERE charge_id = $1
          AND booking_id = $2
        RETURNING *`,
      [chargeId, bookingId, actorId]
    );

    await recordAudit(
      client,
      bookingId,
      "AdditionalChargeVoided",
      existing,
      rows[0],
      reason,
      actorId
    );

    return rows[0];
  });
}
