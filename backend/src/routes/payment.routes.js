import { Router } from "express";
import * as controller from "../controllers/payment.controller.js";
import { requireRole } from "../middleware/auth.js";

const router = Router();
const canRead = requireRole("Manager", "Accountant", "Receptionist");

router.get("/balance/:bookingId", canRead, controller.balance);
router.get("/", canRead, controller.list);

/** The front desk takes money; only accounts can reverse it. */
router.post("/", requireRole("Manager", "Accountant", "Receptionist"), controller.create);
router.get("/:id", canRead, controller.getOne);
router.patch("/:id/status", requireRole("Manager", "Accountant"), controller.setStatus);
export default router;
