
import { pool } from "../config/db.js";
import {
  notFoundError,
  conflict,
} from "../middleware/error.js";

async function findChannel(client, provider, hotelId) {
  const { rows } = await client.query(
    `SELECT channel_id
       FROM hotel_channels
      WHERE hotel_id = $1 AND provider = $2`,
    [hotelId, provider]
  );

  if (!rows.length) {
    throw notFoundError("Channel settings not found. Configure the channel first.");
  }

  return rows[0].channel_id;
}

function handleDuplicateError(error) {
  if (error.code === "23505") {
    throw conflict(
      "This room type or external room type is already mapped for this channel."
    );
  }
  throw error;
}

export async function listRoomMappings(provider, hotelId) {
  const channelId = await findChannel(pool, provider, hotelId);

  const { rows } = await pool.query(
    `SELECT
       mapping_id,
       room_type,
       external_room_type_id,
       external_room_type_name,
       is_active,
       created_at,
       updated_at
     FROM channel_room_mappings
     WHERE hotel_id = $1 AND channel_id = $2
     ORDER BY room_type`,
    [hotelId, channelId]
  );

  return { provider, mappings: rows };
}

export async function createRoomMapping(provider, hotelId, data) {
  try {
    const channelId = await findChannel(pool, provider, hotelId);

    const { rows } = await pool.query(
      `INSERT INTO channel_room_mappings (
         hotel_id,
         channel_id,
         room_type,
         external_room_type_id,
         external_room_type_name,
         is_active
       )
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING
         mapping_id,
         room_type,
         external_room_type_id,
         external_room_type_name,
         is_active,
         created_at,
         updated_at`,
      [
        hotelId,
        channelId,
        data.room_type,
        data.external_room_type_id,
        data.external_room_type_name,
        data.is_active,
      ]
    );

    return rows[0];
  } catch (error) {
    handleDuplicateError(error);
  }
}

export async function updateRoomMapping(
  provider,
  hotelId,
  mappingId,
  data
) {
  try {
    const channelId = await findChannel(pool, provider, hotelId);

    const allowedFields = [
      "external_room_type_id",
      "external_room_type_name",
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
      `UPDATE channel_room_mappings
          SET ${updates.join(", ")}
        WHERE mapping_id = $1
          AND hotel_id = $2
          AND channel_id = $3
        RETURNING
          mapping_id,
          room_type,
          external_room_type_id,
          external_room_type_name,
          is_active,
          created_at,
          updated_at`,
      values
    );

    if (!rows.length) {
      throw notFoundError("Room mapping not found.");
    }

    return rows[0];
  } catch (error) {
    handleDuplicateError(error);
  }
}

export async function deleteRoomMapping(
  provider,
  hotelId,
  mappingId
) {
  const channelId = await findChannel(pool, provider, hotelId);

  const { rows } = await pool.query(
    `DELETE FROM channel_room_mappings
      WHERE mapping_id = $1
        AND hotel_id = $2
        AND channel_id = $3
      RETURNING mapping_id`,
    [mappingId, hotelId, channelId]
  );

  if (!rows.length) {
    throw notFoundError("Room mapping not found.");
  }

  return { message: "Room mapping deleted successfully." };
}
