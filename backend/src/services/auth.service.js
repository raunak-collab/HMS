
/**
 * Authentication.
 *
 * The rule that governs this whole file: the plaintext password exists only
 * inside these functions, for a few milliseconds, and is never written
 * anywhere - not the database, not a log line, not an error message.
 *
 * MULTI-TENANT:
 * - Public registration creates a hotel and its first Admin atomically.
 * - Admin-created staff accounts inherit the Admin's hotel_id.
 * - User administration is always scoped to the actor's hotel.
 * - Login remains global because email is globally unique.
 */
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { pool } from "../config/db.js";
import { AppError, notFoundError, conflict, badRequest } from "../middleware/error.js";
import { JWT_SECRET, TOKEN_EXPIRY, BCRYPT_ROUNDS } from "../config/auth.js";
import { buildUpdate } from "../utils/sql.js";

/** Never includes password_hash. There is no reason to send it anywhere. */
const PUBLIC = `user_id, hotel_id, full_name, email, role, employee_id, status, last_login_at, created_at`;

// helper function
function isEmailUniqueViolation(err) {
  return (
    err?.code === "23505" &&
    err?.constraint === "users_email_key"
  );
}

function issueToken(user) {
  /**
   * Keep the payload small and boring: an id, and enough to be useful in a log.
   * A JWT is signed, not encrypted - anyone can read its contents with a
   * base64 decoder. Nothing secret goes in here, ever.
   *
   * hotel_id is deliberately NOT taken from the token. requireAuth reads the
   * current hotel ownership from the database on every protected request.
   */
  return jwt.sign(
    {
      sub: user.user_id,
      email: user.email,
      role: user.role,
      // The account's token version. requireAuth rejects any token whose `tv`
      // no longer matches the column - that is how a password change signs
      // existing sessions out.
      tv: user.token_version ?? 0,
    },
    JWT_SECRET,
    { expiresIn: TOKEN_EXPIRY }
  );
}

/** Make a URL-friendly base slug; random suffix avoids name collisions. */
function makeHotelSlug(name) {
  const base = String(name)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 150);

  return `${base || "hotel"}-${randomBytes(4).toString("hex")}`;
}

/**
 * Public hotel registration.
 *
 * A new hotel and its first Admin account are created in ONE transaction.
 * If either insert fails, neither record is kept. The public caller cannot
 * choose a role, employee_id or hotel_id.
 */
export async function registerHotel(data) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Email is globally unique, not merely unique inside one hotel.
    const { rows: existing } = await client.query(
      `SELECT user_id
         FROM users
        WHERE LOWER(email) = LOWER($1)`,
      [data.email]
    );

    if (existing[0]) {
      throw conflict("An account with that email already exists.");
    }

    const slug = makeHotelSlug(data.hotel_name);

    const { rows: hotels } = await client.query(
      `INSERT INTO hotels (hotel_name, slug)
       VALUES ($1, $2)
       RETURNING hotel_id, hotel_name, slug, logo_url, theme_preset,
                 primary_color, accent_color, created_at`,
      [data.hotel_name, slug]
    );

    const hotel = hotels[0];

    // Give every new hotel its own predefined inventory units.
    await client.query(
      `INSERT INTO inventory_units (hotel_id, unit_name, is_custom)
   SELECT $1, unit_name, FALSE
   FROM unnest($2::text[]) AS units(unit_name)
   ON CONFLICT (hotel_id, unit_name) DO NOTHING`,
      [
        hotel.hotel_id,
        [
          "pieces",
          "bottles",
          "kg",
          "g",
          "litre",
          "ml",
          "box",
          "pack",
          "roll",
          "set",
          "dozen",
          "pair",
        ],
      ]
    );

    const password_hash = await bcrypt.hash(data.password, BCRYPT_ROUNDS);

    // The first account of a newly registered hotel is always its Admin.
    // Never accept role or employee_id from public registration.
    const { rows: users } = await client.query(
      `INSERT INTO users
         (hotel_id, full_name, email, password_hash, role)
       VALUES ($1, $2, LOWER($3), $4, 'Admin')
       RETURNING ${PUBLIC}`,
      [hotel.hotel_id, data.full_name, data.email, password_hash]
    );

    await client.query("COMMIT");

    return {
      ...users[0],
      hotel,
      createdHotel: true,
    };
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("Auth transaction rollback failed:", rollbackError);
    }

    // The database UNIQUE constraint remains the final authority if two
    // simultaneous registration requests use the same email.
    if (isEmailUniqueViolation(err)) {
      throw conflict("An account with that email already exists.");
    }

    throw err;
  } finally {
    client.release();
  }
}

/**
 * Create a staff account inside an existing hotel.
 *
 * This route is only for an authenticated Admin. The tenant is always taken
 * from actor.hotel_id, never from the submitted request body.
 */
export async function register(data, { actor = null } = {}) {
  if (!actor || actor.role !== "Admin") {
    throw new AppError("Only an Admin can create staff accounts.", 403);
  }

  if (!actor.hotel_id) {
    throw new AppError("Your account is not assigned to a hotel.", 403);
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const { rows: existing } = await client.query(
      `SELECT user_id
         FROM users
        WHERE LOWER(email) = LOWER($1)`,
      [data.email]
    );

    if (existing[0]) {
      throw conflict("An account with that email already exists.");
    }

    const password_hash = await bcrypt.hash(data.password, BCRYPT_ROUNDS);

    const { rows } = await client.query(
      `INSERT INTO users
         (hotel_id, full_name, email, password_hash, role, employee_id)
       VALUES ($1, $2, LOWER($3), $4, $5, $6)
       RETURNING ${PUBLIC}`,
      [
        actor.hotel_id,
        data.full_name,
        data.email,
        password_hash,
        data.role,
        data.employee_id,
      ]
    );

    await client.query("COMMIT");
    return rows[0];
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("Auth transaction rollback failed:", rollbackError);
    }

    if (isEmailUniqueViolation(err)) {
      throw conflict("An account with that email already exists.");
    }
    // The composite employee foreign key in the database will reject an
    // employee_id belonging to another hotel.
    if (err.code === "23503") {
      throw badRequest("The selected employee does not belong to your hotel.");
    }

    throw err;
  } finally {
    client.release();
  }
}

/**
 * Log in.
 *
 * Note there is ONE error message for "no such email" and for "wrong
 * password". Saying "no account with that email" tells an attacker which
 * addresses are real, which is half of a credential-stuffing attack done
 * for them. The user who genuinely mistyped is barely inconvenienced.
 */
export async function login({ email, password }) {
  const { rows } = await pool.query(
    `SELECT user_id, hotel_id, full_name, email, password_hash, role, status,
            employee_id, token_version
       FROM users
      WHERE LOWER(email) = $1`,
    [email]
  );
  const user = rows[0];

  /**
   * Compare even when the user does not exist, against a dummy hash.
   *
   * Without this, a missing email returns in ~1ms and a wrong password in
   * ~100ms - and that difference alone tells an attacker which emails are
   * registered. Doing the work either way removes the tell.
   */
  const hash = user?.password_hash ?? "$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidin";
  const ok = await bcrypt.compare(password, hash);

  if (!user || !ok) throw new AppError("Invalid email or password.", 401);
  if (user.status !== "Active") throw new AppError("This account has been disabled.", 403);

  await pool.query(
    `UPDATE users
        SET last_login_at = NOW()
      WHERE user_id = $1`,
    [user.user_id]
  );

  const { password_hash, ...safe } = user;
  return { token: issueToken(user), expires_in: TOKEN_EXPIRY, user: safe };
}

export async function me(userId) {
  const { rows } = await pool.query(
    `SELECT ${PUBLIC}
       FROM users
      WHERE user_id = $1`,
    [userId]
  );

  if (!rows[0]) throw notFoundError("Account not found.");
  return rows[0];
}

/**
 * Change password for the currently authenticated account.
 *
 * userId comes from req.user, not from the request body.
 */
export async function changePassword(userId, { current_password, new_password }) {
  const { rows } = await pool.query(
    `SELECT password_hash
       FROM users
      WHERE user_id = $1`,
    [userId]
  );

  if (!rows[0]) throw notFoundError("Account not found.");

  const ok = await bcrypt.compare(current_password, rows[0].password_hash);
  if (!ok) throw badRequest("Current password is incorrect.");

  const password_hash = await bcrypt.hash(new_password, BCRYPT_ROUNDS);

  /**
   * Bumping token_version is what actually signs the other sessions out -
   * every token signed with the old number stops matching in requireAuth.
   *
   * It invalidates the CALLER's token too, which is correct: there is no way
   * to tell one old token from another. So a fresh token is issued and
   * returned, and whoever changed their password stays signed in while
   * everyone else is turned out.
   */
  const { rows: updated } = await pool.query(
    `UPDATE users
        SET password_hash = $2,
            password_changed_at = NOW(),
            token_version = token_version + 1
      WHERE user_id = $1
      RETURNING user_id, email, role, token_version`,
    [userId, password_hash]
  );

  return {
    changed: true,
    message: "Password changed. Any other signed-in sessions have been ended.",
    token: issueToken(updated[0]),
  };
}

/**
 * List users belonging to the authenticated Admin's hotel only.
 */
export async function listUsers(query = {}, hotelId) {
  if (!hotelId) {
    throw new AppError("Hotel context is required.", 403);
  }

  const { rows } = await pool.query(
    `SELECT ${PUBLIC}
       FROM users
      WHERE hotel_id = $1
        AND ($2::text IS NULL OR role = $2)
        AND ($3::text IS NULL OR status = $3)
      ORDER BY role, full_name`,
    [hotelId, query.role || null, query.status || null]
  );

  return rows;
}

export async function getUser(userId, hotelId) {
  if (!hotelId) {
    throw new AppError("Hotel context is required.", 403);
  }

  const { rows } = await pool.query(
    `SELECT ${PUBLIC}
       FROM users
      WHERE user_id = $1
        AND hotel_id = $2`,
    [userId, hotelId]
  );

  if (!rows[0]) throw notFoundError(`No user with id ${userId}.`);
  return rows[0];
}

/**
 * An Admin editing accounts. Two guards worth having:
 *  - you cannot change your own role (no accidental self-demotion, and no
 *    quiet self-promotion either)
 *  - the last active Admin cannot be demoted or disabled, or nobody can ever
 *    administer the system again
 *
 * The target lookup and every Admin count are scoped to the actor's hotel.
 */

export async function updateUser(userId, data, actor) {
  if (!actor?.hotel_id) {
    throw new AppError("Hotel context is required.", 403);
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Lock this hotel's row so Admin updates in the same hotel
    // happen one at a time. This protects the last-Admin check.
    await client.query(
      `SELECT hotel_id
       FROM hotels
      WHERE hotel_id = $1
      FOR UPDATE`,
      [actor.hotel_id]
    );

    const { rows: target } = await client.query(
      `SELECT user_id, role, status
         FROM users
        WHERE user_id = $1
          AND hotel_id = $2
        FOR UPDATE`,
      [userId, actor.hotel_id]
    );

    if (!target[0]) {
      throw notFoundError(`No user with id ${userId}.`);
    }

    if (
      userId === actor.user_id &&
      data.role &&
      data.role !== target[0].role
    ) {
      throw badRequest("You cannot change your own role.");
    }

    const losingAdmin =
      target[0].role === "Admin" &&
      ((data.role && data.role !== "Admin") ||
        data.status === "Disabled");

    if (losingAdmin) {
      const { rows: admins } = await client.query(
        `SELECT COUNT(*)::int AS count
           FROM users
          WHERE hotel_id = $1
            AND role = 'Admin'
            AND status = 'Active'
            AND user_id <> $2`,
        [actor.hotel_id, userId]
      );

      if (admins[0].count === 0) {
        throw conflict(
          "This is the last active Admin. Promote someone else first."
        );
      }
    }

    const { clause, values, nextIndex } = buildUpdate(
      ["full_name", "role", "status", "employee_id"],
      data
    );

    const { rows } = await client.query(
      `UPDATE users
          SET ${clause}
        WHERE user_id = $1
          AND hotel_id = $${nextIndex}
        RETURNING ${PUBLIC}`,
      [userId, ...values, actor.hotel_id]
    );

    await client.query("COMMIT");
    return rows[0];
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("Auth transaction rollback failed:", rollbackError);
    }

    if (err.code === "23503") {
      throw badRequest(
        "The selected employee does not belong to your hotel."
      );
    }

    throw err;
  } finally {
    client.release();
  }
}
