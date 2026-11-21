import { Router } from "express";
import * as controller from "../controllers/food.controller.js";
import { requireRole } from "../middleware/auth.js";

const router = Router();
const canRead = requireRole(
  "Manager",
  "Restaurant",
  "Receptionist",
  "Accountant",
);

router.get("/", canRead, controller.list);
router.post(
  "/",
  requireRole("Manager", "Restaurant", "Receptionist"),
  controller.create,
);
router.get("/:id", canRead, controller.getOne);

/** Only the kitchen moves an order along - they are the ones cooking it. */
router.patch(
  "/:id/status",
  requireRole("Manager", "Restaurant"),
  controller.setStatus,
);
export default router;
