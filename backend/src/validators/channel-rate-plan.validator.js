import { badRequest } from "../middleware/error.js";

function positiveId(value, field) {
  const id = Number(value);

  if (!Number.isSafeInteger(id) || id < 1) {
    throw badRequest(`${field} must be a valid positive ID.`);
  }

  return id;
}

function validateExternalId(value) {
  if (typeof value !== "string") {
    throw badRequest("external_rate_plan_id must be text.");
  }

  const clean = value.trim();

  if (!clean || clean.length > 150) {
    throw badRequest(
      "external_rate_plan_id must contain 1 to 150 characters."
    );
  }

  return clean;
}

function validateExternalName(value) {
  if (value === null) return null;

  if (typeof value !== "string") {
    throw badRequest("external_rate_plan_name must be text or null.");
  }

  const clean = value.trim();

  if (!clean || clean.length > 150) {
    throw badRequest(
      "external_rate_plan_name must contain 1 to 150 characters."
    );
  }

  return clean;
}

export function validateRatePlanMappingId(value) {
  return positiveId(value, "mappingId");
}

export function validateCreateRatePlanMapping(body = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw badRequest("Request body must be an object.");
  }

  const allowed = [
    "rate_plan_id",
    "external_rate_plan_id",
    "external_rate_plan_name",
    "is_active",
  ];

  const unknown = Object.keys(body).filter(
    (key) => !allowed.includes(key)
  );

  if (unknown.length) {
    throw badRequest(`Unsupported field(s): ${unknown.join(", ")}.`);
  }

  if (typeof body.is_active !== "undefined" &&
      typeof body.is_active !== "boolean") {
    throw badRequest("is_active must be true or false.");
  }

  return {
    rate_plan_id: positiveId(body.rate_plan_id, "rate_plan_id"),
    external_rate_plan_id: validateExternalId(
      body.external_rate_plan_id
    ),
    external_rate_plan_name:
      body.external_rate_plan_name === undefined
        ? null
        : validateExternalName(body.external_rate_plan_name),
    is_active: body.is_active ?? true,
  };
}

export function validateUpdateRatePlanMapping(body = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw badRequest("Request body must be an object.");
  }

  const allowed = [
    "external_rate_plan_id",
    "external_rate_plan_name",
    "is_active",
  ];

  const unknown = Object.keys(body).filter(
    (key) => !allowed.includes(key)
  );

  if (unknown.length) {
    throw badRequest(`Unsupported field(s): ${unknown.join(", ")}.`);
  }

  const data = {};

  if (Object.hasOwn(body, "external_rate_plan_id")) {
    data.external_rate_plan_id = validateExternalId(
      body.external_rate_plan_id
    );
  }

  if (Object.hasOwn(body, "external_rate_plan_name")) {
    data.external_rate_plan_name = validateExternalName(
      body.external_rate_plan_name
    );
  }

  if (Object.hasOwn(body, "is_active")) {
    if (typeof body.is_active !== "boolean") {
      throw badRequest("is_active must be true or false.");
    }

    data.is_active = body.is_active;
  }

  if (!Object.keys(data).length) {
    throw badRequest("At least one field must be provided.");
  }

  return data;
}