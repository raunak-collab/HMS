import { Router } from "express";
import * as controller from "../controllers/channel-rate-plan.controller.js";
import { requireRole } from "../middleware/auth.js";

const router = Router();
const canManageChannels = requireRole("Manager");

router.get(
  "/:provider/rate-plan-mappings",
  canManageChannels,
  controller.list
);

router.post(
  "/:provider/rate-plan-mappings",
  canManageChannels,
  controller.create
);

router.put(
  "/:provider/rate-plan-mappings/:mappingId",
  canManageChannels,
  controller.update
);

router.delete(
  "/:provider/rate-plan-mappings/:mappingId",
  canManageChannels,
  controller.remove
);

export default router;