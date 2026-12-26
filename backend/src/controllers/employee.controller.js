import * as employees from "../services/employee.service.js";
import { idParam } from "../validators/common.js";

import {
  validateListEmployees,
  validateCreateEmployee,
  validateUpdateEmployee,
} from "../validators/employee.validator.js";

export async function list(req, res) {
  const query = validateListEmployees(req.query);

  res.json(
    await employees.listEmployees(query, req.user.hotel_id)
  );
}

export async function getOne(req, res) {
  res.json(
    await employees.getEmployee(
      idParam(req.params.id, "employee id"),
      req.user.hotel_id
    )
  );
}

export async function create(req, res) {
  const employee = await employees.createEmployee(
    validateCreateEmployee(req.body),
    req.user.hotel_id
  );

  res
    .status(201)
    .location(`/api/employees/${employee.employee_id}`)
    .json(employee);
}

export async function update(req, res) {
  res.json(
    await employees.updateEmployee(
      idParam(req.params.id, "employee id"),
      validateUpdateEmployee(req.body),
      req.user.hotel_id
    )
  );
}

export async function remove(req, res) {
  await employees.deleteEmployee(
    idParam(req.params.id, "employee id"),
    req.user.hotel_id
  );

  res.status(204).end();
}