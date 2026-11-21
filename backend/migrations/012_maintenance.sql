-- 012  Maintenance   (depends on rooms)
CREATE TABLE IF NOT EXISTS maintenance (
  maintenance_id SERIAL PRIMARY KEY,
  room_id        INTEGER NOT NULL REFERENCES rooms(room_id),
  problem        TEXT NOT NULL CHECK (length(trim(problem)) > 0),
  reported_date  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_date  TIMESTAMP,
  status         VARCHAR(20) NOT NULL DEFAULT 'Open'
                 CONSTRAINT maintenance_status_check
                 CHECK (status IN ('Open','InProgress','Resolved')),
  remarks        TEXT,

  -- Resolved means resolved: the two fields cannot disagree.
  CONSTRAINT maintenance_resolved_check CHECK (
    (status = 'Resolved' AND resolved_date IS NOT NULL) OR
    (status <> 'Resolved' AND resolved_date IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_maintenance_room   ON maintenance (room_id);
CREATE INDEX IF NOT EXISTS idx_maintenance_status ON maintenance (status);
