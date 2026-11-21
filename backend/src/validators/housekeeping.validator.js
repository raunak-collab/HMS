import { requireFields, str, int, oneOf } from "./common.js";
import { badRequest } from "../middleware/error.js";

export const TASK_STATUSES = ["Pending", "InProgress", "Completed"];

export function validateCreateTask(body) {
  requireFields(body, ["room_id"]);

  return {
    room_id: int(body.room_id, "room_id", { min: 1 }),

    employee_id:
      body.employee_id === undefined || body.employee_id === null
        ? null
        : int(body.employee_id, "employee_id", { min: 1 }),

    status:
      body.status === undefined || body.status === null
        ? "Pending"
        : oneOf(body.status, "status", TASK_STATUSES),

    remarks:
      body.remarks === undefined || body.remarks === null
        ? null
        : str(body.remarks, "remarks", { max: 1000 }),
  };
}

export function validateUpdateTask(body) {
  const clean = {};

  if (body.status !== undefined) {
    clean.status = oneOf(body.status, "status", TASK_STATUSES);
  }

  if (body.employee_id !== undefined) {
    clean.employee_id =
      body.employee_id === null
        ? null
        : int(body.employee_id, "employee_id", { min: 1 });
  }

  if (body.remarks !== undefined) {
    clean.remarks =
      body.remarks === null
        ? null
        : str(body.remarks, "remarks", { max: 1000 });
  }

  if (Object.keys(clean).length === 0) {
    throw badRequest("Send at least one field to update.");
  }

  return clean;
}
