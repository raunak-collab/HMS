import * as sync from "../services/channel-sync.service.js";
import { validateProvider } from "../validators/channel.validator.js";

import {
  validateSyncListQuery,
  validateSyncJobId,
  validateSyncLogQuery,
} from "../validators/channel-sync.validator.js";

export async function listJobs(req, res) {
  const provider = validateProvider(req.params.provider);
  const filters = validateSyncListQuery(req.query);

  res.json(
    await sync.listSyncJobs(
      provider,
      req.user.hotel_id,
      filters
    )
  );
}

export async function getJob(req, res) {
  const provider = validateProvider(req.params.provider);
  const syncJobId = validateSyncJobId(req.params.jobId);

  res.json(
    await sync.getSyncJob(
      provider,
      req.user.hotel_id,
      syncJobId
    )
  );
}

export async function listLogs(req, res) {
  const provider = validateProvider(req.params.provider);
  const syncJobId = validateSyncJobId(req.params.jobId);
  const filters = validateSyncLogQuery(req.query);

  res.json(
    await sync.listSyncLogs(
      provider,
      req.user.hotel_id,
      syncJobId,
      filters
    )
  );
}