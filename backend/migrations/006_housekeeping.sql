-- 006  Housekeeping   (depends on rooms, employees)
CREATE TABLE IF NOT EXISTS housekeeping (
  housekeeping_id SERIAL PRIMARY KEY,
  room_id     INTEGER NOT NULL REFERENCES rooms(room_id),
  -- Nullable: a task can exist before anyone is assigned to it.
  -- ON DELETE SET NULL would lose history, so we simply never delete staff.
  employee_id INTEGER REFERENCES employees(employee_id),
  status      VARCHAR(20) NOT NULL DEFAULT 'Pending'
              CONSTRAINT housekeeping_status_check
              CHECK (status IN ('Pending','InProgress','Completed')),
  start_time  TIMESTAMP,
  end_time    TIMESTAMP,
  remarks     TEXT,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  -- A task cannot finish before it started.
  CONSTRAINT housekeeping_time_order_check
    CHECK (end_time IS NULL OR start_time IS NULL OR end_time >= start_time)
);

CREATE INDEX IF NOT EXISTS idx_housekeeping_room     ON housekeeping (room_id);
CREATE INDEX IF NOT EXISTS idx_housekeeping_status   ON housekeeping (status);
CREATE INDEX IF NOT EXISTS idx_housekeeping_employee ON housekeeping (employee_id);
