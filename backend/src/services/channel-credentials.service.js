import { pool } from "../config/db.js";
import { badRequest } from "../middleware/error.js";

import {
  encryptChannelCredentials,
  decryptChannelCredentials
} from "../lib/channel-credentials.crypto.js";

async function findChannel(provider, hotelId) {
  const { rows } = await pool.query(
    `
    SELECT channel_id
    FROM hotel_channels
    WHERE hotel_id = $1
      AND provider = $2
    LIMIT 1
    `,
    [hotelId, provider]
  );

  if (!rows.length) {
    throw badRequest(
      "Channel configuration must be created before saving credentials."
    );
  }

  return rows[0];
}

// Internal-only: retrieve and decrypt credentials for provider authentication.
export async function getDecryptedChannelCredentials(
  provider,
  hotelId
) {
  const channel = await findChannel(provider, hotelId);

  const { rows } = await pool.query(
    `
    SELECT
      credentials_ciphertext,
      encryption_nonce,
      encryption_auth_tag,
      key_version
    FROM channel_credentials
    WHERE hotel_id = $1
      AND channel_id = $2
    LIMIT 1
    `,
    [hotelId, channel.channel_id]
  );

  if (!rows.length) {
    throw badRequest("Channel credentials are not configured.");
  }

  return decryptChannelCredentials(rows[0], {
    hotelId,
    channelId: channel.channel_id,
  });
}

export async function saveChannelCredentials(
  provider,
  hotelId,
  credentials
) {
  const channel = await findChannel(provider, hotelId);

  const encrypted = encryptChannelCredentials(
    credentials,
    {
      hotelId,
      channelId: channel.channel_id,
    }
  );

  const { rows } = await pool.query(
    `
    INSERT INTO channel_credentials (
      hotel_id,
      channel_id,
      credentials_ciphertext,
      encryption_nonce,
      encryption_auth_tag,
      key_version,
      last_verified_at,
      last_verification_error
    )
    VALUES ($1, $2, $3, $4, $5, $6, NULL, NULL)

    ON CONFLICT (hotel_id, channel_id)
    DO UPDATE SET
      credentials_ciphertext = EXCLUDED.credentials_ciphertext,
      encryption_nonce = EXCLUDED.encryption_nonce,
      encryption_auth_tag = EXCLUDED.encryption_auth_tag,
      key_version = EXCLUDED.key_version,
      last_verified_at = NULL,
      last_verification_error = NULL,
      updated_at = CURRENT_TIMESTAMP

    RETURNING
      credential_id,
      created_at,
      updated_at
    `,
    [
      hotelId,
      channel.channel_id,
      encrypted.credentials_ciphertext,
      encrypted.encryption_nonce,
      encrypted.encryption_auth_tag,
      encrypted.key_version,
    ]
  );

  return {
    configured: true,
    credential_id: rows[0].credential_id,
    created_at: rows[0].created_at,
    updated_at: rows[0].updated_at,
  };
}

export async function getChannelCredentialsStatus(
  provider,
  hotelId
) {
  const channel = await findChannel(provider, hotelId);

  const { rows } = await pool.query(
    `
    SELECT
      credential_id,
      last_verified_at,
      created_at,
      updated_at
    FROM channel_credentials
    WHERE hotel_id = $1
      AND channel_id = $2
    LIMIT 1
    `,
    [hotelId, channel.channel_id]
  );

  if (!rows.length) {
    return {
      provider,
      configured: false,
      verification_status: "not_configured",
      last_verified_at: null,
    };
  }

  const credential = rows[0];

  return {
    provider,
    configured: true,
    verification_status: credential.last_verified_at
      ? "verified"
      : "not_verified",
    last_verified_at: credential.last_verified_at,
    created_at: credential.created_at,
    updated_at: credential.updated_at,
  };
}

export async function deleteChannelCredentials(
  provider,
  hotelId
) {
  const channel = await findChannel(provider, hotelId);

  const { rowCount } = await pool.query(
    `
    DELETE FROM channel_credentials
    WHERE hotel_id = $1
      AND channel_id = $2
    `,
    [hotelId, channel.channel_id]
  );

  return {
    provider,
    deleted: rowCount > 0,
  };
}