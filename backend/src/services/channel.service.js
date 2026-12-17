import { pool } from "../config/db.js";

const PROVIDERS = ["BookingCom", "Expedia"];

/**
 * Returns channel configuration and calculated readiness.
 *
 * Readiness is derived from:
 * - Channel enabled state
 * - OTA property identifier
 * - All room types currently used by the hotel being mapped
 * - All active rate plans being mapped
 *
 * Connection status is never inferred from mapping completeness.
 */
async function getChannelOverviewForProvider(
  provider,
  hotelId
) {
  const { rows } = await pool.query(
    `
    WITH hotel_room_types AS (
      SELECT DISTINCT room_type
      FROM rooms
      WHERE hotel_id = $1
    ),
    active_rate_plans AS (
      SELECT rate_plan_id
      FROM rate_plans
      WHERE hotel_id = $1
        AND is_active = TRUE
    )
    SELECT
      $2::text AS provider,

      hc.channel_id,
      COALESCE(hc.enabled, FALSE) AS enabled,

      COALESCE(
        hc.connection_status,
        'not_configured'
      ) AS connection_status,

      hc.external_property_id,
      hc.last_connected_at,

      (
        SELECT COUNT(*)::integer
        FROM hotel_room_types
      ) AS required_room_types,

      (
        SELECT COUNT(*)::integer
        FROM channel_room_mappings crm
        JOIN hotel_room_types hrt
          ON hrt.room_type = crm.room_type
        WHERE crm.hotel_id = $1
          AND crm.channel_id = hc.channel_id
          AND crm.is_active = TRUE
      ) AS mapped_room_types,

      (
        SELECT COUNT(*)::integer
        FROM active_rate_plans
      ) AS required_rate_plans,

      (
        SELECT COUNT(*)::integer
        FROM channel_rate_plan_mappings crpm
        JOIN active_rate_plans arp
          ON arp.rate_plan_id = crpm.rate_plan_id
        WHERE crpm.hotel_id = $1
          AND crpm.channel_id = hc.channel_id
          AND crpm.is_active = TRUE
      ) AS mapped_rate_plans

    FROM (SELECT 1) base
    LEFT JOIN hotel_channels hc
      ON hc.hotel_id = $1
     AND hc.provider = $2
    `,
    [hotelId, provider]
  );

  const channel = rows[0];

  const requiredRooms = channel.required_room_types;
  const mappedRooms = channel.mapped_room_types;

  const requiredPlans = channel.required_rate_plans;
  const mappedPlans = channel.mapped_rate_plans;

  let configurationStatus = "incomplete";

  if (
    requiredRooms > 0 &&
    requiredPlans > 0 &&
    mappedRooms === requiredRooms &&
    mappedPlans === requiredPlans &&
    channel.external_property_id
  ) {
    configurationStatus = "ready";
  }

  let status;

  if (!channel.enabled) {
    status = "disabled";
  } else if (channel.connection_status === "connected") {
    status = "connected";
  } else if (channel.connection_status === "error") {
    status = "error";
  } else if (configurationStatus === "ready") {
    status = "ready";
  } else {
    status = "setup_required";
  }

  return {
    provider: channel.provider,
    channel_id: channel.channel_id,
    enabled: channel.enabled,

    status,
    connection_status: channel.connection_status,
    configuration_status: configurationStatus,

    external_property_id:
      channel.external_property_id,

    last_connected_at:
      channel.last_connected_at,

    mappings: {
      room_types: {
        required: requiredRooms,
        mapped: mappedRooms,
        complete:
          requiredRooms > 0 &&
          mappedRooms === requiredRooms,
      },

      rate_plans: {
        required: requiredPlans,
        mapped: mappedPlans,
        complete:
          requiredPlans > 0 &&
          mappedPlans === requiredPlans,
      },
    },
  };
}

export async function listChannels(hotelId) {
  const channels = await Promise.all(
    PROVIDERS.map((provider) =>
      getChannelOverviewForProvider(
        provider,
        hotelId
      )
    )
  );

  return { channels };
}

export async function getChannelReadiness(
  provider,
  hotelId
) {
  const channel = await getChannelOverviewForProvider(
    provider,
    hotelId
  );

  return channel;
}

export async function updateChannelSettings(
  provider,
  hotelId,
  data
) {
  const { rows } = await pool.query(
    `
    INSERT INTO hotel_channels (
      hotel_id,
      provider,
      enabled,
      external_property_id
    )
    VALUES ($1, $2, $3, $4)

    ON CONFLICT (hotel_id, provider)
    DO UPDATE SET
      enabled = EXCLUDED.enabled,

      external_property_id =
        CASE
          WHEN $5::boolean
          THEN EXCLUDED.external_property_id
          ELSE hotel_channels.external_property_id
        END,

      updated_at = CURRENT_TIMESTAMP

    RETURNING
      channel_id,
      hotel_id,
      provider,
      enabled,
      connection_status,
      external_property_id,
      last_connected_at,
      created_at,
      updated_at
    `,
    [
      hotelId,
      provider,
      data.enabled,
      data.external_property_id,
      data.has_external_property_id,
    ]
  );

  return rows[0];
}
