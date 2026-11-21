/**
 * Small SQL helpers shared by every service.
 *
 * THE RULE THAT MATTERS: values go in as $1, $2, $3 parameters - never
 * concatenated into the string. `WHERE name = '${input}'` is how SQL injection
 * happens; a guest called  O'Brien  breaks it, and a guest called
 *   '; DROP TABLE bookings; --   does much worse.
 *
 * Column NAMES cannot be parameterised, so anywhere we build SQL dynamically
 * the names come from a hard-coded allowlist, never from the request.
 */
import { badRequest } from "../middleware/error.js";

/**
 * Builds the SET clause of a partial UPDATE from whichever fields were sent.
 *
 *   buildUpdate(["full_name","phone"], { phone: "999" }, 1)
 *   -> { clause: 'phone = $2', values: ["999"], nextIndex: 3 }
 *
 * `allowed` is the allowlist. A field the caller invented is ignored, so a
 * request can never reach a column we didn't intend to expose.
 */
export function buildUpdate(allowed, body, startIndex = 1) {
  const parts = [];
  const values = [];
  let i = startIndex;

  for (const column of allowed) {
    if (body[column] !== undefined) {
      i += 1;
      parts.push(`${column} = $${i}`);
      values.push(body[column]);
    }
  }

  if (parts.length === 0) {
    throw badRequest(
      `Nothing to update. Send at least one of: ${allowed.join(", ")}`
    );
  }

  return { clause: parts.join(", "), values, nextIndex: i + 1 };
}

/** LIMIT/OFFSET from ?page= and ?limit=, clamped so nobody can ask for 1e9 rows. */
export function pagination(query) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 20));
  return { limit, offset: (page - 1) * limit, page };
}
