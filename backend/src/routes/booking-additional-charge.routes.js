import { Router } from "express";
import * as controller from "../controllers/booking-additional-charge.controller.js";
import { requireRole } from "../middleware/auth.js";

const router = Router();

const canRead = requireRole("Manager", "Receptionist", "Accountant");
const frontDesk = requireRole("Manager", "Receptionist");

router.get("/:id/charges", canRead, controller.list);
router.post("/:id/charges", frontDesk, controller.create);
router.put("/:id/charges/:chargeId", frontDesk, controller.update);
router.post("/:id/charges/:chargeId/void", frontDesk, controller.voidCharge);

export default router;
