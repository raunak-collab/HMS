import { Router } from "express";
import * as controller from "../controllers/channel-sync.controller.js";
import { requireRole } from "../middleware/auth.js";

const router = Router();
const canViewChannels = requireRole("Manager");

router.get(
  "/:provider/sync-jobs",
  canViewChannels,
  controller.listJobs
);

router.get(
  "/:provider/sync-jobs/:jobId",
  canViewChannels,
  controller.getJob
);

router.get(
  "/:provider/sync-jobs/:jobId/logs",
  canViewChannels,
  controller.listLogs
);

export default router;