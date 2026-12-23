import { Router } from "express";
import * as controller from "../controllers/report.controller.js";
import { requireRole } from "../middleware/auth.js";

const router = Router();

const canReport = requireRole("Manager", "Accountant");

router.get("/summary", canReport, controller.summary);
router.get("/revenue", canReport, controller.revenue);
router.get("/rooms", canReport, controller.rooms);
router.get("/booking-channels", canReport, controller.bookingChannels);
router.get("/restaurant", canReport, controller.restaurant);
router.get("/payments", canReport, controller.payments);

// Paginated report endpoints
router.get("/rooms/types", canReport, controller.roomTypes);
router.get("/rooms/list", canReport, controller.roomList);

router.get(
  "/restaurant/categories",
  canReport,
  controller.restaurantCategories
);

router.get(
  "/restaurant/items",
  canReport,
  controller.restaurantItems
);

router.get(
  "/restaurant/summary",
  canReport,
  controller.restaurantSummary
);

export default router;