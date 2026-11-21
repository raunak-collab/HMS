/**
 * Development seed - a minimal, believable hotel to work against.
 *
 *   npm run seed
 *
 * THREE RULES THIS FILE OBEYS:
 *
 *  1. NO PASSWORDS IN SOURCE CONTROL. Every password comes from the
 *     environment. There is no default, no fallback, no "changeme" - a
 *     hardcoded credential in a repository is a credential in production
 *     eventually, because someone always forgets.
 *
 *  2. IT REFUSES TO RUN IN PRODUCTION. Seeds create known accounts with known
 *     passwords. That is exactly what you do not want on a live system.
 *
 *  3. IT IS IDEMPOTENT. Running it twice changes nothing the second time, so
 *     it is safe to re-run after a migration without wondering what it did.
 *
 * This is deliberately separate from migrations. Migrations define the SHAPE
 * of the database and must run everywhere including production. Seeds insert
 * DATA and must never run there.
 *
 * MULTI-TENANT:
 * Every seeded record belongs explicitly to the Default Hotel.
 * No insert relies on a database DEFAULT for hotel_id.
 */

import "../src/config/env.js";
import bcrypt from "bcryptjs";
import { pool } from "../src/config/db.js";
import { BCRYPT_ROUNDS } from "../src/config/auth.js";

const force = process.argv.includes("--force");

if (process.env.NODE_ENV === "production" && !force) {
  console.error(
    '\nRefusing to seed: NODE_ENV is "production".\n' +
      "Seeds create accounts with known passwords. If you really mean it, " +
      "pass --force.\n",
  );
  process.exit(1);
}

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD;
const MANAGER_EMAIL = process.env.SEED_MANAGER_EMAIL;
const MANAGER_PASSWORD = process.env.SEED_MANAGER_PASSWORD;

// One dev login per department, so every role can be exercised locally.
// Like the manager account, each is created only when BOTH its env vars are
// set - so nothing here bakes a password into source control.
const DEPT_ACCOUNTS = [
  [
    "Front Desk",
    process.env.SEED_RECEPTIONIST_EMAIL,
    process.env.SEED_RECEPTIONIST_PASSWORD,
    "Receptionist",
  ],
  [
    "Housekeeping",
    process.env.SEED_HOUSEKEEPING_EMAIL,
    process.env.SEED_HOUSEKEEPING_PASSWORD,
    "Housekeeping",
  ],
  [
    "Restaurant",
    process.env.SEED_RESTAURANT_EMAIL,
    process.env.SEED_RESTAURANT_PASSWORD,
    "Restaurant",
  ],
  [
    "Accounts",
    process.env.SEED_ACCOUNTANT_EMAIL,
    process.env.SEED_ACCOUNTANT_PASSWORD,
    "Accountant",
  ],
];

/**
 * Validate every password that will actually be used by the seed.
 *
 * bcrypt only uses the first 72 bytes of a password. Checking UTF-8 byte
 * length prevents two different passwords from accidentally becoming
 * equivalent after bcrypt truncation.
 */
function validateSeedPassword(label, password) {
  if (password.length < 8) {
    throw new Error(`${label} must be at least 8 characters long.`);
  }

  if (Buffer.byteLength(password, "utf8") > 72) {
    throw new Error(`${label} must not exceed 72 UTF-8 bytes (bcrypt limit).`);
  }
}

if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
  console.error(
    "\nSEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD must be set in .env.\n" +
      "They are deliberately not defaulted - see .env.example.\n",
  );
  process.exit(1);
}

// Validate all configured account passwords before connecting to the database.
try {
  validateSeedPassword("SEED_ADMIN_PASSWORD", ADMIN_PASSWORD);

  if (MANAGER_EMAIL && MANAGER_PASSWORD) {
    validateSeedPassword("SEED_MANAGER_PASSWORD", MANAGER_PASSWORD);
  }

  for (const [department, email, password] of DEPT_ACCOUNTS) {
    if (email && password) {
      validateSeedPassword(`${department} seed password`, password);
    }
  }
} catch (err) {
  console.error(`\nInvalid seed password: ${err.message}\n`);
  process.exit(1);
}

const client = await pool.connect();
const created = [];
const skipped = [];

try {
  await client.query("BEGIN");

  /**
   * Every insert below uses ON CONFLICT DO NOTHING against a UNIQUE column.
   * That is what makes this idempotent, and it is done by the database rather
   * than by a SELECT-then-INSERT that could race.
   *
   * The hotel is resolved once, inside this transaction. Every tenant-owned
   * query and insert below is explicitly scoped to this hotel_id.
   */
  const hotelResult = await client.query(
    `SELECT hotel_id
       FROM hotels
      WHERE slug = 'default-hotel'
      FOR SHARE`,
  );

  if (!hotelResult.rows[0]) {
    throw new Error(
      "Default Hotel was not found. Run the database migrations before seeding.",
    );
  }

  const hotelId = hotelResult.rows[0].hotel_id;

  // --- rooms ---------------------------------------------------------------
  const rooms = [
    ["101", 1, "Standard", 2000, 2],
    ["102", 1, "Deluxe", 3000, 2],
    ["103", 1, "Standard", 2000, 3],
    ["201", 2, "Suite", 5000, 4],
    ["202", 2, "Deluxe", 3200, 2],
  ];

  for (const [number, floor, type, price, capacity] of rooms) {
    const { rowCount } = await client.query(
      `INSERT INTO rooms
         (hotel_id, room_number, floor, room_type, price_per_night, capacity)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (hotel_id, room_number) DO NOTHING`,
      [hotelId, number, floor, type, price, capacity],
    );

    (rowCount ? created : skipped).push(`room ${number}`);
  }

  // --- employees -----------------------------------------------------------
  // No unique column to conflict on, so guard by name+phone instead.
  // The hotel_id condition prevents matching another hotel's employee.
  const employees = [
    [
      "Amit Kumar",
      "9000000001",
      "Housekeeping",
      "Cleaner",
      "2025-01-10",
      18000,
    ],
    [
      "Sunita Devi",
      "9000000002",
      "Reception",
      "Front Desk",
      "2025-03-01",
      22000,
    ],
  ];

  for (const [name, phone, dept, role, joined, salary] of employees) {
    const { rows } = await client.query(
      `SELECT employee_id
         FROM employees
        WHERE hotel_id = $1
          AND full_name = $2
          AND phone = $3`,
      [hotelId, name, phone],
    );

    if (rows[0]) {
      skipped.push(`employee ${name}`);
      continue;
    }

    await client.query(
      `INSERT INTO employees
         (hotel_id, full_name, phone, department, role, joining_date, salary)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [hotelId, name, phone, dept, role, joined, salary],
    );

    created.push(`employee ${name}`);
  }

  // --- inventory -----------------------------------------------------------
  const items = [
    ["Soap", 50, "pieces", 10, "ABC Supplies"],
    ["Bath Towel", 40, "pieces", 15, "ABC Supplies"],
    ["Shampoo", 8, "bottles", 20, "XYZ Traders"], // deliberately low
  ];

  for (const [name, qty, unit, min, supplier] of items) {
    const { rowCount } = await client.query(
      `INSERT INTO inventory
         (hotel_id, item_name, quantity, unit, minimum_stock, supplier)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (hotel_id, item_name) DO NOTHING`,
      [hotelId, name, qty, unit, min, supplier],
    );

    (rowCount ? created : skipped).push(`item ${name}`);
  }

  // --- menu ----------------------------------------------------------------
  // Categories first, then items keyed to them. Both guard against re-running:
  // there is no ON CONFLICT target that fits the partial unique index cleanly,
  // so we check by name and insert only when absent - the same shape as the
  // employees block above.
  //
  // hotel_id is included in both lookups so another hotel's category or menu
  // item can never be reused accidentally.
  const categories = [
    ["Breakfast", "Morning dishes", 1],
    ["Main Course", "Lunch and dinner", 2],
    ["Snacks", "Light bites", 3],
    ["Beverages", "Hot and cold drinks", 4],
    ["Desserts", "Sweets", 5],
  ];

  const categoryId = {};

  for (const [name, description, order] of categories) {
    const found = await client.query(
      `SELECT category_id
         FROM menu_categories
        WHERE hotel_id = $1
          AND LOWER(name) = LOWER($2)
          AND is_active = TRUE`,
      [hotelId, name],
    );

    if (found.rows[0]) {
      categoryId[name] = found.rows[0].category_id;
      skipped.push(`category ${name}`);
      continue;
    }

    const { rows } = await client.query(
      `INSERT INTO menu_categories
         (hotel_id, name, description, display_order)
       VALUES ($1, $2, $3, $4)
       RETURNING category_id`,
      [hotelId, name, description, order],
    );

    categoryId[name] = rows[0].category_id;
    created.push(`category ${name}`);
  }

  const menuItems = [
    ["Breakfast", "Masala Dosa", 120],
    ["Breakfast", "Idli Sambar", 90],
    ["Main Course", "Paneer Butter Masala", 260],
    ["Main Course", "Veg Biryani", 220],
    ["Snacks", "Samosa (2 pcs)", 60],
    ["Beverages", "Tea", 30],
    ["Beverages", "Cold Coffee", 110],
    ["Beverages", "Fresh Lime Soda", 70],
    ["Desserts", "Gulab Jamun", 80],
  ];

  for (const [category, name, price] of menuItems) {
    const cat = categoryId[category];

    if (!cat) {
      throw new Error(`Seed category "${category}" was not resolved.`);
    }

    const found = await client.query(
      `SELECT menu_item_id
         FROM menu_items
        WHERE hotel_id = $1
          AND category_id = $2
          AND LOWER(name) = LOWER($3)
          AND is_active = TRUE`,
      [hotelId, cat, name],
    );

    if (found.rows[0]) {
      skipped.push(`menu ${name}`);
      continue;
    }

    await client.query(
      `INSERT INTO menu_items (hotel_id, category_id, name, price)
       VALUES ($1, $2, $3, $4)`,
      [hotelId, cat, name, price],
    );

    created.push(`menu ${name}`);
  }

  // --- users ---------------------------------------------------------------
  // Email remains globally unique, so an existing account is never created
  // again even if it belongs to another hotel.
  const users = [["Hotel Admin", ADMIN_EMAIL, ADMIN_PASSWORD, "Admin"]];

  if (MANAGER_EMAIL && MANAGER_PASSWORD) {
    users.push(["Hotel Manager", MANAGER_EMAIL, MANAGER_PASSWORD, "Manager"]);
  }

  for (const [name, email, password, role] of DEPT_ACCOUNTS) {
    if (email && password) users.push([name, email, password, role]);
  }

  for (const [name, email, password, role] of users) {
    const { rows } = await client.query(
      `SELECT user_id, hotel_id
         FROM users
        WHERE LOWER(email) = LOWER($1)`,
      [email],
    );

    if (rows[0]) {
      // The Default Hotel's Admin email must not belong to another hotel.
      // Otherwise the seed could finish without creating its own Admin.
      if (role === "Admin" && String(rows[0].hotel_id) !== String(hotelId)) {
        throw new Error(
          `Admin email "${email}" already belongs to another hotel. ` +
            "Use a different SEED_ADMIN_EMAIL for the Default Hotel.",
        );
      }

      skipped.push(`user ${email}`);
      continue;
    }

    const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    await client.query(
      `INSERT INTO users (hotel_id, full_name, email, password_hash, role)
       VALUES ($1, $2, LOWER($3), $4, $5)`,
      [hotelId, name, email, hash, role],
    );

    created.push(`user ${email} (${role})`);
  }

  await client.query("COMMIT");

  console.log(`\nSeed complete for Default Hotel (ID: ${hotelId}).`);

  if (created.length) console.log(`  created: ${created.join(", ")}`);
  if (skipped.length) console.log(`  already present: ${skipped.join(", ")}`);

  /**
   * Say this loudly. The seed is idempotent, which means an account that
   * already exists is LEFT ALONE - including its password. Changing
   * SEED_ADMIN_PASSWORD and re-running the seed therefore does nothing, and
   * that is easy to misread as "the reset did not work".
   */
  const existingUsers = skipped.filter((s) => s.startsWith("user "));

  if (existingUsers.length) {
    console.log(
      `\n  NOTE: ${existingUsers.join(", ")} already existed, so ${
        existingUsers.length === 1 ? "its password was" : "their passwords were"
      } NOT changed.\n` + `  To reset one:  npm run set-password <email>`,
    );
  }

  console.log(
    `\nSign in as ${ADMIN_EMAIL} with the password from SEED_ADMIN_PASSWORD.\n`,
  );
} catch (err) {
  try {
    await client.query("ROLLBACK");
  } catch (rollbackError) {
    console.error(`Seed rollback failed: ${rollbackError.message}`);
  }

  console.error(`\nSeed failed: ${err.message}\n`);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
