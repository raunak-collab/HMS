import { Router } from "express";
import * as controller from "../controllers/report.controller.js";
import { requireRole } from "../middleware/auth.js";

const router = Router();

/**
 * Management reporting is for the people who run the numbers: Manager and
 * Accountant (Admin passes every guard by design). Reception, Housekeeping and
 * Restaurant see their own operational screens, not hotel-wide revenue - and
 * frontend hiding is not the control; this is.
 */
const canReport = requireRole("Manager", "Accountant");

router.get("/summary", canReport, controller.summary);
router.get("/revenue", canReport, controller.revenue);   // Phase 2
router.get("/rooms",   canReport, controller.rooms);     // Phase 2
router.get("/booking-channels", canReport, controller.bookingChannels); // Phase 2: booking-channel analytics.
router.get("/restaurant", canReport, controller.restaurant); // Phase 3A
router.get("/payments",   canReport, controller.payments);   // Phase 3A

export default router;
