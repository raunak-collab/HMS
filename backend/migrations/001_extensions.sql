-- 001  Extensions
--
-- btree_gist lets a GiST index hold a plain scalar (room_id) alongside a range.
-- Without it the double-booking EXCLUDE constraint in 005 cannot be created,
-- because GiST has no built-in operator class for integer equality.
CREATE EXTENSION IF NOT EXISTS btree_gist;
