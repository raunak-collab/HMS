import { Router } from "express";
import * as controller from "../controllers/public-booking.controller.js";

import {
  publicLookupLimiter,
  publicReservationLimiter,
} from "../middleware/security.js";

const router = Router();

// Public hotel information
router.get(
  "/hotels/:slug",
  controller.hotel
);

// Public room availability
router.get(
  "/hotels/:slug/availability",
  controller.availability
);

// Create public reservation
router.post(
  "/hotels/:slug/reservations",
  publicReservationLimiter,
  controller.createReservation
);

// Retrieve reservation using reference and registered phone
router.post(
  "/hotels/:slug/reservations/lookup",
  publicLookupLimiter,
  controller.lookupReservation
);

export default router;