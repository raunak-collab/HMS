import { Router } from "express";

import * as controller from "../controllers/channel-credentials.controller.js";
import { requireRole } from "../middleware/auth.js";

const router = Router();

const canManageChannels = requireRole("Manager");

router.put(
  "/:provider/credentials",
  canManageChannels,
  controller.save
);

router.get(
  "/:provider/credentials/status",
  canManageChannels,
  controller.status
);

router.delete(
  "/:provider/credentials",
  canManageChannels,
  controller.remove
);

export default router;