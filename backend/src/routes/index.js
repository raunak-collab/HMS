/**
 * One place that knows every module in the API.
 *
 * app.js mounts this at /api, so a path here is relative: "/guests" becomes
 * /api/guests.
 *
 * THE SECURITY SHAPE OF THIS FILE MATTERS. /auth is mounted first and handles
 * its own access rules, because login has to work without a token. Everything
 * mounted BELOW the router.use(requireAuth) line is protected by default - a
 * new module added there is locked from the moment it exists.
 *
 * That default direction is the whole point. If each route file had to opt IN
 * to being protected, the file that forgot would be the security hole, and
 * nothing would announce it.
 */
import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";

import authRoutes from "./auth.routes.js";
import guestRoutes from "./guest.routes.js";
import roomRoutes from "./room.routes.js";
import employeeRoutes from "./employee.routes.js";
import inventoryRoutes from "./inventory.routes.js";
import maintenanceRoutes from "./maintenance.routes.js";
import bookingRoutes from "./booking.routes.js";
import paymentRoutes from "./payment.routes.js";
import invoiceRoutes from "./invoice.routes.js";
import foodRoutes from "./food.routes.js";
import menuRoutes from "./menu.routes.js";
import housekeepingRoutes from "./housekeeping.routes.js";
import reportRoutes from "./report.routes.js";
import hotelRoutes from "./hotel.routes.js";
import ratePlanRoutes from "./rate-plan.routes.js";
import bookingAdditionalChargeRoutes from "./booking-additional-charge.routes.js";
import publicBookingRoutes from "./public-booking.routes.js";
import channelRoutes from "./channel.routes.js";
import channelMappingRoutes from "./channel-mapping.routes.js";
import channelRatePlanRoutes from "./channel-rate-plan.routes.js";
import channelSyncRoutes from "./channel-sync.routes.js";
import channelCredentialsRoutes from "./channel-credentials.routes.js";

const router = Router();

// --- public / self-guarding ------------------------------------------------
router.use("/auth", authRoutes);
router.use("/public", publicBookingRoutes)

// --- everything past this line requires a valid token ----------------------
router.use(requireAuth);

router.use("/hotel", hotelRoutes);
router.use("/guests", guestRoutes);
router.use("/rooms", roomRoutes);

router.use("/rate-plans", ratePlanRoutes);
router.use("/channels", channelRoutes);
router.use("/channels", channelMappingRoutes);
router.use("/channels", channelRatePlanRoutes);
router.use("/channels", channelSyncRoutes);
router.use("/channels", channelCredentialsRoutes);

router.use("/employees", employeeRoutes);
router.use("/inventory", inventoryRoutes);
router.use("/maintenance", maintenanceRoutes);

router.use("/bookings", bookingRoutes);
router.use("/bookings", bookingAdditionalChargeRoutes);

router.use("/payments", paymentRoutes);
router.use("/invoices", invoiceRoutes);
router.use("/menu", menuRoutes);
router.use("/food-orders", foodRoutes);
router.use("/housekeeping", housekeepingRoutes);
router.use("/reports", reportRoutes);

export default router;
