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
      body.status === undefined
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


export function validateListTasksQuery(query = {}) {
  const clean = {};

  if (query.status) {
    clean.status = oneOf(query.status, "status", TASK_STATUSES);
  }

  if (query.room_id !== undefined && query.room_id !== "") {
    clean.room_id = int(query.room_id, "room_id", { min: 1 });
  }

  if (query.employee_id !== undefined && query.employee_id !== "") {
    clean.employee_id = int(query.employee_id, "employee_id", { min: 1 });
  }

  if (query.search !== undefined && query.search.trim() !== "") {
    clean.search = str(query.search.trim(), "search", { max: 100 });
  }

  // Enable pagination only when the client explicitly requests it.
  // Existing API consumers continue receiving the original array response.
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

export function validateBulkUpdateTasks(body = {}) {
  requireFields(body, ["housekeeping_ids", "status"]);

  if (!Array.isArray(body.housekeeping_ids)) {
    throw badRequest("housekeeping_ids must be an array.");
  }

  if (
    body.housekeeping_ids.length < 1 ||
    body.housekeeping_ids.length > 30
  ) {
    throw badRequest("Select between 1 and 30 housekeeping tasks.");
  }

  const housekeeping_ids = body.housekeeping_ids.map((id) =>
    int(id, "housekeeping_id", { min: 1 })
  );

  if (new Set(housekeeping_ids).size !== housekeeping_ids.length) {
    throw badRequest("Duplicate housekeeping task IDs are not allowed.");
  }

  // Bulk workflow only supports these two actions.
  const status = oneOf(
    body.status,
    "status",
    ["InProgress", "Completed"]
  );

  return { housekeeping_ids, status };
}