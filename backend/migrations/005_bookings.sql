-- 005  Bookings   (depends on guests, rooms)
CREATE TABLE IF NOT EXISTS bookings (
  booking_id      SERIAL PRIMARY KEY,
  guest_id        INTEGER NOT NULL REFERENCES guests(guest_id),
  room_id         INTEGER NOT NULL REFERENCES rooms(room_id),
  check_in        DATE    NOT NULL,
  check_out       DATE    NOT NULL,
  booking_status  VARCHAR(20) NOT NULL DEFAULT 'Confirmed'
                  CONSTRAINT bookings_status_check
                  CHECK (booking_status IN ('Confirmed','CheckedIn','CheckedOut','Cancelled')),
  adults          INTEGER NOT NULL DEFAULT 1 CHECK (adults >= 1),
  children        INTEGER NOT NULL DEFAULT 0 CHECK (children >= 0),
  special_request TEXT,
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT bookings_dates_check CHECK (check_out > check_in)
);

/**
 * THE DOUBLE-BOOKING GUARD.
 *
 * This is the single most important line in the schema. It makes overlapping
 * stays for one room IMPOSSIBLE, not merely unlikely - the check happens inside
 * the same atomic operation as the insert, so two receptionists selling the
 * same room at the same instant cannot both succeed.
 *
 * Application code cannot do this. A SELECT-then-INSERT leaves a window between
 * the two statements, and that window is exactly where the bug lives.
 *
 *   room_id WITH =            both rows must be the same room
 *   daterange(...) WITH &&    and their date ranges must overlap
 *   WHERE booking_status <> 'Cancelled'   cancelled stays free the room
 *
 * '[)' is half-open: inclusive of check_in, exclusive of check_out. So a guest
 * leaving on the 13th and one arriving on the 13th do NOT collide - which is
 * how hotels actually work.
 */
DO $$
BEGIN
  ALTER TABLE bookings ADD CONSTRAINT prevent_overlapping_bookings
  EXCLUDE USING gist (
      room_id WITH =,
      daterange(check_in, check_out, '[)') WITH &&
  )
  WHERE (booking_status <> 'Cancelled');
EXCEPTION
  WHEN duplicate_table THEN NULL;   -- constraint already present
  WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_bookings_guest  ON bookings (guest_id);
CREATE INDEX IF NOT EXISTS idx_bookings_room   ON bookings (room_id);
CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings (booking_status);
CREATE INDEX IF NOT EXISTS idx_bookings_dates  ON bookings (check_in, check_out);
