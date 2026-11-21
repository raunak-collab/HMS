/**
 * Connection smoke test. Not part of the app - run it by hand:
 *   node test-db.js      (or: npm run db:test)
 *
 * If this prints room numbers, the whole pipe works:
 * Node -> pool -> localhost:5433 -> Docker -> hotel_db.
 */

import { pool } from "./src/config/db.js";

try {
  // Resolve the Default Hotel created by migration 021.
  const { rows: hotels } = await pool.query(
    `SELECT hotel_id
       FROM hotels
      WHERE slug = $1`,
    ["default-hotel"]
  );

  if (hotels.length === 0) {
    throw new Error(
      "Default Hotel not found. Make sure migration 021 has been applied."
    );
  }

  const hotelId = hotels[0].hotel_id;

  const { rows } = await pool.query(
    `SELECT room_number, room_type, price_per_night
       FROM rooms
      WHERE hotel_id = $1
      ORDER BY room_number`,
    [hotelId]
  );

  console.log(`Connected. ${rows.length} room(s) found:`);
  console.table(rows);

  // Note the types Postgres hands back.
  // COUNT() is a bigint and DECIMAL is exact - both can hold values JavaScript's
  // number type cannot represent safely, so pg returns them as STRINGS rather
  // than silently rounding. This matters at invoice time.
  const { rows: counted } = await pool.query(
    "SELECT COUNT(*) FROM rooms WHERE hotel_id = $1",
    [hotelId]
  );

  console.log("\ntypeof COUNT(*)        ->", typeof counted[0].count);
  console.log("typeof price_per_night ->", typeof rows[0]?.price_per_night);
} catch (err) {
  console.error("Database smoke test failed:", err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}