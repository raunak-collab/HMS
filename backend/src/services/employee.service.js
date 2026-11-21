import { pool } from "../config/db.js";
import { notFoundError, conflict } from "../middleware/error.js";
import { buildUpdate } from "../utils/sql.js";

const COLUMNS = `employee_id, full_name, phone, department, role, joining_date, salary, status`;
const UPDATABLE = ["full_name", "phone", "department", "role", "joining_date", "salary", "status"];

export async function listEmployees(query = {}, hotelId) {
  const { rows } = await pool.query(
    `SELECT ${COLUMNS} FROM employees
      WHERE hotel_id = $3
        AND ($1::text IS NULL OR department = $1)
        AND ($2::text IS NULL OR status = $2)
      ORDER BY department, full_name`,
    [query.department || null, query.status || null, hotelId]
  );

  return rows;
}

export async function getEmployee(id, hotelId) {
  const { rows } = await pool.query(
    `SELECT ${COLUMNS}
       FROM employees
      WHERE employee_id = $1
        AND hotel_id = $2`,
    [id, hotelId]
  );

  if (!rows[0]) {
    throw notFoundError(`No employee with id ${id}.`);
  }

  return rows[0];
}

export async function createEmployee(data, hotelId) {
  const { rows } = await pool.query(
    `INSERT INTO employees
       (hotel_id, full_name, phone, department, role, joining_date, salary, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING ${COLUMNS}`,
    [
      hotelId,
      data.full_name,
      data.phone,
      data.department,
      data.role,
      data.joining_date,
      data.salary ?? null,
      data.status,
    ]
  );

  return rows[0];
}

export async function updateEmployee(id, data, hotelId) {
  const { clause, values } = buildUpdate(UPDATABLE, data);
  const hotelPlaceholder = `$${values.length + 2}`;

  const { rows } = await pool.query(
    `UPDATE employees
        SET ${clause}
      WHERE employee_id = $1
        AND hotel_id = ${hotelPlaceholder}
      RETURNING ${COLUMNS}`,
    [id, ...values, hotelId]
  );

  if (!rows[0]) {
    throw notFoundError(`No employee with id ${id}.`);
  }

  return rows[0];
}

/**
 * People leave; their work history stays. An employee with housekeeping
 * records is deactivated, never deleted - otherwise "who cleaned room 101 on
 * the 3rd" becomes unanswerable.
 */
export async function deleteEmployee(id, hotelId) {
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS count
       FROM housekeeping
      WHERE employee_id = $1
        AND hotel_id = $2`,
    [id, hotelId]
  );

  if (rows[0].count > 0) {
    throw conflict(
      `This employee has ${rows[0].count} housekeeping record(s). ` +
        `Set status to 'Inactive' instead of deleting.`
    );
  }

  const { rowCount } = await pool.query(
    `DELETE FROM employees
      WHERE employee_id = $1
        AND hotel_id = $2`,
    [id, hotelId]
  );

  if (rowCount === 0) {
    throw notFoundError(`No employee with id ${id}.`);
  }
}