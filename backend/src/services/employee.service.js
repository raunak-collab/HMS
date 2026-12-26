import { pool } from "../config/db.js";
import { notFoundError, conflict } from "../middleware/error.js";
import { buildUpdate } from "../utils/sql.js";

const COLUMNS = `
  employee_id, full_name, phone, department, role,
  joining_date, salary, status
`;

const UPDATABLE = [
  "full_name",
  "phone",
  "department",
  "role",
  "joining_date",
  "salary",
  "status",
];

const PAGE_SIZE = 20;

function positiveInteger(value, fallback, maximum = Number.MAX_SAFE_INTEGER) {
  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return fallback;
  }

  return Math.min(parsed, maximum);
}

/**
 * Employee listing:
 * - Server-side department/status/search filters
 * - 20 records per page
 * - Stable hotel-specific employee display numbers
 * - Total count for pagination
 */
export async function listEmployees(query = {}, hotelId) {
  const page = positiveInteger(query.page, 1);
  const limit = PAGE_SIZE;
  const offset = (page - 1) * limit;

  const department = query.department || null;
  const status = query.status || null;
  const search = String(query.search || "").trim().slice(0, 100) || null;

  const filterValues = [department, status, search, hotelId];

  const whereClause = `
    WHERE e.hotel_id = $4
      AND ($1::text IS NULL OR e.department = $1)
      AND ($2::text IS NULL OR e.status = $2)
      AND (
        $3::text IS NULL
        OR e.full_name ILIKE '%' || $3 || '%'
        OR e.phone ILIKE '%' || $3 || '%'
        OR e.role ILIKE '%' || $3 || '%'
      )
  `;

  const [countResult, dataResult] = await Promise.all([
    pool.query(
      `SELECT COUNT(*)::int AS total
         FROM employees e
        ${whereClause}`,
      filterValues
    ),

    pool.query(
      `WITH numbered_employees AS (
         SELECT
           employee_id,
           hotel_id,
           ROW_NUMBER() OVER (
             PARTITION BY hotel_id
             ORDER BY employee_id ASC
           )::int AS display_employee_number
         FROM employees
         WHERE hotel_id = $4
       )
       SELECT
         e.employee_id,
         e.full_name,
         e.phone,
         e.department,
         e.role,
         e.joining_date,
         e.salary,
         e.status,
         ne.display_employee_number
       FROM employees e
       JOIN numbered_employees ne
         ON ne.employee_id = e.employee_id
         AND ne.hotel_id = e.hotel_id
       ${whereClause}
       ORDER BY e.department ASC, e.full_name ASC, e.employee_id ASC
       LIMIT $5
       OFFSET $6`,
      [...filterValues, limit, offset]
    ),
  ]);

  const total = countResult.rows[0].total;

  return {
    data: dataResult.rows,
    meta: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  };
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
 * People leave; their work history stays.
 * Employees with housekeeping records cannot be deleted.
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
