
/**
 * Two gates, used on every protected route.
 *
 *   requireAuth  - are you anyone at all?
 *   requireRole  - are you allowed to do THIS?
 *
 * They are separate because the answers are different: a valid token that is
 * simply not permitted here is a 403, not a 401. 401 means "log in"; 403 means
 * "you are logged in and the answer is still no".
 *
 * MULTI-TENANT:
 * The authenticated user's hotel_id is loaded from the database on every
 * request. It is the trusted tenant identity for all protected operations.
 * Never take hotel_id from request body, query parameters or frontend state.
 */
import jwt from "jsonwebtoken";
import { JWT_SECRET } from "../config/auth.js";
import { AppError } from "./error.js";
import { pool } from "../config/db.js";

const unauthorized = (m) => new AppError(m, 401);
const forbidden = (m) => new AppError(m, 403);

export async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    const [scheme, token, ...extra] = header.trim().split(/\s+/);

    if (scheme !== "Bearer" || !token || extra.length > 0) {
      throw unauthorized("Missing or invalid Authorization header.");
    }

    let payload;
    try {
      payload = jwt.verify(token, JWT_SECRET);
    } catch (err) {
      // Distinguish these two: an expired token means log in again, a bad
      // signature means something is wrong. Never echo the library's message.
      throw unauthorized(
        err.name === "TokenExpiredError"
          ? "Your session has expired. Please log in again."
          : "Invalid token."
      );
    }

    /**
     * The token is trusted for WHO you are, not for WHAT you may do.
     *
     * A token issued this morning still says "Admin" after you were demoted at
     * noon, because the token cannot change once signed. So the role is read
     * from the database on every request. It costs one indexed lookup and it
     * means disabling an account takes effect immediately rather than in eight
     * hours.
     *
     * MULTI-TENANT:
     * hotel_id is also read from the database, never from the JWT or request.
     * This ensures that the current database ownership of the account is used
     * for every protected request.
     */
    const { rows } = await pool.query(
      `SELECT
         user_id,
         hotel_id,
         full_name,
         email,
         role,
         status,
         employee_id,
         token_version
       FROM users
       WHERE user_id = $1`,
      [payload.sub]
    );
    const user = rows[0];

    if (!user) throw unauthorized("This account no longer exists.");
    if (user.status !== "Active") throw forbidden("This account has been disabled.");

    // Every active user must belong to a hotel.
    // This is a defensive check in addition to the database NOT NULL constraint.
    if (!user.hotel_id) {
      throw forbidden("This account is not assigned to a hotel.");
    }

    /**
     * TOKEN VERSION - how an un-revokable token gets revoked.
     *
     * Every token is signed with the account's token_version. Changing a
     * password bumps that column, so every token signed with the old number
     * stops matching immediately - no token store, no blocklist, one integer.
     *
     * A timestamp cannot do this: `iat` is in whole seconds, so a token issued
     * in the same second as the change is indistinguishable from one issued
     * after it.
     */
    if ((payload.tv ?? 0) !== user.token_version) {
      throw unauthorized(
        "Your password was changed. Please sign in again."
      );
    }

    // req.user now contains the trusted tenant identity for this request.
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Usage: router.post("/", requireAuth, requireRole("Admin","Manager"), handler)
 *
 * Admin passes everything without being listed - otherwise every single route
 * would have to remember to include it, and the one that forgot would be the
 * bug.
 */
export function requireRole(...allowed) {
  return (req, res, next) => {
    if (!req.user) return next(unauthorized("Not authenticated."));
    if (req.user.role === "Admin" || allowed.includes(req.user.role)) return next();

    next(
      forbidden(
        `Your role (${req.user.role}) cannot do this. Allowed: ${allowed.join(", ")}.`
      )
    );
  };
}

/** Reads the token if one is present, but never rejects. For mixed routes. */
export async function optionalAuth(req, res, next) {
  if (!req.headers.authorization) return next();
  return requireAuth(req, res, next);
}
