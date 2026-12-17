import { Router } from "express";

import * as controller from "../controllers/channel.controller.js";
import { requireRole } from "../middleware/auth.js";

const router = Router();

// Admin passes every role guard automatically.
// Channel configuration is restricted to Admin and Manager.
const canManageChannels = requireRole("Manager");

router.get(
  "/",
  canManageChannels,
  controller.list
);

router.get(
  "/:provider/readiness",
  canManageChannels,
  controller.readiness
);

router.put(
  "/:provider/settings",
  canManageChannels,
  controller.updateSettings
);

export default router;