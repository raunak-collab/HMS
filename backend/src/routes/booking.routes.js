import { Router } from "express";
import * as controller from "../controllers/booking.controller.js";
import { requireRole } from "../middleware/auth.js";

const router = Router();

/** The restaurant needs to see bookings to know who is in which room. */
const canRead = requireRole("Manager", "Receptionist", "Accountant", "Restaurant");
const frontDesk = requireRole("Manager", "Receptionist");

router.get("/today", canRead, controller.today);       // literal path before /:id
router.get("/calendar", canRead, controller.calendar); // literal path before /:id
router.get("/occupancy", canRead, controller.occupancy); // literal path before /:id

router.get("/", canRead, controller.list);

// Multi-room reservation — same Front Desk permissions.
router.post("/group", frontDesk, controller.createGroup);

// Existing single-room booking remains unchanged.
router.post("/", frontDesk, controller.create);

router.get("/:id", canRead, controller.getOne);
// Bulk action — before dynamic booking routes
router.post("/auto-check-out", requireRole("Manager"), controller.autoCheckOut);

router.put("/:id", frontDesk, controller.update);

/**
 * State changes are POSTs to a named action, not a PUT that sets a field.
 *
 * POST /bookings/7/check-in says what HAPPENED. PUT {booking_status:"CheckedIn"}
 * lets the caller claim any state it likes and hides the side effects - the
 * room status, the housekeeping task - behind a field assignment.
 */
router.post("/:id/check-in", frontDesk, controller.checkIn);
router.post("/:id/check-out", frontDesk, controller.checkOut);
router.post("/:id/cancel", frontDesk, controller.cancel);

export default router;
