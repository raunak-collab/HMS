
import * as hotels from "../services/hotel.service.js";
import { validateUpdateHotelBranding } from "../validators/hotel.validator.js";
import { Readable } from "node:stream";
import cloudinary from "../config/cloudinary.js";
import { badRequest } from "../middleware/error.js";
import { int } from "../validators/common.js";

export async function getBranding(req, res) {
  res.json(
    await hotels.getHotelBranding(req.user.hotel_id)
  );
}

export async function updateBranding(req, res) {
  res.json(
    await hotels.updateHotelBranding(
      validateUpdateHotelBranding(req.body),
      req.user.hotel_id
    )
  );
}


export async function uploadLogo(req, res) {
  if (!req.file) {
    return res.status(400).json({
      message: "Please select a logo image.",
    });
  }

  const hotelId = req.user.hotel_id;

  const folder =
    process.env.NODE_ENV === "production"
      ? "hms-production"
      : "hms-dev";

  const uploadResult = await new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder,
        public_id: `hotel-${hotelId}-${Date.now()}`,
        resource_type: "image",
        allowed_formats: ["jpg", "jpeg", "png", "webp", "avif"],
      },
      (error, result) => {
        if (error) {
          reject(error);
        } else {
          resolve(result);
        }
      }
    );

    Readable.from(req.file.buffer).pipe(uploadStream);
  });

  try {
    const result = await hotels.updateHotelLogo(
      uploadResult.secure_url,
      uploadResult.public_id,
      hotelId
    );

    // Delete the previous logo only after DB update succeeds.
    if (result.oldLogoPublicId) {
      try {
        await cloudinary.uploader.destroy(result.oldLogoPublicId);
      } catch (cleanupError) {
        console.error("Old logo cleanup failed:", cleanupError);
      }
    }

    return res.json(result.branding);
  } catch (error) {
    // New upload is not needed if DB update fails.
    try {
      await cloudinary.uploader.destroy(uploadResult.public_id);
    } catch (cleanupError) {
      console.error("New logo cleanup failed:", cleanupError);
    }

    throw error;
  }
}



export async function removeLogo(req, res) {
  const hotelId = req.user.hotel_id;

  const result = await hotels.removeHotelLogo(hotelId);

  if (result.oldLogoPublicId) {
    try {
      await cloudinary.uploader.destroy(result.oldLogoPublicId);
    } catch (cleanupError) {
      console.error("Logo removal cleanup failed:", cleanupError);
    }
  }

  return res.json(result.branding);
}


export async function getBookingEngineSettings(req, res) {
  res.json(
    await hotels.getHotelBookingEngineSettings(req.user.hotel_id)
  );
}

export async function updateBookingEngineSettings(req, res) {
  const body = req.body || {};

  const modes = ["Instant", "Manual"];
  const paymentModes = ["None", "Deposit", "Full"];

  if (typeof body.public_booking_enabled !== "boolean") {
    throw badRequest("public_booking_enabled must be true or false.");
  }

  if (!modes.includes(body.public_confirmation_mode)) {
    throw badRequest("Invalid confirmation mode.");
  }

  if (!paymentModes.includes(body.public_payment_mode)) {
    throw badRequest("Invalid payment mode.");
  }

  const data = {
    public_booking_enabled: body.public_booking_enabled,
    public_confirmation_mode: body.public_confirmation_mode,
    public_payment_mode: body.public_payment_mode,
    public_deposit_percent: int(
      body.public_deposit_percent ?? 20,
      "public_deposit_percent",
      { min: 1, max: 100 }
    ),
    public_booking_window_days: int(
      body.public_booking_window_days ?? 365,
      "public_booking_window_days",
      { min: 1, max: 730 }
    ),
    public_max_rooms_per_booking: int(
      body.public_max_rooms_per_booking ?? 10,
      "public_max_rooms_per_booking",
      { min: 1, max: 20 }
    ),
  };

  res.json(
    await hotels.updateHotelBookingEngineSettings(
      data,
      req.user.hotel_id
    )
  );
}