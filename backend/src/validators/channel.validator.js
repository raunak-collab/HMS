import { badRequest } from "../middleware/error.js";

export const CHANNEL_PROVIDERS = [
  "BookingCom",
  "Expedia",
];

export function validateProvider(value) {
  if (!CHANNEL_PROVIDERS.includes(value)) {
    throw badRequest(
      "Provider must be BookingCom or Expedia."
    );
  }

  return value;
}

export function validateChannelSettings(body = {}) {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body)
  ) {
    throw badRequest("Request body must be an object.");
  }

  const allowed = new Set([
    "enabled",
    "external_property_id",
  ]);

  const unknown = Object.keys(body).filter(
    (key) => !allowed.has(key)
  );

  if (unknown.length) {
    throw badRequest(
      `Unsupported channel setting(s): ${unknown.join(", ")}.`
    );
  }

  if (typeof body.enabled !== "boolean") {
    throw badRequest("enabled must be true or false.");
  }

  let external_property_id;

  if (Object.hasOwn(body, "external_property_id")) {
    if (body.external_property_id === null) {
      external_property_id = null;
    } else {
      if (typeof body.external_property_id !== "string") {
        throw badRequest(
          "external_property_id must be text or null."
        );
      }

      external_property_id =
        body.external_property_id.trim();

      if (
        external_property_id.length < 1 ||
        external_property_id.length > 150
      ) {
        throw badRequest(
          "external_property_id must contain 1 to 150 characters."
        );
      }
    }
  }

  return {
    enabled: body.enabled,
    has_external_property_id:
      Object.hasOwn(body, "external_property_id"),
    external_property_id:
      external_property_id ?? null,
  };
}
