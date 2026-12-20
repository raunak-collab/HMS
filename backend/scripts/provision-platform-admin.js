import readline from "node:readline/promises";
import bcrypt from "bcryptjs";

import { pool } from "../src/config/db.js";
import { BCRYPT_ROUNDS } from "../src/config/auth.js";

async function ask(question) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return rl.question(question).finally(() => rl.close());
}

/**
 * Reads a password without displaying its characters.
 * Requires an interactive terminal.
 */
function askHidden(question) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;

    if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
      return reject(
        new Error("Password input requires an interactive terminal.")
      );
    }

    process.stdout.write(question);

    let password = "";
    let completed = false;

    const cleanup = () => {
      stdin.removeListener("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stdout.write("\n");
    };

    const finish = (error, value) => {
      if (completed) return;
      completed = true;
      cleanup();

      if (error) reject(error);
      else resolve(value);
    };

    const onData = (chunk) => {
      for (const char of String(chunk)) {
        if (char === "\u0003") {
          return finish(new Error("Operation cancelled."));
        }

        if (char === "\r" || char === "\n") {
          return finish(null, password);
        }

        if (char === "\u007f" || char === "\b") {
          password = password.slice(0, -1);
          continue;
        }

        if (char === "\u0015") {
          password = "";
          continue;
        }

        if (char >= " " && char !== "\u007f") {
          password += char;
        }
      }
    };

    stdin.setEncoding("utf8");
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
  });
}

async function provisionPlatformAdmin() {
  console.log("\n=== HMS Platform Admin Provisioning ===\n");

  const fullName = (await ask("Full name: ")).trim();
  const email = (await ask("Email: ")).trim().toLowerCase();

  if (!fullName || fullName.length > 100) {
    throw new Error("Name must contain 1–100 characters.");
  }

  if (
    email.length > 100 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    throw new Error("Please enter a valid email address.");
  }

  const password = await askHidden("Password: ");
  const confirmation = await askHidden("Confirm password: ");

  if (password.length < 12) {
    throw new Error("Password must contain at least 12 characters.");
  }

  if (password.length > 128) {
    throw new Error("Password cannot exceed 128 characters.");
  }

  if (password !== confirmation) {
    throw new Error("Passwords do not match.");
  }

  // Check before hashing to avoid unnecessary bcrypt work.
  const existing = await pool.query(
    `SELECT platform_admin_id
       FROM platform_admins
      WHERE LOWER(email) = LOWER($1)
      LIMIT 1`,
    [email]
  );

  if (existing.rows.length > 0) {
    throw new Error("A Platform Admin with this email already exists.");
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  try {
    const result = await pool.query(
      `INSERT INTO platform_admins
         (full_name, email, password_hash)
       VALUES ($1, LOWER($2), $3)
       RETURNING platform_admin_id, full_name, email, status, created_at`,
      [fullName, email, passwordHash]
    );

    console.log("\nPlatform Admin created successfully.\n");
    console.table(result.rows[0]);
  } catch (error) {
    if (error.code === "23505") {
      throw new Error("A Platform Admin with this email already exists.");
    }

    throw error;
  }
}

try {
  await provisionPlatformAdmin();
} catch (error) {
  console.error("\nProvisioning failed:", error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}