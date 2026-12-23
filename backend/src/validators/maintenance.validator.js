import { requireFields, str, int, oneOf } from "./common.js";
import { badRequest } from "../middleware/error.js";

export const MAINTENANCE_STATUSES = ["Open", "InProgress", "Resolved"];

export function validateCreateMaintenance(body = {}) {
  requireFields(body, ["room_id", "problem"]);

  return {
    room_id: int(body.room_id, "room_id", { min: 1 }),
    problem: str(body.problem, "problem", { max: 1000 }),

    status:
      body.status === undefined || body.status === null
        ? "Open"
        : oneOf(body.status, "status", MAINTENANCE_STATUSES),

    remarks:
      body.remarks === undefined || body.remarks === null
        ? null
        : str(body.remarks, "remarks", { max: 1000 }),
  };
}

export function validateUpdateMaintenance(body = {}) {
  const clean = {};

  if (body.problem !== undefined) {
    clean.problem = str(body.problem, "problem", { max: 1000 });
  }

  if (body.status !== undefined) {
    clean.status = oneOf(body.status, "status", MAINTENANCE_STATUSES);
  }

  if (body.remarks !== undefined) {
    clean.remarks =
      body.remarks === null
        ? null
        : str(body.remarks, "remarks", { max: 1000 });
  }

  if (Object.keys(clean).length === 0) {
    throw badRequest("At least one field is required to update maintenance.");
  }

  return clean;
}

export function validateListMaintenanceQuery(query = {}) {
  const clean = {};

  if (query.status !== undefined && query.status !== "") {
    clean.status = oneOf(
      query.status,
      "status",
      MAINTENANCE_STATUSES
    );
  }

  if (query.room_id !== undefined && query.room_id !== "") {
    clean.room_id = int(query.room_id, "room_id", { min: 1 });
  }

  if (query.search !== undefined && query.search !== "") {
    clean.search = str(query.search, "search", { max: 100 });
  }

  // Legacy requests without pagination continue returning an array.
  if (query.page !== undefined || query.limit !== undefined) {
    clean.page =
      query.page === undefined
        ? 1
        : int(query.page, "page", { min: 1 });

    clean.limit =
      query.limit === undefined
        ? 30
        : int(query.limit, "limit", { min: 1, max: 100 });
  }

  return clean;
}

/**
 * Validate a bulk maintenance status update.
 *
 * A single request is limited to one page of tickets.
 * Open is intentionally not an allowed bulk target.
 */
export function validateBulkUpdateMaintenance(body = {}) {
  requireFields(body, ["maintenance_ids", "status"]);

  if (!Array.isArray(body.maintenance_ids)) {
    throw badRequest("maintenance_ids must be an array.");
  }

  if (
    body.maintenance_ids.length < 1 ||
    body.maintenance_ids.length > 30
  ) {
    throw badRequest(
      "Select between 1 and 30 maintenance tickets."
    );
  }

  const maintenanceIds = body.maintenance_ids.map((id, index) =>
    int(id, `maintenance_ids[${index}]`, { min: 1 })
  );

  if (new Set(maintenanceIds).size !== maintenanceIds.length) {
    throw badRequest(
      "Duplicate maintenance ticket IDs are not allowed."
    );
  }

  const status = oneOf(
    body.status,
    "status",
    ["InProgress", "Resolved"]
  );

  return {
    maintenance_ids: maintenanceIds,
    status,
  };
}