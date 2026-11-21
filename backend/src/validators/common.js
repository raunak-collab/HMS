/**
 * Hand-written validation helpers.
 *
 * Validation runs BEFORE the database, for two reasons:
 *  1. A clear message ("phone is required") beats a SQLSTATE 23502.
 *  2. Some rules the database cannot express - "phone looks like a phone".
 *
 * The database keeps its constraints anyway. Two layers is correct: the
 * validator is for humans, the constraint is the thing that is actually true.
 */
import { badRequest } from "../middleware/error.js";

export function requireFields(body, fields) {
  const missing = fields.filter(
    (f) =>
      body[f] === undefined ||
      body[f] === null ||
      body[f] === ""
  );

  if (missing.length) {
    throw badRequest(`Missing required field(s): ${missing.join(", ")}`);
  }
}

export function str(value, field, { max = 255, min = 1 } = {}) {
  if (typeof value !== "string") {
    throw badRequest(`${field} must be text.`);
  }

  const trimmed = value.trim();

  if (trimmed.length < min) {
    throw badRequest(`${field} cannot be empty.`);
  }

  if (trimmed.length > max) {
    throw badRequest(`${field} must be ${max} characters or fewer.`);
  }

  return trimmed;
}

export function int(value, field, { min = null, max = null } = {}) {
  if (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "")
  ) {
    throw badRequest(`${field} must be a whole number.`);
  }

  const n = Number(value);

  if (!Number.isSafeInteger(n)) {
    throw badRequest(`${field} must be a whole number.`);
  }

  if (min !== null && n < min) {
    throw badRequest(`${field} must be at least ${min}.`);
  }

  if (max !== null && n > max) {
    throw badRequest(`${field} must be at most ${max}.`);
  }

  return n;
}

/**
 * Money and quantities. Returned as a STRING, deliberately.
 *
 * price_per_night is DECIMAL(10,2). JavaScript numbers are floats and cannot
 * hold exact decimals - 0.1 + 0.2 is 0.30000000000000004. Passing the string
 * straight to Postgres lets Postgres do exact decimal arithmetic instead.
 */
export function decimal(value, field, { min = null } = {}) {
  if (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "")
  ) {
    throw badRequest(`${field} must be a number.`);
  }

  const text = String(value).trim();

  if (!/^-?\d+(\.\d+)?$/.test(text)) {
    throw badRequest(`${field} must be a number.`);
  }

  if (min !== null && Number(text) < min) {
    throw badRequest(`${field} must be at least ${min}.`);
  }

  return text;
}

export function oneOf(value, field, allowed) {
  if (!allowed.includes(value)) {
    throw badRequest(`${field} must be one of: ${allowed.join(", ")}`);
  }

  return value;
}

/** Deliberately loose - real phone numbers vary far more than people expect. */
export function phone(value, field = "phone") {
  if (typeof value !== "string") {
    throw badRequest(`${field} must be 7-15 digits.`);
  }

  const text = value.trim();
  const digits = text.replace(/\D/g, "");

  if (!/^\+?[\d\s-]+$/.test(text) || digits.length < 7 || digits.length > 15) {
    throw badRequest(`${field} must be 7-15 digits.`);
  }

  return text;
}

export function email(value, field = "email") {
  if (typeof value !== "string") {
    throw badRequest(`${field} must be a valid email address.`);
  }

  const text = value.trim();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) {
    throw badRequest(`${field} must be a valid email address.`);
  }

  return text;
}

/** YYYY-MM-DD. Rejects 2026-02-30, which a regex alone would let through. */
export function dateOnly(value, field) {
  if (typeof value !== "string") {
    throw badRequest(`${field} must be a date in YYYY-MM-DD format.`);
  }

  const text = value.trim();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    throw badRequest(`${field} must be a date in YYYY-MM-DD format.`);
  }

  const parsed = new Date(`${text}T00:00:00Z`);

  if (
    Number.isNaN(parsed.getTime()) ||
    !parsed.toISOString().startsWith(text)
  ) {
    throw badRequest(`${field} is not a real date.`);
  }

  return text;
}

/** An :id from the URL. Every table here uses SERIAL, so ids are positive ints. */
export function idParam(value, field = "id") {
  const n = int(value, field, { min: 1 });

  return n;
}