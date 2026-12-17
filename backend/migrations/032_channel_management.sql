-- 032 Channel Management Foundation
--
-- Creates hotel-scoped OTA channel configuration, room mappings,
-- rate-plan mappings, synchronization jobs and synchronization logs.
--
-- IMPORTANT:
-- This migration does not connect to OTA providers or modify bookings,
-- rooms, rate plans, invoices, payments or historical pricing snapshots.
--
-- Provider credentials must be handled separately by a secure integration.

BEGIN;

-- ============================================================
-- 1. HOTEL CHANNEL CONFIGURATION
-- ============================================================

CREATE TABLE hotel_channels (
  channel_id SERIAL PRIMARY KEY,

  hotel_id INTEGER NOT NULL
    REFERENCES hotels(hotel_id),

  provider VARCHAR(30) NOT NULL
    CHECK (provider IN ('BookingCom', 'Expedia')),

  enabled BOOLEAN NOT NULL DEFAULT FALSE,

  connection_status VARCHAR(20) NOT NULL DEFAULT 'not_configured'
    CHECK (
      connection_status IN (
        'not_configured',
        'connected',
        'error'
      )
    ),

  -- Provider property identifier, if assigned.
  external_property_id VARCHAR(150),

  -- Non-sensitive provider configuration only.
  -- Never store passwords, API secrets or access tokens here.
  settings JSONB NOT NULL DEFAULT '{}'::JSONB
    CHECK (jsonb_typeof(settings) = 'object'),

  last_connected_at TIMESTAMP,
  last_error TEXT,

  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT hotel_channels_hotel_provider_unique
    UNIQUE (hotel_id, provider),

  CONSTRAINT hotel_channels_hotel_channel_unique
    UNIQUE (hotel_id, channel_id),

  CONSTRAINT hotel_channels_external_property_check
    CHECK (
      external_property_id IS NULL
      OR length(trim(external_property_id)) > 0
    )
);

CREATE INDEX idx_hotel_channels_hotel
  ON hotel_channels(hotel_id);

CREATE INDEX idx_hotel_channels_enabled
  ON hotel_channels(hotel_id, enabled);


-- ============================================================
-- 2. CHANNEL ROOM TYPE MAPPINGS
-- ============================================================

CREATE TABLE channel_room_mappings (
  mapping_id SERIAL PRIMARY KEY,

  hotel_id INTEGER NOT NULL,
  channel_id INTEGER NOT NULL,

  -- Existing HMS room_type values.
  room_type VARCHAR(30) NOT NULL
    CHECK (
      room_type IN ('Standard', 'Deluxe', 'Suite')
    ),

  -- Room type identifier supplied by the OTA.
  external_room_type_id VARCHAR(150) NOT NULL,

  external_room_type_name VARCHAR(150),

  is_active BOOLEAN NOT NULL DEFAULT TRUE,

  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT channel_room_mappings_channel_fkey
    FOREIGN KEY (hotel_id, channel_id)
    REFERENCES hotel_channels(hotel_id, channel_id)
    ON DELETE CASCADE,

  -- One HMS room type maps to one OTA room type per channel.
  CONSTRAINT channel_room_mappings_internal_unique
    UNIQUE (hotel_id, channel_id, room_type),

  -- An OTA room type cannot be assigned twice in one channel.
  CONSTRAINT channel_room_mappings_external_unique
    UNIQUE (hotel_id, channel_id, external_room_type_id),

  CONSTRAINT channel_room_mappings_external_id_check
    CHECK (length(trim(external_room_type_id)) > 0)
);

CREATE INDEX idx_channel_room_mappings_channel
  ON channel_room_mappings(hotel_id, channel_id);


-- ============================================================
-- 3. CHANNEL RATE PLAN MAPPINGS
-- ============================================================

CREATE TABLE channel_rate_plan_mappings (
  mapping_id SERIAL PRIMARY KEY,

  hotel_id INTEGER NOT NULL,
  channel_id INTEGER NOT NULL,
  rate_plan_id INTEGER NOT NULL,

  -- Rate plan identifier supplied by the OTA.
  external_rate_plan_id VARCHAR(150) NOT NULL,

  external_rate_plan_name VARCHAR(150),

  is_active BOOLEAN NOT NULL DEFAULT TRUE,

  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT channel_rate_mappings_channel_fkey
    FOREIGN KEY (hotel_id, channel_id)
    REFERENCES hotel_channels(hotel_id, channel_id)
    ON DELETE CASCADE,

  -- The rate plan must belong to the same hotel.
  CONSTRAINT channel_rate_mappings_rate_plan_fkey
    FOREIGN KEY (hotel_id, rate_plan_id)
    REFERENCES rate_plans(hotel_id, rate_plan_id)
    ON DELETE RESTRICT,

  -- One HMS rate plan can have only one mapping per channel.
  CONSTRAINT channel_rate_mappings_internal_unique
    UNIQUE (hotel_id, channel_id, rate_plan_id),

  -- An OTA rate plan cannot be assigned twice in one channel.
  CONSTRAINT channel_rate_mappings_external_unique
    UNIQUE (hotel_id, channel_id, external_rate_plan_id),

  CONSTRAINT channel_rate_mappings_external_id_check
    CHECK (length(trim(external_rate_plan_id)) > 0)
);

CREATE INDEX idx_channel_rate_mappings_channel
  ON channel_rate_plan_mappings(hotel_id, channel_id);

CREATE INDEX idx_channel_rate_mappings_rate_plan
  ON channel_rate_plan_mappings(hotel_id, rate_plan_id);


-- ============================================================
-- 4. CHANNEL SYNCHRONIZATION JOBS
-- ============================================================

CREATE TABLE channel_sync_jobs (
  sync_job_id BIGSERIAL PRIMARY KEY,

  hotel_id INTEGER NOT NULL,
  channel_id INTEGER NOT NULL,

  sync_type VARCHAR(20) NOT NULL
    CHECK (
      sync_type IN (
        'inventory',
        'rates',
        'full'
      )
    ),

  status VARCHAR(20) NOT NULL DEFAULT 'queued'
    CHECK (
      status IN (
        'queued',
        'running',
        'succeeded',
        'failed',
        'cancelled'
      )
    ),

  records_total INTEGER NOT NULL DEFAULT 0
    CHECK (records_total >= 0),

  records_succeeded INTEGER NOT NULL DEFAULT 0
    CHECK (records_succeeded >= 0),

  records_failed INTEGER NOT NULL DEFAULT 0
    CHECK (records_failed >= 0),

  error_summary TEXT,

  started_at TIMESTAMP,
  completed_at TIMESTAMP,

  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT channel_sync_jobs_channel_fkey
    FOREIGN KEY (hotel_id, channel_id)
    REFERENCES hotel_channels(hotel_id, channel_id)
    ON DELETE RESTRICT,

  CONSTRAINT channel_sync_jobs_hotel_job_unique
    UNIQUE (hotel_id, sync_job_id),

  CONSTRAINT channel_sync_jobs_records_check
    CHECK (
      records_succeeded + records_failed <= records_total
    ),

  CONSTRAINT channel_sync_jobs_completion_check
    CHECK (
      completed_at IS NULL
      OR started_at IS NOT NULL
    )
);

CREATE INDEX idx_channel_sync_jobs_channel_created
  ON channel_sync_jobs(hotel_id, channel_id, created_at DESC);

CREATE INDEX idx_channel_sync_jobs_status
  ON channel_sync_jobs(hotel_id, status);


-- ============================================================
-- 5. CHANNEL SYNCHRONIZATION LOGS
-- ============================================================

CREATE TABLE channel_sync_logs (
  sync_log_id BIGSERIAL PRIMARY KEY,

  hotel_id INTEGER NOT NULL,
  sync_job_id BIGINT NOT NULL,

  level VARCHAR(20) NOT NULL DEFAULT 'info'
    CHECK (
      level IN (
        'info',
        'warning',
        'error'
      )
    ),

  event VARCHAR(100) NOT NULL,
  message TEXT NOT NULL,

  -- Sanitized diagnostic metadata only.
  -- Do not store credentials, tokens or sensitive guest data.
  details JSONB NOT NULL DEFAULT '{}'::JSONB
    CHECK (jsonb_typeof(details) = 'object'),

  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT channel_sync_logs_job_fkey
    FOREIGN KEY (hotel_id, sync_job_id)
    REFERENCES channel_sync_jobs(hotel_id, sync_job_id)
    ON DELETE CASCADE
);

CREATE INDEX idx_channel_sync_logs_job
  ON channel_sync_logs(hotel_id, sync_job_id, created_at DESC);

CREATE INDEX idx_channel_sync_logs_level
  ON channel_sync_logs(hotel_id, level, created_at DESC);


COMMIT;
