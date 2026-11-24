
import * as hotels from "../services/hotel.service.js";
import { validateUpdateHotelBranding } from "../validators/hotel.validator.js";
import { Readable } from "node:stream";
import cloudinary from "../config/cloudinary.js";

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