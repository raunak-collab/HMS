import { Router } from "express";
import * as controller from "../controllers/rate-plan.controller.js";
import { requireRole } from "../middleware/auth.js";

const router = Router();

const canViewRatePlans = requireRole(
  "Admin",
  "Manager",
  "Receptionist"
);

const canManageRatePlans = requireRole("Admin", "Manager");

// Read
router.get("/", canViewRatePlans, controller.list);
router.get("/:id/daily-rates", canViewRatePlans, controller.listDailyRates);
router.get("/:id", canViewRatePlans, controller.getOne);

// Write
router.post("/", canManageRatePlans, controller.create);
router.put("/:id/daily-rates", canManageRatePlans, controller.saveDailyRates);
router.delete(
  "/:id/daily-rates/:stayDate",
  canManageRatePlans,
  controller.deleteDailyRate
);
router.put("/:id", canManageRatePlans, controller.update);

export default router;