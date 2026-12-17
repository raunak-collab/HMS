import { pool } from "../config/db.js";
import {
  notFoundError,
  conflict,
} from "../middleware/error.js";

async function findChannel(client, provider, hotelId) {
  const { rows } = await client.query(
    `SELECT channel_id
       FROM hotel_channels
      WHERE hotel_id = $1
        AND provider = $2`,
    [hotelId, provider]
  );

  if (!rows.length) {
    throw notFoundError(
      "Channel settings not found. Configure the channel first."
    );
  }

  return rows[0].channel_id;
}

async function ensureRatePlanExists(client, hotelId, ratePlanId) {
  const { rows } = await client.query(
    `SELECT rate_plan_id
       FROM rate_plans
      WHERE hotel_id = $1
        AND rate_plan_id = $2`,
    [hotelId, ratePlanId]
  );

  if (!rows.length) {
    throw notFoundError("Rate plan not found for this hotel.");
  }
}

function handleDuplicateError(error) {
  if (error.code === "23505") {
    throw conflict(
      "This rate plan or external rate plan is already mapped for this channel."
    );
  }

  throw error;
}

const MAPPING_COLUMNS = `
  crm.mapping_id,
  crm.rate_plan_id,
  rp.name AS rate_plan_name,
  rp.code AS rate_plan_code,
  rp.room_type,
  rp.is_active AS rate_plan_active,
  crm.external_rate_plan_id,
  crm.external_rate_plan_name,
  crm.is_active AS mapping_active,
  crm.created_at,
  crm.updated_at
`;

export async function listRatePlanMappings(provider, hotelId) {
  const channelId = await findChannel(pool, provider, hotelId);

  const { rows } = await pool.query(
    `SELECT ${MAPPING_COLUMNS}
       FROM channel_rate_plan_mappings crm
       JOIN rate_plans rp
         ON rp.hotel_id = crm.hotel_id
        AND rp.rate_plan_id = crm.rate_plan_id
      WHERE crm.hotel_id = $1
        AND crm.channel_id = $2
      ORDER BY rp.name, rp.rate_plan_id`,
    [hotelId, channelId]
  );

  return {
    provider,
    mappings: rows,
  };
}

export async function createRatePlanMapping(
  provider,
  hotelId,
  data
) {
  try {
    const channelId = await findChannel(pool, provider, hotelId);

    await ensureRatePlanExists(
      pool,
      hotelId,
      data.rate_plan_id
    );

    const { rows } = await pool.query(
      `INSERT INTO channel_rate_plan_mappings (
         hotel_id,
         channel_id,
         rate_plan_id,
         external_rate_plan_id,
         external_rate_plan_name,
         is_active
       )
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING
         mapping_id,
         rate_plan_id,
         external_rate_plan_id,
         external_rate_plan_name,
         is_active,
         created_at,
         updated_at`,
      [
        hotelId,
        channelId,
        data.rate_plan_id,
        data.external_rate_plan_id,
        data.external_rate_plan_name,
        data.is_active,
      ]
    );

    return rows[0];
  } catch (error) {
    handleDuplicateError(error);
  }
}

export async function updateRatePlanMapping(
  provider,
  hotelId,
  mappingId,
  data
) {
  try {
    const channelId = await findChannel(pool, provider, hotelId);

    const allowedFields = [
      "external_rate_plan_id",
      "external_rate_plan_name",
      "is_active",
    ];

    const updates = [];
    const values = [mappingId, hotelId, channelId];

    for (const field of allowedFields) {
      if (Object.hasOwn(data, field)) {
        values.push(data[field]);
        updates.push(`${field} = $${values.length}`);
      }
    }

    updates.push("updated_at = CURRENT_TIMESTAMP");

    const { rows } = await pool.query(
      `UPDATE channel_rate_plan_mappings
          SET ${updates.join(", ")}
        WHERE mapping_id = $1
          AND hotel_id = $2
          AND channel_id = $3
        RETURNING
          mapping_id,
          rate_plan_id,
          external_rate_plan_id,
          external_rate_plan_name,
          is_active,
          created_at,
          updated_at`,
      values
    );

    if (!rows.length) {
      throw notFoundError("Rate plan mapping not found.");
    }

    return rows[0];
  } catch (error) {
    handleDuplicateError(error);
  }
}

export async function deleteRatePlanMapping(
  provider,
  hotelId,
  mappingId
) {
  const channelId = await findChannel(pool, provider, hotelId);

  const { rows } = await pool.query(
    `DELETE FROM channel_rate_plan_mappings
      WHERE mapping_id = $1
        AND hotel_id = $2
        AND channel_id = $3
      RETURNING mapping_id`,
    [mappingId, hotelId, channelId]
  );

  if (!rows.length) {
    throw notFoundError("Rate plan mapping not found.");
  }

  return {
    message: "Rate plan mapping deleted successfully.",
  };
}