-- 034: Central provider accounts for multi-tenant Channel Manager.
-- Existing tenant credentials and channel data are preserved.

CREATE TABLE channel_provider_accounts (
  provider_account_id BIGSERIAL PRIMARY KEY,

  provider VARCHAR(30) NOT NULL
    CHECK (provider IN ('BookingCom', 'Expedia')),

  account_label VARCHAR(120) NOT NULL,

  account_type VARCHAR(30) NOT NULL DEFAULT 'machine_account'
    CHECK (
      account_type IN (
        'machine_account',
        'oauth_client',
        'api_key',
        'other'
      )
    ),

  status VARCHAR(20) NOT NULL DEFAULT 'not_configured'
    CHECK (
      status IN (
        'not_configured',
        'configured',
        'verified',
        'error',
        'disabled'
      )
    ),

  -- Encrypted credentials only.
  credentials_ciphertext BYTEA,
  encryption_nonce BYTEA,
  encryption_auth_tag BYTEA,
  key_version SMALLINT,

  last_verified_at TIMESTAMP,
  last_verification_error_code VARCHAR(80),

  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT channel_provider_accounts_provider_label_unique
    UNIQUE (provider, account_label),

  CONSTRAINT channel_provider_accounts_provider_id_unique
    UNIQUE (provider, provider_account_id),

  CONSTRAINT channel_provider_accounts_credentials_check
    CHECK (
      (
        credentials_ciphertext IS NULL
        AND encryption_nonce IS NULL
        AND encryption_auth_tag IS NULL
        AND key_version IS NULL
      )
      OR
      (
        credentials_ciphertext IS NOT NULL
        AND octet_length(credentials_ciphertext) > 0
        AND encryption_nonce IS NOT NULL
        AND octet_length(encryption_nonce) = 12
        AND encryption_auth_tag IS NOT NULL
        AND octet_length(encryption_auth_tag) = 16
        AND key_version IS NOT NULL
        AND key_version > 0
      )
    ),

  CONSTRAINT channel_provider_accounts_verified_check
    CHECK (
      status <> 'verified'
      OR last_verified_at IS NOT NULL
    )
);

CREATE INDEX idx_channel_provider_accounts_provider_status
  ON channel_provider_accounts(provider, status);


-- Link each tenant's OTA channel to a central provider account.
-- Nullable to preserve all existing channel records.

ALTER TABLE hotel_channels
  ADD COLUMN provider_account_id BIGINT;

ALTER TABLE hotel_channels
  ADD CONSTRAINT hotel_channels_provider_account_fkey
  FOREIGN KEY (provider, provider_account_id)
  REFERENCES channel_provider_accounts(provider, provider_account_id)
  ON DELETE RESTRICT;

CREATE INDEX idx_hotel_channels_provider_account
  ON hotel_channels(provider_account_id)
  WHERE provider_account_id IS NOT NULL;