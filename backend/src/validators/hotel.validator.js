
import { badRequest } from "../middleware/error.js";
import { str } from "./common.js";

const THEME_PRESETS = [
  "default",
  "ocean",
  "forest",
  "royal",
  "sunset",
];

function nullableUrl(value, field) {
  if (value === null || value === "") return null;

  if (typeof value !== "string") {
    throw badRequest(`${field} must be a valid URL or null.`);
  }

  let parsed;

  try {
    parsed = new URL(value.trim());
  } catch {
    throw badRequest(`${field} must be a valid URL.`);
  }

  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw badRequest(`${field} must use HTTP or HTTPS.`);
  }

  return parsed.toString();
}

function nullableColor(value, field) {
  if (value === null || value === "") return null;

  if (typeof value !== "string" || !/^#[0-9a-fA-F]{6}$/.test(value)) {
    throw badRequest(`${field} must be a valid hex color, e.g. #358D8C.`);
  }

  return value.toUpperCase();
}

export function validateUpdateHotelBranding(body = {}) {
  const clean = {};

  if (body.hotel_name !== undefined) {
    clean.hotel_name = str(body.hotel_name, "hotel_name", {
      max: 150,
    });
  }

  if (body.logo_url !== undefined) {
    clean.logo_url = nullableUrl(body.logo_url, "logo_url");
  }

  if (body.theme_preset !== undefined) {
    const preset = str(body.theme_preset, "theme_preset", {
      max: 40,
    }).toLowerCase();

    if (!THEME_PRESETS.includes(preset)) {
      throw badRequest(
        `theme_preset must be one of: ${THEME_PRESETS.join(", ")}.`
      );
    }

    clean.theme_preset = preset;
  }

  if (body.primary_color !== undefined) {
    clean.primary_color = nullableColor(
      body.primary_color,
      "primary_color"
    );
  }

  if (body.accent_color !== undefined) {
    clean.accent_color = nullableColor(
      body.accent_color,
      "accent_color"
    );
  }

  if (Object.keys(clean).length === 0) {
    throw badRequest("At least one branding field is required.");
  }

  return clean;
}
