import { Router } from "express";
import * as controller from "../controllers/invoice.controller.js";
import { requireRole } from "../middleware/auth.js";

const router = Router();
const canRead = requireRole("Manager", "Accountant", "Receptionist");

router.get("/", canRead, controller.list);
router.get("/preview/:bookingId", canRead, controller.preview); // what it WOULD cost
router.get("/:bookingId", canRead, controller.getByBooking); // the raised invoice
router.get("/:bookingId/pdf", canRead, controller.downloadPdf);
router.post(
  "/:bookingId",
  requireRole("Manager", "Accountant", "Receptionist"),
  controller.generate,
);
export default router;
