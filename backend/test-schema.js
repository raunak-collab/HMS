/**
 * §36 / §37  The DATABASE's own guarantees.
 *
 *   node test-schema.js
 *
 * Every other test file goes through the API, which means it proves the
 * validators work. This one talks to Postgres directly and bypasses them
 * entirely - because the validators are for humans, and the constraints are
 * the thing that is actually TRUE.
 *
 * It matters because the API is not the only way in. A migration, a psql
 * session, an admin script, a future service: none of them run our JavaScript.
 * If a rule only exists in a validator, it is not a rule.
 *
 * Every write here is rolled back, so the database is left as it was found.
 *
 * MULTI-TENANT:
 * Every operational insert explicitly supplies hotel_id.
 * Cross-hotel references must be rejected by composite foreign keys.
 */

import { pool } from "./src/config/db.js";

let passed = 0;
let failed = 0;

function check(name, condition, detail = "") {
  if (condition) {
    passed += 1;
    console.log(`PASS  ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL  ${name}  ${detail}`);
  }
}

/**
 * Run SQL that MUST be rejected, and confirm it was rejected by the named
 * constraint. Naming it matters: "some error happened" would also pass if the
 * table did not exist.
 */
async function mustReject(name, sql, params, expectedConstraint) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    const result = await client.query(sql, params);

    await client.query("ROLLBACK");

    failed += 1;
    console.log(
      `FAIL  ${name}  - the database ACCEPTED it (${result.rowCount} rows affected)`
    );
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});

    const matched =
      !expectedConstraint || err.constraint === expectedConstraint;

    if (matched) {
      passed += 1;
      console.log(`PASS  ${name}`);
    } else {
      failed += 1;
      console.log(
        `FAIL  ${name}  - rejected by ${err.constraint || err.code}, expected ${expectedConstraint}`
      );
    }
  } finally {
    client.release();
  }
}

/**
 * Run SQL that MUST be accepted.
 *
 * rowCount matters: a SELECT-based INSERT that inserts zero rows must not
 * produce a false PASS.
 */
async function mustAccept(name, sql, params = []) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    const result = await client.query(sql, params);

    if (result.rowCount === 0) {
      await client.query("ROLLBACK");

      failed += 1;
      console.log(`FAIL  ${name}  - no rows were affected`);
      return;
    }

    await client.query("ROLLBACK");

    passed += 1;
    console.log(`PASS  ${name}`);
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});

    failed += 1;
    console.log(
      `FAIL  ${name}  - rejected: ${err.constraint || err.message}`
    );
  } finally {
    client.release();
  }
}

async function finish() {
  console.log(`\n${"=".repeat(46)}`);
  console.log(`PASSED: ${passed}   FAILED: ${failed}`);

  await pool.end();
  process.exit(failed === 0 ? 0 : 1);
}

console.log("Checking the schema itself\n");

// A missing database should say so, not throw a connection stack trace.
try {
  await pool.query("SELECT 1");
} catch (err) {
  console.error(
    `\nCannot reach the database.\n\n` +
      `  Is the container running?   docker ps\n` +
      `  Start it:                    docker start hotel-db\n\n` +
      `  ${err.message}\n`
  );

  await pool.end();
  process.exit(1);
}

// ===========================================================================
// §37  The schema was built by migrations.
// ===========================================================================
console.log("--- §37  the schema was built by migrations ---");

const { rows: applied } = await pool.query(
  `SELECT filename FROM schema_migrations ORDER BY filename`
);

check(
  `all migrations are recorded (${applied.length})`,
  applied.length >= 21,
  `found ${applied.length}`
);

check(
  "migration 021_multi_tenant.sql is recorded",
  applied.some((m) => m.filename === "021_multi_tenant.sql")
);

const EXPECTED_TABLES = [
  "hotels",
  "users",
  "employees",
  "guests",
  "rooms",
  "bookings",
  "housekeeping",
  "payments",
  "invoices",
  "food_orders",
  "food_order_items",
  "inventory",
  "inventory_movements",
  "inventory_units",
  "maintenance",
  "menu_categories",
  "menu_items",
  "schema_migrations",
];

const { rows: tables } = await pool.query(
  `SELECT table_name
     FROM information_schema.tables
    WHERE table_schema = 'public'
    ORDER BY table_name`
);

const names = tables.map((t) => t.table_name);

for (const table of EXPECTED_TABLES) {
  check(`table ${table} exists`, names.includes(table));
}

// Do not continue with SQL tests if the multi-tenant schema is not present.
const missingTables = EXPECTED_TABLES.filter(
  (table) => !names.includes(table)
);

if (
  !applied.some((m) => m.filename === "021_multi_tenant.sql") ||
  missingTables.length > 0
) {
  console.log(
    "\nSchema prerequisites are missing. Fix/apply the migrations before running the remaining tests."
  );

  await finish();
}

const { rows: ext } = await pool.query(
  `SELECT 1 FROM pg_extension WHERE extname = 'btree_gist'`
);

check("btree_gist extension is installed", ext.length === 1);

// ---------------------------------------------------------------------------
// Shared test references.
//
// All these references point to the original Default Hotel. The test suite
// expects the existing hotel to have its normal seed records.
// ---------------------------------------------------------------------------

const anyHotel = `
  (SELECT hotel_id
     FROM hotels
    WHERE slug = 'default-hotel')
`;

const anyGuest = `
  (SELECT guest_id
     FROM guests
    WHERE hotel_id = ${anyHotel}
    LIMIT 1)
`;

const anyRoom = `
  (SELECT room_id
     FROM rooms
    WHERE hotel_id = ${anyHotel}
    ORDER BY room_id DESC
    LIMIT 1)
`;

const anyBooking = `
  (SELECT booking_id
     FROM bookings
    WHERE hotel_id = ${anyHotel}
    LIMIT 1)
`;

const anyInventoryItem = `
  (SELECT item_id
     FROM inventory
    WHERE hotel_id = ${anyHotel}
    LIMIT 1)
`;

const anyMenuCategory = `
  (SELECT category_id
     FROM menu_categories
    WHERE hotel_id = ${anyHotel}
    LIMIT 1)
`;

const anyFoodOrder = `
  (SELECT order_id
     FROM food_orders
    WHERE hotel_id = ${anyHotel}
    LIMIT 1)
`;

// Make sure the required test fixtures exist. Otherwise SELECT-based test
// queries could affect zero rows and produce misleading results.
const { rows: fixtureRows } = await pool.query(
  `SELECT
     EXISTS (
       SELECT 1 FROM hotels WHERE slug = 'default-hotel'
     ) AS has_hotel,
     EXISTS (
       SELECT 1 FROM guests WHERE hotel_id = ${anyHotel}
     ) AS has_guest,
     EXISTS (
       SELECT 1 FROM rooms WHERE hotel_id = ${anyHotel}
     ) AS has_room,
     EXISTS (
       SELECT 1 FROM bookings WHERE hotel_id = ${anyHotel}
     ) AS has_booking,
     EXISTS (
       SELECT 1 FROM inventory WHERE hotel_id = ${anyHotel}
     ) AS has_inventory,
     EXISTS (
       SELECT 1 FROM menu_categories WHERE hotel_id = ${anyHotel}
     ) AS has_category,
     EXISTS (
       SELECT 1 FROM food_orders WHERE hotel_id = ${anyHotel}
     ) AS has_food_order`
);

const fixtures = fixtureRows[0];

const missingFixtures = Object.entries(fixtures)
  .filter(([, exists]) => !exists)
  .map(([name]) => name);

check(
  "Default Hotel has the records required by schema tests",
  missingFixtures.length === 0,
  missingFixtures.length
    ? `missing: ${missingFixtures.join(", ")}. Run the seed script after migration 021.`
    : ""
);

if (missingFixtures.length > 0) {
  await finish();
}

// ===========================================================================
// Foreign keys are enforced.
// ===========================================================================
console.log("\n--- foreign keys are enforced ---");

await mustReject(
  "a booking cannot point at a guest that does not exist",
  `INSERT INTO bookings
     (hotel_id, guest_id, room_id, check_in, check_out)
   VALUES
     (${anyHotel}, 999999, ${anyRoom}, '2030-01-01', '2030-01-02')`,
  [],
  "bookings_guest_id_fkey"
);

await mustReject(
  "a booking cannot point at a room that does not exist",
  `INSERT INTO bookings
     (hotel_id, guest_id, room_id, check_in, check_out)
   VALUES
     (${anyHotel}, ${anyGuest}, 999999, '2030-01-01', '2030-01-02')`,
  [],
  "bookings_room_id_fkey"
);

await mustReject(
  "a payment cannot point at a booking that does not exist",
  `INSERT INTO payments
     (hotel_id, booking_id, amount, payment_method)
   VALUES
     (${anyHotel}, 999999, 100, 'Cash')`,
  [],
  "payments_booking_id_fkey"
);

// Create a room and booking inside the test transaction, then attempt to
// delete that room. The original room-in-use rule must still be enforced.
// A room with an existing booking must not be deletable.
{
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const roomResult = await client.query(
      `INSERT INTO rooms
         (hotel_id, room_number, floor, room_type, price_per_night, capacity)
       VALUES
         (${anyHotel}, 'SCHEMADEL', 9, 'Standard', 100, 2)
       RETURNING room_id`
    );

    const roomId = roomResult.rows[0].room_id;

    await client.query(
      `INSERT INTO bookings
         (hotel_id, guest_id, room_id, check_in, check_out)
       VALUES
         (${anyHotel}, ${anyGuest}, $1, DATE '2033-01-10', DATE '2033-01-12')`,
      [roomId]
    );

    await client.query(
      `DELETE FROM rooms WHERE room_id = $1`,
      [roomId]
    );

    await client.query("ROLLBACK");

    failed++;
    console.log(
      "FAIL  a room in use cannot be deleted - database ACCEPTED deletion"
    );
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});

    if (err.constraint === "bookings_room_id_fkey") {
      passed++;
      console.log("PASS  a room in use cannot be deleted");
    } else {
      failed++;
      console.log(
        `FAIL  a room in use cannot be deleted - rejected by ${
          err.constraint || err.code || err.message
        }`
      );
    }
  } finally {
    client.release();
  }
}

// ===========================================================================
// CHECK constraints are enforced.
// ===========================================================================
console.log("\n--- CHECK constraints are enforced ---");

await mustReject(
  "check_out cannot be on or before check_in",
  `INSERT INTO bookings
     (hotel_id, guest_id, room_id, check_in, check_out)
   VALUES
     (${anyHotel}, ${anyGuest}, ${anyRoom}, '2031-05-10', '2031-05-10')`,
  [],
  "bookings_dates_check"
);

await mustReject(
  "a booking needs at least one adult",
  `INSERT INTO bookings
     (hotel_id, guest_id, room_id, check_in, check_out, adults)
   VALUES
     (${anyHotel}, ${anyGuest}, ${anyRoom}, '2031-06-10', '2031-06-12', 0)`,
  [],
  "bookings_adults_check"
);

await mustReject(
  "children cannot be negative",
  `INSERT INTO bookings
     (hotel_id, guest_id, room_id, check_in, check_out, children)
   VALUES
     (${anyHotel}, ${anyGuest}, ${anyRoom}, '2031-07-10', '2031-07-12', -1)`,
  [],
  "bookings_children_check"
);

await mustReject(
  "booking_status is a fixed list, not free text",
  `INSERT INTO bookings
     (hotel_id, guest_id, room_id, check_in, check_out, booking_status)
   VALUES
     (${anyHotel}, ${anyGuest}, ${anyRoom}, '2031-08-10', '2031-08-12', 'Happy')`,
  [],
  "bookings_status_check"
);

await mustReject(
  "room status is a fixed list",
  `UPDATE rooms
      SET status = 'Whatever'
    WHERE hotel_id = ${anyHotel}
      AND room_id = ${anyRoom}`,
  [],
  "rooms_status_check"
);

await mustReject(
  "a payment amount must be positive",
  `INSERT INTO payments
     (hotel_id, booking_id, amount, payment_method)
   VALUES
     (${anyHotel}, ${anyBooking}, 0, 'Cash')`,
  [],
  "payments_amount_check"
);

await mustReject(
  "payment_method is a fixed list",
  `INSERT INTO payments
     (hotel_id, booking_id, amount, payment_method)
   VALUES
     (${anyHotel}, ${anyBooking}, 100, 'Barter')`,
  [],
  "payments_method_check"
);

await mustReject(
  "stock cannot go negative",
  `UPDATE inventory
      SET quantity = -1
    WHERE hotel_id = ${anyHotel}
      AND item_id = ${anyInventoryItem}`,
  [],
  "inventory_quantity_check"
);

await mustReject(
  "an invoice total must add up",
  `WITH b AS (
     INSERT INTO bookings
       (hotel_id, guest_id, room_id, check_in, check_out)
     VALUES
       (${anyHotel}, ${anyGuest}, ${anyRoom},
        DATE '2034-01-10', DATE '2034-01-12')
     RETURNING hotel_id, booking_id
   )
   INSERT INTO invoices
     (hotel_id, booking_id, subtotal, gst, discount, grand_total)
   SELECT hotel_id, booking_id, 1000, 120, 0, 9999
     FROM b`,
  [],
  "invoices_total_check"
);

await mustReject(
  "a resolved ticket must have a resolved date",
  `INSERT INTO maintenance
     (hotel_id, room_id, problem, status)
   VALUES
     (${anyHotel}, ${anyRoom}, 'schema probe', 'Resolved')`,
  [],
  "maintenance_resolved_check"
);

await mustReject(
  "a stock movement must balance",
  `INSERT INTO inventory_movements
     (hotel_id, item_id, quantity_before, change, quantity_after)
   VALUES
     (${anyHotel}, ${anyInventoryItem}, 10, 5, 999)`,
  [],
  "inventory_movements_math_check"
);

// Migration 021 changes room-number uniqueness from global to hotel-level.
await mustReject(
  "a room number is unique within the same hotel",
  `INSERT INTO rooms
     (hotel_id, room_number, floor, room_type, price_per_night, capacity)
   SELECT
     hotel_id, room_number, 1, 'Standard', 100, 1
   FROM rooms
   WHERE hotel_id = ${anyHotel}
   LIMIT 1`,
  [],
  "rooms_hotel_room_number_unique"
);

// Self-contained so it holds on a database with no invoices yet: make a
// booking, give it one invoice, then a SECOND invoice for the same booking
// must be refused. The whole thing rolls back, per mustReject.
await mustReject(
  "one invoice per booking",
  `WITH b AS (
     INSERT INTO bookings
       (hotel_id, guest_id, room_id, check_in, check_out)
     VALUES
       (${anyHotel}, ${anyGuest}, ${anyRoom},
        DATE '2032-01-10', DATE '2032-01-12')
     RETURNING hotel_id, booking_id
   ),
   first AS (
     INSERT INTO invoices
       (hotel_id, booking_id, subtotal, gst, discount, grand_total)
     SELECT hotel_id, booking_id, 100, 0, 0, 100
       FROM b
     RETURNING hotel_id, booking_id
   )
   INSERT INTO invoices
     (hotel_id, booking_id, subtotal, gst, discount, grand_total)
   SELECT hotel_id, booking_id, 200, 0, 0, 200
     FROM first`,
  [],
  "invoices_booking_id_key"
);

await mustReject(
  "a user email is unique",
  `INSERT INTO users
     (hotel_id, full_name, email, password_hash)
   VALUES
     (${anyHotel}, 'Clone',
      (SELECT email FROM users LIMIT 1), 'x')`,
  [],
  "users_email_key"
);

await mustReject(
  "a user role is a fixed list",
  `INSERT INTO users
     (hotel_id, full_name, email, password_hash, role)
   VALUES
     (${anyHotel}, 'Ghost', 'ghost-schema@hotel.test', 'x', 'Overlord')`,
  [],
  "users_role_check"
);

// ===========================================================================
// Multi-tenant constraints.
// ===========================================================================
console.log("\n--- multi-tenant relationships are enforced ---");

// A guest belonging to another hotel cannot be used by this hotel's booking.
await mustReject(
  "a booking cannot reference another hotel's guest",
  `WITH h AS (
     INSERT INTO hotels (hotel_name, slug)
     VALUES ('Schema Probe Hotel', 'schema-probe-guest')
     RETURNING hotel_id
   ),
   g AS (
     INSERT INTO guests (hotel_id, full_name, phone)
     SELECT hotel_id, 'Other Hotel Guest', '9999999991'
       FROM h
     RETURNING guest_id
   )
   INSERT INTO bookings
     (hotel_id, guest_id, room_id, check_in, check_out)
   SELECT
     ${anyHotel}, g.guest_id, ${anyRoom},
     DATE '2035-01-10', DATE '2035-01-12'
   FROM g`,
  [],
  "bookings_guest_tenant_fkey"
);

// A room belonging to another hotel cannot be used by this hotel's booking.
await mustReject(
  "a booking cannot reference another hotel's room",
  `WITH h AS (
     INSERT INTO hotels (hotel_name, slug)
     VALUES ('Schema Probe Hotel', 'schema-probe-room')
     RETURNING hotel_id
   ),
   r AS (
     INSERT INTO rooms
       (hotel_id, room_number, floor, room_type, price_per_night, capacity)
     SELECT
       hotel_id, 'OTHROOM01', 1, 'Standard', 100, 2
     FROM h
     RETURNING room_id
   )
   INSERT INTO bookings
     (hotel_id, guest_id, room_id, check_in, check_out)
   SELECT
     ${anyHotel}, ${anyGuest}, r.room_id,
     DATE '2035-02-10', DATE '2035-02-12'
   FROM r`,
  [],
  "bookings_room_tenant_fkey"
);

// A payment belonging to this hotel cannot reference another hotel's booking.
await mustReject(
  "a payment cannot reference another hotel's booking",
  `WITH h AS (
     INSERT INTO hotels (hotel_name, slug)
     VALUES ('Schema Probe Hotel', 'schema-probe-payment')
     RETURNING hotel_id
   ),
   g AS (
     INSERT INTO guests (hotel_id, full_name, phone)
     SELECT hotel_id, 'Payment Test Guest', '9999999992'
       FROM h
     RETURNING hotel_id, guest_id
   ),
   r AS (
     INSERT INTO rooms
       (hotel_id, room_number, floor, room_type, price_per_night, capacity)
     SELECT
       hotel_id, 'PAYROOM01', 1, 'Standard', 100, 2
     FROM h
     RETURNING hotel_id, room_id
   ),
   b AS (
     INSERT INTO bookings
       (hotel_id, guest_id, room_id, check_in, check_out)
     SELECT
       g.hotel_id, g.guest_id, r.room_id,
       DATE '2035-03-10', DATE '2035-03-12'
     FROM g
     JOIN r ON r.hotel_id = g.hotel_id
     RETURNING booking_id
   )
   INSERT INTO payments
     (hotel_id, booking_id, amount, payment_method)
   SELECT ${anyHotel}, booking_id, 100, 'Cash'
     FROM b`,
  [],
  "payments_booking_tenant_fkey"
);

// Room numbers may be reused by different hotels.
await mustAccept(
  "the same room number is allowed in different hotels",
  `WITH h AS (
     INSERT INTO hotels (hotel_name, slug)
     VALUES ('Schema Probe Hotel', 'schema-probe-room-unique')
     RETURNING hotel_id
   ),
   first_room AS (
     INSERT INTO rooms
       (hotel_id, room_number, floor, room_type, price_per_night, capacity)
     VALUES
       (${anyHotel}, 'SAME-ROOM', 1, 'Standard', 100, 2)
     RETURNING room_id
   )
   INSERT INTO rooms
     (hotel_id, room_number, floor, room_type, price_per_night, capacity)
   SELECT
     hotel_id, 'SAME-ROOM', 1, 'Standard', 100, 2
   FROM h`
);

// ===========================================================================
// The menu.
// ===========================================================================
console.log("\n--- the menu ---");

await mustReject(
  "a menu item must belong to a real category",
  `INSERT INTO menu_items
     (hotel_id, category_id, name, price)
   VALUES
     (${anyHotel}, 999999, 'Ghost', 10)`,
  [],
  "menu_items_category_id_fkey"
);

await mustReject(
  "a menu price must be greater than zero",
  `INSERT INTO menu_items
     (hotel_id, category_id, name, price)
   VALUES
     (${anyHotel}, ${anyMenuCategory}, 'Free', 0)`,
  [],
  "menu_items_price_check"
);

await mustReject(
  "a food order line cannot reference a menu item that does not exist",
  `INSERT INTO food_order_items
     (hotel_id, order_id, menu_item_id, food_name, price, quantity)
   VALUES
     (${anyHotel}, ${anyFoodOrder}, 999999, 'x', 10, 1)`,
  [],
  "food_order_items_menu_item_id_fkey"
);

await mustAccept(
  "a food order line MAY have a null menu_item_id (historical rows)",
  `INSERT INTO food_order_items
     (hotel_id, order_id, menu_item_id, food_name, price, quantity)
   VALUES
     (${anyHotel}, ${anyFoodOrder}, NULL, 'Legacy line', 50, 1)`
);

// ===========================================================================
// The double-booking exclusion constraint.
// ===========================================================================
console.log("\n--- the double-booking exclusion constraint ---");

/**
 * The heart of it. These run as raw SQL, so no application code is involved -
 * the database refusing on its own is what makes it safe against two
 * receptionists acting at the same instant.
 *
 * Each test creates its own room and first booking inside the transaction.
 * mustAccept/mustReject rolls the whole transaction back afterwards.
 */
const setup = `
  WITH r AS (
    INSERT INTO rooms
      (hotel_id, room_number, floor, room_type, price_per_night, capacity)
    VALUES
      (${anyHotel}, 'SCHEMA-X', 9, 'Standard', 100, 2)
    RETURNING hotel_id, room_id
  ),
  first AS (
    INSERT INTO bookings
      (hotel_id, guest_id, room_id, check_in, check_out)
    SELECT
      r.hotel_id, ${anyGuest}, r.room_id,
      DATE '2031-09-10', DATE '2031-09-13'
    FROM r
    RETURNING room_id
  )
`;

await mustReject(
  "10-13 Sep blocks 11-12 Sep (contained)",
  `${setup}
   INSERT INTO bookings
     (hotel_id, guest_id, room_id, check_in, check_out)
   SELECT
     ${anyHotel}, ${anyGuest}, room_id,
     DATE '2031-09-11', DATE '2031-09-12'
   FROM first`,
  [],
  "prevent_overlapping_bookings"
);

await mustReject(
  "10-13 Sep blocks 12-15 Sep (overlapping the end)",
  `${setup}
   INSERT INTO bookings
     (hotel_id, guest_id, room_id, check_in, check_out)
   SELECT
     ${anyHotel}, ${anyGuest}, room_id,
     DATE '2031-09-12', DATE '2031-09-15'
   FROM first`,
  [],
  "prevent_overlapping_bookings"
);

await mustReject(
  "10-13 Sep blocks 8-11 Sep (overlapping the start)",
  `${setup}
   INSERT INTO bookings
     (hotel_id, guest_id, room_id, check_in, check_out)
   SELECT
     ${anyHotel}, ${anyGuest}, room_id,
     DATE '2031-09-08', DATE '2031-09-11'
   FROM first`,
  [],
  "prevent_overlapping_bookings"
);

await mustAccept(
  "10-13 Sep ALLOWS 13-15 Sep (same-day turnover)",
  `${setup}
   INSERT INTO bookings
     (hotel_id, guest_id, room_id, check_in, check_out)
   SELECT
     ${anyHotel}, ${anyGuest}, room_id,
     DATE '2031-09-13', DATE '2031-09-15'
   FROM first`
);

await mustAccept(
  "10-13 Sep ALLOWS 8-10 Sep (arriving as they leave)",
  `${setup}
   INSERT INTO bookings
     (hotel_id, guest_id, room_id, check_in, check_out)
   SELECT
     ${anyHotel}, ${anyGuest}, room_id,
     DATE '2031-09-08', DATE '2031-09-10'
   FROM first`
);

await mustAccept(
  "a CANCELLED booking does not block the room",
  `WITH r AS (
     INSERT INTO rooms
       (hotel_id, room_number, floor, room_type, price_per_night, capacity)
     VALUES
       (${anyHotel}, 'SCHEMA-Y', 9, 'Standard', 100, 2)
     RETURNING hotel_id, room_id
   ),
   first AS (
     INSERT INTO bookings
       (hotel_id, guest_id, room_id, check_in, check_out, booking_status)
     SELECT
       r.hotel_id, ${anyGuest}, r.room_id,
       DATE '2031-10-10', DATE '2031-10-13', 'Cancelled'
     FROM r
     RETURNING room_id
   )
   INSERT INTO bookings
     (hotel_id, guest_id, room_id, check_in, check_out)
   SELECT
     ${anyHotel}, ${anyGuest}, room_id,
     DATE '2031-10-11', DATE '2031-10-12'
   FROM first`
);

// 019: an early check-out records released_on; from that date the stay no
// longer blocks the room. Same-day release = an empty range = blocks nothing.
await mustAccept(
  "a stay released on its check-in day does not block that day",
  `WITH r AS (
     INSERT INTO rooms
       (hotel_id, room_number, floor, room_type, price_per_night, capacity)
     VALUES
       (${anyHotel}, 'SCHEMA-R1', 9, 'Standard', 100, 2)
     RETURNING hotel_id, room_id
   ),
   first AS (
     INSERT INTO bookings
       (hotel_id, guest_id, room_id, check_in, check_out, booking_status, released_on)
     SELECT
       r.hotel_id, ${anyGuest}, r.room_id,
       DATE '2031-12-10', DATE '2031-12-11',
       'CheckedOut', DATE '2031-12-10'
     FROM r
     RETURNING room_id
   )
   INSERT INTO bookings
     (hotel_id, guest_id, room_id, check_in, check_out)
   SELECT
     ${anyHotel}, ${anyGuest}, room_id,
     DATE '2031-12-10', DATE '2031-12-11'
   FROM first`
);

await mustReject(
  "an UNreleased stay still blocks exactly as before",
  `WITH r AS (
     INSERT INTO rooms
       (hotel_id, room_number, floor, room_type, price_per_night, capacity)
     VALUES
       (${anyHotel}, 'SCHEMA-R2', 9, 'Standard', 100, 2)
     RETURNING hotel_id, room_id
   ),
   first AS (
     INSERT INTO bookings
       (hotel_id, guest_id, room_id, check_in, check_out, booking_status)
     SELECT
       r.hotel_id, ${anyGuest}, r.room_id,
       DATE '2031-12-10', DATE '2031-12-11', 'CheckedOut'
     FROM r
     RETURNING room_id
   )
   INSERT INTO bookings
     (hotel_id, guest_id, room_id, check_in, check_out)
   SELECT
     ${anyHotel}, ${anyGuest}, room_id,
     DATE '2031-12-10', DATE '2031-12-11'
   FROM first`,
  [],
  "prevent_overlapping_bookings"
);

await mustReject(
  "a stay released mid-way still blocks the nights before its release",
  `WITH r AS (
     INSERT INTO rooms
       (hotel_id, room_number, floor, room_type, price_per_night, capacity)
     VALUES
       (${anyHotel}, 'SCHEMA-R3', 9, 'Standard', 100, 2)
     RETURNING hotel_id, room_id
   ),
   first AS (
     INSERT INTO bookings
       (hotel_id, guest_id, room_id, check_in, check_out, booking_status, released_on)
     SELECT
       r.hotel_id, ${anyGuest}, r.room_id,
       DATE '2031-12-10', DATE '2031-12-12',
       'CheckedOut', DATE '2031-12-12'
     FROM r
     RETURNING room_id
   )
   INSERT INTO bookings
     (hotel_id, guest_id, room_id, check_in, check_out)
   SELECT
     ${anyHotel}, ${anyGuest}, room_id,
     DATE '2031-12-11', DATE '2031-12-12'
   FROM first`,
  [],
  "prevent_overlapping_bookings"
);

await mustReject(
  "released_on cannot be before check_in",
  `INSERT INTO bookings
     (hotel_id, guest_id, room_id, check_in, check_out, released_on)
   VALUES
     (${anyHotel}, ${anyGuest}, ${anyRoom},
      '2032-01-10', '2032-01-12', '2032-01-09')`,
  [],
  "bookings_released_on_check"
);

await mustAccept(
  "the same dates in a DIFFERENT room are fine",
  `WITH r1 AS (
     INSERT INTO rooms
       (hotel_id, room_number, floor, room_type, price_per_night, capacity)
     VALUES
       (${anyHotel}, 'SCHEMA-A', 9, 'Standard', 100, 2)
     RETURNING hotel_id, room_id
   ),
   r2 AS (
     INSERT INTO rooms
       (hotel_id, room_number, floor, room_type, price_per_night, capacity)
     VALUES
       (${anyHotel}, 'SCHEMA-B', 9, 'Standard', 100, 2)
     RETURNING room_id
   ),
   first AS (
     INSERT INTO bookings
       (hotel_id, guest_id, room_id, check_in, check_out)
     SELECT
       r1.hotel_id, ${anyGuest}, r1.room_id,
       DATE '2031-11-10', DATE '2031-11-13'
     FROM r1
     RETURNING booking_id
   )
   INSERT INTO bookings
     (hotel_id, guest_id, room_id, check_in, check_out)
   SELECT
     ${anyHotel}, ${anyGuest}, r2.room_id,
     DATE '2031-11-10', DATE '2031-11-13'
   FROM r2
   CROSS JOIN first`
);

await finish();