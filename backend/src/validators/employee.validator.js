import {
  requireFields,
  str,
  decimal,
  oneOf,
  phone,
  dateOnly,
} from "./common.js";

export const EMPLOYEE_STATUSES = ["Active", "Inactive"];

export const DEPARTMENTS = [
  "Housekeeping",
  "Reception",
  "Restaurant",
  "Maintenance",
  "Accounts",
  "Management",
];

export function validateListEmployees(query = {}) {
  const clean = {};

  if (query.department) {
    clean.department = oneOf(
      query.department,
      "department",
      DEPARTMENTS
    );
  }

  if (query.status) {
    clean.status = oneOf(
      query.status,
      "status",
      EMPLOYEE_STATUSES
    );
  }

  if (query.search) {
    clean.search = str(query.search, "search", { max: 100 });
  }

  if (query.page !== undefined) {
    clean.page = query.page;
  }

  return clean;
}

export function validateCreateEmployee(body) {
  requireFields(body, [
    "full_name",
    "phone",
    "department",
    "role",
    "joining_date",
  ]);

  const clean = {
    full_name: str(body.full_name, "full_name", { max: 100 }),
    phone: phone(body.phone),
    department: str(body.department, "department", { max: 50 }),
    role: str(body.role, "role", { max: 50 }),
    joining_date: dateOnly(body.joining_date, "joining_date"),
    status: body.status
      ? oneOf(body.status, "status", EMPLOYEE_STATUSES)
      : "Active",
  };

  if (body.salary !== undefined && body.salary !== null) {
    clean.salary = decimal(body.salary, "salary", { min: 0 });
  }

  return clean;
}

export function validateUpdateEmployee(body) {
  const clean = {};

  if (body.full_name !== undefined) {
    clean.full_name = str(body.full_name, "full_name", { max: 100 });
  }

  if (body.phone !== undefined) {
    clean.phone = phone(body.phone);
  }

  if (body.department !== undefined) {
    clean.department = str(body.department, "department", { max: 50 });
  }

  if (body.role !== undefined) {
    clean.role = str(body.role, "role", { max: 50 });
  }

  if (body.joining_date !== undefined) {
    clean.joining_date = dateOnly(body.joining_date, "joining_date");
  }

  if (body.salary !== undefined) {
    clean.salary =
      body.salary === null
        ? null
        : decimal(body.salary, "salary", { min: 0 });
  }

  if (body.status !== undefined) {
    clean.status = oneOf(body.status, "status", EMPLOYEE_STATUSES);
  }

  return clean;
}
