-- 002  Employees
--
-- First real table: nothing references it yet, and both housekeeping (006) and
-- users (013) reference it later. Foreign keys dictate the order of this whole
-- directory - a table must exist before anything points at it.
CREATE TABLE IF NOT EXISTS employees (
  employee_id  SERIAL PRIMARY KEY,
  full_name    VARCHAR(100) NOT NULL,
  phone        VARCHAR(15)  NOT NULL,
  department   VARCHAR(50)  NOT NULL,
  role         VARCHAR(50)  NOT NULL,
  joining_date DATE         NOT NULL,
  salary       DECIMAL(10,2) CHECK (salary IS NULL OR salary >= 0),
  status       VARCHAR(20)  NOT NULL DEFAULT 'Active'
               CONSTRAINT employees_status_check
               CHECK (status IN ('Active','Inactive'))
);

CREATE INDEX IF NOT EXISTS idx_employees_department ON employees (department);
CREATE INDEX IF NOT EXISTS idx_employees_status     ON employees (status);
