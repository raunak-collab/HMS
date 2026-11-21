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
