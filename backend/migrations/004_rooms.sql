-- 004  Rooms
CREATE TABLE IF NOT EXISTS rooms (
  room_id         SERIAL PRIMARY KEY,
  room_number     VARCHAR(10)  NOT NULL UNIQUE,
  floor           INTEGER      NOT NULL CHECK (floor >= 0),
  room_type       VARCHAR(30)  NOT NULL,
  price_per_night DECIMAL(10,2) NOT NULL CHECK (price_per_night >= 0),
  capacity        INTEGER      NOT NULL CHECK (capacity >= 1),
  status          VARCHAR(20)  NOT NULL DEFAULT 'Available'
                  CONSTRAINT rooms_status_check
                  CHECK (status IN ('Available','Reserved','Occupied','Cleaning','Maintenance'))
);

CREATE INDEX IF NOT EXISTS idx_rooms_status ON rooms (status);
CREATE INDEX IF NOT EXISTS idx_rooms_type   ON rooms (room_type);
