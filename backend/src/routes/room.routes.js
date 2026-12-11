import { Router } from "express";
import * as controller from "../controllers/room.controller.js";
import { requireRole } from "../middleware/auth.js";

const router = Router();

/**
 * Everyone on staff needs to see rooms; only management changes the stock.
 */
const anyStaff = requireRole(
  "Manager",
  "Receptionist",
  "Housekeeping",
  "Restaurant",
  "Accountant"
);

const canManage = requireRole("Manager");

// Literal paths first - "/available" must not be read as an :id.
router.get("/available", anyStaff, controller.available);
router.get("/availability-summary", anyStaff, controller.availabilitySummary);
router.get("/stats", anyStaff, controller.stats);

router.get("/", anyStaff, controller.list);
router.post("/", canManage, controller.create);
router.get("/:id", anyStaff, controller.getOne);
router.put("/:id", canManage, controller.update);

/**
 * Housekeeping and the front desk both move a room's status day to day.
 */
router.patch(
  "/:id/status",
  requireRole("Manager", "Receptionist", "Housekeeping"),
  controller.changeStatus
);

router.delete("/:id", canManage, controller.remove);

export default router;