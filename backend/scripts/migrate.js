
/**
 * Migration runner.
 *
 *   npm run migrate          apply everything not yet applied
 *   npm run migrate:status   show what is applied and what is pending
 *
 * Three properties that matter:
 *
 *  1. ORDERED. Files run in filename order, which is why they are numbered.
 *     Foreign keys mean order is not a style choice - `bookings` cannot exist
 *     before `rooms`.
 *
 *  2. RECORDED. Each applied file is written to a schema_migrations table, so
 *     running this twice is safe and a half-finished database can be resumed.
 *
 *  3. ATOMIC per file. Each migration runs inside its own transaction. A
 *     migration that fails half way leaves NO trace - you fix the SQL and run
 *     again, rather than hand-repairing a partly-migrated schema.
 */
import { readdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "../src/config/db.js";

const MIGRATIONS_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "migrations"
);

// Shared lock prevents two migration processes from applying files together.
const LOCK_KEY_1 = 7242026;
const LOCK_KEY_2 = 1;

async function acquireMigrationLock(client) {
  await client.query("SELECT pg_advisory_lock($1, $2)", [
    LOCK_KEY_1,
    LOCK_KEY_2,
  ]);
}

async function releaseMigrationLock(client) {
  await client.query("SELECT pg_advisory_unlock($1, $2)", [
    LOCK_KEY_1,
    LOCK_KEY_2,
  ]);
}

async function ensureTracking(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename   VARCHAR(255) PRIMARY KEY,
      checksum   VARCHAR(64)  NOT NULL,
      applied_at TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
}

function migrationFiles() {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((filename) => {
      const sql = readFileSync(join(MIGRATIONS_DIR, filename), "utf8");

      return {
        filename,
        sql,
        checksum: createHash("sha256").update(sql).digest("hex"),
      };
    });
}

async function applied(client) {
  const { rows: tracking } = await client.query(
    "SELECT to_regclass('public.schema_migrations') AS table_name"
  );

  // Status must not create or modify database objects.
  if (!tracking[0].table_name) {
    return new Map();
  }

  const { rows } = await client.query(
    `SELECT filename, checksum FROM schema_migrations`
  );

  return new Map(rows.map((r) => [r.filename, r.checksum]));
}

function verifyMigrationFiles(files, done) {
  const currentFiles = new Set(files.map((file) => file.filename));

  for (const filename of done.keys()) {
    if (!currentFiles.has(filename)) {
      throw new Error(
        `Applied migration ${filename} is missing from the migrations directory. ` +
          "Restore the original file; applied migrations must not be deleted."
      );
    }
  }
}

async function up() {
  const client = await pool.connect();
  let lockAcquired = false;
  let count = 0;

  try {
    await acquireMigrationLock(client);
    lockAcquired = true;

    await ensureTracking(client);

    const files = migrationFiles();
    const done = await applied(client);

    verifyMigrationFiles(files, done);

    for (const migration of files) {
      const previous = done.get(migration.filename);

      if (done.has(migration.filename)) {
        /**
         * Already applied. If the FILE has changed since, say so loudly and
         * stop: silently ignoring an edited migration means the schema in
         * front of you is not the schema in the repository, and nothing else
         * you test afterwards means anything.
         */
        if (previous !== migration.checksum) {
          throw new Error(
            `${migration.filename} was edited after it was applied.\n` +
              "Migrations are immutable once run. Add a NEW numbered file with " +
              "the change, or drop the database and re-run from scratch."
          );
        }

        continue;
      }

      process.stdout.write(`  applying ${migration.filename} ... `);

      try {
        await client.query("BEGIN");
        await client.query(migration.sql);

        await client.query(
          `INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)`,
          [migration.filename, migration.checksum]
        );

        await client.query("COMMIT");

        count += 1;
        console.log("ok");
      } catch (err) {
        // Preserve the original migration error even if rollback also fails.
        try {
          await client.query("ROLLBACK");
        } catch (rollbackError) {
          console.error("Rollback also failed:", rollbackError.message);
        }

        console.log("FAILED");
        throw err;
      }
    }

    console.log(
      count === 0
        ? "\nDatabase is already up to date."
        : `\nApplied ${count} migration(s).`
    );
  } finally {
    try {
      if (lockAcquired) {
        await releaseMigrationLock(client);
      }
    } finally {
      client.release();
      await pool.end();
    }
  }
}

async function status() {
  const client = await pool.connect();
  let lockAcquired = false;

  try {
    await acquireMigrationLock(client);
    lockAcquired = true;

    const files = migrationFiles();
    const done = await applied(client);

    verifyMigrationFiles(files, done);

    console.log("\n  status     migration");
    console.log("  ------     ---------");

    for (const migration of files) {
      const state = !done.has(migration.filename)
        ? "PENDING"
        : done.get(migration.filename) === migration.checksum
          ? "applied"
          : "CHANGED";

      console.log(`  ${state.padEnd(9)} ${migration.filename}`);
    }

    console.log();
  } finally {
    try {
      if (lockAcquired) {
        await releaseMigrationLock(client);
      }
    } finally {
      client.release();
      await pool.end();
    }
  }
}

const command = process.argv[2] || "up";

try {
  if (command === "status") {
    await status();
  } else if (command === "up") {
    await up();
  } else {
    console.error(`Unknown command "${command}". Use: up | status`);
    process.exitCode = 1;
  }
} catch (err) {
  console.error(`\nMigration failed:\n  ${err.message}\n`);
  process.exitCode = 1;
}
