CREATE TABLE channel_credentials (
    credential_id BIGSERIAL PRIMARY KEY,

    hotel_id INTEGER NOT NULL,
    channel_id INTEGER NOT NULL,

    credentials_ciphertext BYTEA NOT NULL,
    encryption_nonce BYTEA NOT NULL,
    encryption_auth_tag BYTEA NOT NULL,

    key_version SMALLINT NOT NULL DEFAULT 1,

    last_verified_at TIMESTAMP,
    last_verification_error TEXT,

    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT uq_channel_credentials_channel
        UNIQUE (hotel_id, channel_id),

    CONSTRAINT fk_channel_credentials_channel
        FOREIGN KEY (hotel_id, channel_id)
        REFERENCES hotel_channels (hotel_id, channel_id)
        ON DELETE CASCADE,

    CONSTRAINT chk_channel_credentials_nonce
        CHECK (octet_length(encryption_nonce) = 12),

    CONSTRAINT chk_channel_credentials_auth_tag
        CHECK (octet_length(encryption_auth_tag) = 16),

    CONSTRAINT chk_channel_credentials_ciphertext
        CHECK (octet_length(credentials_ciphertext) > 0),

    CONSTRAINT chk_channel_credentials_key_version
        CHECK (key_version > 0)
);

CREATE INDEX idx_channel_credentials_hotel
    ON channel_credentials (hotel_id);