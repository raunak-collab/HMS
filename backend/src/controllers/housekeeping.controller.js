import * as housekeeping from "../services/housekeeping.service.js";
import { idParam } from "../validators/common.js";
import {
  validateCreateTask,
  validateUpdateTask,
} from "../validators/housekeeping.validator.js";

export async function list(req, res) {
  res.json(
    await housekeeping.listTasks(req.query, req.user.hotel_id)
  );
}

export async function getOne(req, res) {
  res.json(
    await housekeeping.getTask(
      idParam(req.params.id, "task id"),
      req.user.hotel_id
    )
  );
}

export async function create(req, res) {
  const task = await housekeeping.createTask(
    validateCreateTask(req.body),
    req.user.hotel_id
  );

  res
    .status(201)
    .location(`/api/housekeeping/${task.housekeeping_id}`)
    .json(task);
}

export async function update(req, res) {
  res.json(
    await housekeeping.updateTask(
      idParam(req.params.id, "task id"),
      validateUpdateTask(req.body),
      req.user.hotel_id
    )
  );
}

export async function remove(req, res) {
  await housekeeping.deleteTask(
    idParam(req.params.id, "task id"),
    req.user.hotel_id
  );

  res.status(204).end();
}