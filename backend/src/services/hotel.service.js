import { pool } from "../config/db.js";
import { notFoundError } from "../middleware/error.js";
import { buildUpdate } from "../utils/sql.js";


const BRANDING_COLUMNS = `
  hotel_id,
  hotel_name,
  slug,
  logo_url,
  theme_preset,
  primary_color,
  accent_color,
  hotel_address,
  hotel_phone,
  gstin,
  state,
  updated_at
`;


/**
 * Return branding for the authenticated hotel only.
 * hotelId must come from req.user.hotel_id.
 */
export async function getHotelBranding(hotelId) {
  const { rows } = await pool.query(
    `SELECT ${BRANDING_COLUMNS}
       FROM hotels
      WHERE hotel_id = $1`,
    [hotelId]
  );

  if (!rows[0]) {
    throw notFoundError("Hotel not found.");
  }

  return rows[0];
}

/**
 * Update branding for the authenticated hotel only.
 * The caller cannot choose another hotel_id.
 */
export async function updateHotelBranding(data, hotelId) {

  const allowed = [
    "hotel_name",
    "logo_url",
    "theme_preset",
    "primary_color",
    "accent_color",
    "hotel_address",
    "hotel_phone",
    "gstin",
    "state",
  ];


  const { clause, values } = buildUpdate(allowed, data, 1);

  const { rows } = await pool.query(
    `UPDATE hotels
        SET ${clause},
            updated_at = CURRENT_TIMESTAMP
      WHERE hotel_id = $1
      RETURNING ${BRANDING_COLUMNS}`,
    [hotelId, ...values]
  );

  if (!rows[0]) {
    throw notFoundError("Hotel not found.");
  }

  return rows[0];
}



/**
 * Update the authenticated hotel's logo URL.
 */
/**
 * Replace the authenticated hotel's logo.
 * Returns the previous Cloudinary public_id for cleanup.
 */
export async function updateHotelLogo(logoUrl, publicId, hotelId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const { rows: existingRows } = await client.query(
      `SELECT logo_public_id
         FROM hotels
        WHERE hotel_id = $1
        FOR UPDATE`,
      [hotelId]
    );

    if (!existingRows[0]) {
      throw notFoundError("Hotel not found.");
    }

    const oldLogoPublicId = existingRows[0].logo_public_id;

    const { rows } = await client.query(
      `UPDATE hotels
          SET logo_url = $2,
              logo_public_id = $3,
              updated_at = CURRENT_TIMESTAMP
        WHERE hotel_id = $1
        RETURNING ${BRANDING_COLUMNS}`,
      [hotelId, logoUrl, publicId]
    );

    await client.query("COMMIT");

    return {
      branding: rows[0],
      oldLogoPublicId,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}



/**
 * Remove the authenticated hotel's logo.
 */
export async function removeHotelLogo(hotelId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const { rows: existingRows } = await client.query(
      `SELECT logo_public_id
         FROM hotels
        WHERE hotel_id = $1
        FOR UPDATE`,
      [hotelId]
    );

    if (!existingRows[0]) {
      throw notFoundError("Hotel not found.");
    }

    const oldLogoPublicId = existingRows[0].logo_public_id;

    const { rows } = await client.query(
      `UPDATE hotels
          SET logo_url = NULL,
              logo_public_id = NULL,
              updated_at = CURRENT_TIMESTAMP
        WHERE hotel_id = $1
        RETURNING ${BRANDING_COLUMNS}`,
      [hotelId]
    );

    await client.query("COMMIT");

    return {
      branding: rows[0],
      oldLogoPublicId,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}



export async function getHotelBookingEngineSettings(hotelId) {
  const { rows } = await pool.query(
    `SELECT
       public_booking_enabled,
       public_confirmation_mode,
       public_payment_mode,
       public_deposit_percent,
       public_booking_window_days,
       public_max_rooms_per_booking
     FROM hotels
     WHERE hotel_id = $1`,
    [hotelId]
  );

  if (!rows[0]) {
    throw notFoundError("Hotel not found.");
  }

  return rows[0];
}

export async function updateHotelBookingEngineSettings(data, hotelId) {
  const { rows } = await pool.query(
    `UPDATE hotels
        SET
          public_booking_enabled = $2,
          public_confirmation_mode = $3,
          public_payment_mode = $4,
          public_deposit_percent = $5,
          public_booking_window_days = $6,
          public_max_rooms_per_booking = $7,
          updated_at = CURRENT_TIMESTAMP
      WHERE hotel_id = $1
      RETURNING
        public_booking_enabled,
        public_confirmation_mode,
        public_payment_mode,
        public_deposit_percent,
        public_booking_window_days,
        public_max_rooms_per_booking`,
    [
      hotelId,
      data.public_booking_enabled,
      data.public_confirmation_mode,
      data.public_payment_mode,
      data.public_deposit_percent,
      data.public_booking_window_days,
      data.public_max_rooms_per_booking,
    ]
  );

  if (!rows[0]) {
    throw notFoundError("Hotel not found.");
  }

  return rows[0];
}
