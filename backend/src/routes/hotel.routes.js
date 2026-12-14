import { Router } from "express";
import * as controller from "../controllers/hotel.controller.js";
import { requireRole } from "../middleware/auth.js";
import uploadLogo from "../middleware/upload.middleware.js";

const router = Router();

// Every authenticated staff member can read their hotel's branding.
router.get("/branding", controller.getBranding);

// Only Admin can change hotel branding.
router.put(
  "/branding",
  requireRole(),
  controller.updateBranding
);

// Only Admin can upload the hotel's logo.
router.post(
  "/branding/logo",
  requireRole(),
  uploadLogo.single("logo"),
  controller.uploadLogo
);

// Only Admin can delete the hotel's logo.
router.delete(
  "/branding/logo",
  requireRole(),
  controller.removeLogo
);

router.get(
  "/booking-engine",
  requireRole(),
  controller.getBookingEngineSettings
);

router.put(
  "/booking-engine",
  requireRole(),
  controller.updateBookingEngineSettings
);

export default router;
