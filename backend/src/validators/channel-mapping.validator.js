import { badRequest } from "../middleware/error.js";

const ROOM_TYPES = ["Standard", "Deluxe", "Suite"];

function positiveId(value, field = "id") {
  const id = Number(value);

  if (!Number.isSafeInteger(id) || id < 1) {
    throw badRequest(`${field} must be a valid positive ID.`);
  }

  return id;
}

function externalId(value, field) {
  if (typeof value !== "string") {
    throw badRequest(`${field} must be text.`);
  }

  const clean = value.trim();

  if (!clean || clean.length > 150) {
    throw badRequest(`${field} must contain 1 to 150 characters.`);
  }

  return clean;
}

export function validateMappingId(value) {
  return positiveId(value, "mappingId");
}

export function validateCreateRoomMapping(body = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw badRequest("Request body must be an object.");
  }

  const allowed = [
    "room_type",
    "external_room_type_id",
    "external_room_type_name",
    "is_active",
  ];

  const unknown = Object.keys(body).filter((key) => !allowed.includes(key));
  if (unknown.length) {
    throw badRequest(`Unsupported field(s): ${unknown.join(", ")}.`);
  }

  if (!ROOM_TYPES.includes(body.room_type)) {
    throw badRequest("room_type must be Standard, Deluxe or Suite.");
  }

  if (typeof body.is_active !== "undefined" &&
      typeof body.is_active !== "boolean") {
    throw badRequest("is_active must be true or false.");
  }

  return {
    room_type: body.room_type,
    external_room_type_id: externalId(
      body.external_room_type_id,
      "external_room_type_id"
    ),
    external_room_type_name:
      body.external_room_type_name === undefined ||
      body.external_room_type_name === null
        ? null
        : externalId(
            body.external_room_type_name,
            "external_room_type_name"
          ),
    is_active: body.is_active ?? true,
  };
}

export function validateUpdateRoomMapping(body = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw badRequest("Request body must be an object.");
  }

  const allowed = [
    "external_room_type_id",
    "external_room_type_name",
    "is_active",
  ];

  const unknown = Object.keys(body).filter((key) => !allowed.includes(key));
  if (unknown.length) {
    throw badRequest(`Unsupported field(s): ${unknown.join(", ")}.`);
  }

  const clean = {};

  if (Object.hasOwn(body, "external_room_type_id")) {
    clean.external_room_type_id = externalId(
      body.external_room_type_id,
      "external_room_type_id"
    );
  }

  if (Object.hasOwn(body, "external_room_type_name")) {
    clean.external_room_type_name =
      body.external_room_type_name === null
        ? null
        : externalId(
            body.external_room_type_name,
            "external_room_type_name"
          );
  }

  if (Object.hasOwn(body, "is_active")) {
    if (typeof body.is_active !== "boolean") {
      throw badRequest("is_active must be true or false.");
    }
    clean.is_active = body.is_active;
  }

  if (!Object.keys(clean).length) {
    throw badRequest("At least one field must be provided.");
  }

  return clean;
}
