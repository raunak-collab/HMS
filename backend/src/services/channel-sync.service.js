import { pool } from "../config/db.js";
import { notFoundError } from "../middleware/error.js";

async function findChannel(client, provider, hotelId) {
  const { rows } = await client.query(
    `SELECT channel_id
       FROM hotel_channels
      WHERE hotel_id = $1
        AND provider = $2`,
    [hotelId, provider]
  );

  if (!rows.length) {
    throw notFoundError("Channel settings not found.");
  }

  return rows[0].channel_id;
}

export async function listSyncJobs(
  provider,
  hotelId,
  filters
) {
  const channelId = await findChannel(pool, provider, hotelId);

  const conditions = [
    "hotel_id = $1",
    "channel_id = $2",
  ];

  const values = [hotelId, channelId];

  if (filters.sync_type) {
    values.push(filters.sync_type);
    conditions.push(`sync_type = $${values.length}`);
  }

  if (filters.status) {
    values.push(filters.status);
    conditions.push(`status = $${values.length}`);
  }

  const where = conditions.join(" AND ");

  const countResult = await pool.query(
    `SELECT COUNT(*)::integer AS total
       FROM channel_sync_jobs
      WHERE ${where}`,
    values
  );

  values.push(filters.limit);
  const limitPosition = values.length;

  values.push(filters.offset);
  const offsetPosition = values.length;

  const { rows } = await pool.query(
    `SELECT
       sync_job_id,
       sync_type,
       status,
       records_total,
       records_succeeded,
       records_failed,
       error_summary,
       started_at,
       completed_at,
       created_at
     FROM channel_sync_jobs
     WHERE ${where}
     ORDER BY created_at DESC, sync_job_id DESC
     LIMIT $${limitPosition}
     OFFSET $${offsetPosition}`,
    values
  );

  return {
    provider,
    pagination: {
      total: countResult.rows[0].total,
      limit: filters.limit,
      offset: filters.offset,
    },
    jobs: rows,
  };
}

export async function getSyncJob(
  provider,
  hotelId,
  syncJobId
) {
  const channelId = await findChannel(pool, provider, hotelId);

  const { rows } = await pool.query(
    `SELECT
       sync_job_id,
       sync_type,
       status,
       records_total,
       records_succeeded,
       records_failed,
       error_summary,
       started_at,
       completed_at,
       created_at
     FROM channel_sync_jobs
     WHERE hotel_id = $1
       AND channel_id = $2
       AND sync_job_id = $3`,
    [hotelId, channelId, syncJobId]
  );

  if (!rows.length) {
    throw notFoundError("Sync job not found.");
  }

  return {
    provider,
    job: rows[0],
  };
}

export async function listSyncLogs(
  provider,
  hotelId,
  syncJobId,
  filters
) {
  const channelId = await findChannel(pool, provider, hotelId);

  const jobResult = await pool.query(
    `SELECT sync_job_id
       FROM channel_sync_jobs
      WHERE hotel_id = $1
        AND channel_id = $2
        AND sync_job_id = $3`,
    [hotelId, channelId, syncJobId]
  );

  if (!jobResult.rows.length) {
    throw notFoundError("Sync job not found.");
  }

  const conditions = [
    "hotel_id = $1",
    "sync_job_id = $2",
  ];

  const values = [hotelId, syncJobId];

  if (filters.level) {
    values.push(filters.level);
    conditions.push(`level = $${values.length}`);
  }

  const where = conditions.join(" AND ");

  const countResult = await pool.query(
    `SELECT COUNT(*)::integer AS total
       FROM channel_sync_logs
      WHERE ${where}`,
    values
  );

  values.push(filters.limit);
  const limitPosition = values.length;

  values.push(filters.offset);
  const offsetPosition = values.length;

  const { rows } = await pool.query(
    `SELECT
       sync_log_id,
       level,
       event,
       message,
       details,
       created_at
     FROM channel_sync_logs
     WHERE ${where}
     ORDER BY created_at DESC, sync_log_id DESC
     LIMIT $${limitPosition}
     OFFSET $${offsetPosition}`,
    values
  );

  return {
    sync_job_id: syncJobId,
    pagination: {
      total: countResult.rows[0].total,
      limit: filters.limit,
      offset: filters.offset,
    },
    logs: rows,
  };
}