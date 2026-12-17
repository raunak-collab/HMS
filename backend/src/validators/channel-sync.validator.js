import { badRequest } from "../middleware/error.js";

const SYNC_TYPES = ["inventory", "rates", "full"];
const SYNC_STATUSES = [
  "queued",
  "running",
  "succeeded",
  "failed",
  "cancelled",
];

function positiveInteger(value, field) {
  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw badRequest(`${field} must be a positive integer.`);
  }

  return parsed;
}

function optionalEnum(value, allowed, field) {
  if (value === undefined || value === "") return null;

  if (!allowed.includes(value)) {
    throw badRequest(`${field} has an invalid value.`);
  }

  return value;
}

function pagination(query = {}) {
  const limit = query.limit === undefined
    ? 20
    : positiveInteger(query.limit, "limit");

  const offset = query.offset === undefined
    ? 0
    : Number(query.offset);

  if (limit > 100) {
    throw badRequest("limit cannot exceed 100.");
  }

  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw badRequest("offset must be a non-negative integer.");
  }

  return { limit, offset };
}

export function validateSyncListQuery(query = {}) {
  const { limit, offset } = pagination(query);

  return {
    ...optionalEnum(query.sync_type, SYNC_TYPES, "sync_type") &&
      { sync_type: query.sync_type },
    ...optionalEnum(query.status, SYNC_STATUSES, "status") &&
      { status: query.status },
    limit,
    offset,
  };
}

export function validateSyncJobId(value) {
  return positiveInteger(value, "syncJobId");
}

export function validateSyncLogQuery(query = {}) {
  const { limit, offset } = pagination(query);

  return {
    ...optionalEnum(query.level, ["info", "warning", "error"], "level") &&
      { level: query.level },
    limit,
    offset,
  };
}
