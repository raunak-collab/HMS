import { Router } from "express";
import * as controller from "../controllers/housekeeping.controller.js";
import { requireRole } from "../middleware/auth.js";

const router = Router();

const canRead = requireRole(
  "Manager",
  "Housekeeping",
  "Receptionist"
);

router.get("/", canRead, controller.list);

router.post(
  "/",
  requireRole("Manager", "Housekeeping", "Receptionist"),
  controller.create
);

// Bulk status update must be before /:id.
router.post(
  "/bulk-update",
  requireRole("Manager", "Housekeeping"),
  controller.bulkUpdate
);

router.get("/:id", canRead, controller.getOne);

/** Completing a task puts a room back on sale, so it stays with housekeeping. */
router.put(
  "/:id",
  requireRole("Manager", "Housekeeping"),
  controller.update
);

router.delete(
  "/:id",
  requireRole("Manager"),
  controller.remove
);

export default router;