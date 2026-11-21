-- 019  Early-checkout release date   (depends on bookings)
--
-- WHY THIS EXISTS. A booking's check_out is the last billed night + 1, and
-- bookings_dates_check requires check_out > check_in - a stay is always at
-- least one billed night. That is right for billing, but it meant a guest who
-- checked in AND out on the same day still held [check_in, check_in + 1) in
-- the double-booking guard below, so the room could not be sold again that
-- night even after it was cleaned and back to Available.
--
-- released_on records the date the stay actually handed the room back (set
-- only by an early check-out). From that date on the booking no longer
-- blocks the room. check_in, check_out, booking_status and every billed
-- figure are untouched - history and billing stay exactly as recorded.
--
-- Existing rows get NULL, which means "blocks until check_out", i.e. exactly
-- the old behaviour - with one exception, below.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS released_on DATE;

-- A CheckedOut stay whose check_out is still in the future was checked out
-- early before this column existed (e.g. a same-day check-out left at
-- check_in + 1). The guest has already left, so from today on they certainly
-- do not occupy the room: record that, and nothing else. check_in,
-- check_out, status and every billed figure are left exactly as they are.
UPDATE bookings
   SET released_on = CURRENT_DATE
 WHERE booking_status = 'CheckedOut'
   AND released_on IS NULL
   AND check_out > CURRENT_DATE;

DO $$
BEGIN
  ALTER TABLE bookings ADD CONSTRAINT bookings_released_on_check
    CHECK (released_on IS NULL OR (released_on >= check_in AND released_on <= check_out));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- The same double-booking guard as 005, over the range the stay actually
-- blocks: [check_in, released_on) when the room was handed back early,
-- otherwise [check_in, check_out) exactly as before. A same-day release is an
-- empty range, which overlaps nothing.
ALTER TABLE bookings DROP CONSTRAINT IF EXISTS prevent_overlapping_bookings;
ALTER TABLE bookings ADD CONSTRAINT prevent_overlapping_bookings
  EXCLUDE USING gist (
      room_id WITH =,
      daterange(check_in, COALESCE(released_on, check_out), '[)') WITH &&
  )
  WHERE (booking_status <> 'Cancelled');
