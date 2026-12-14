import { Router } from "express";
import * as controller from "../controllers/public-booking.controller.js";

const router = Router();

// Public hotel information
router.get("/hotels/:slug", controller.hotel);

// Public room availability
router.get(
  "/hotels/:slug/availability",
  controller.availability
);

// Create public reservation
router.post(
  "/hotels/:slug/reservations",
  controller.createReservation
);

export default router;
