import { badRequest } from "../middleware/error.js";

const MAX_CREDENTIAL_FIELDS = 20;
const MAX_FIELD_LENGTH = 4096;
const MAX_TOTAL_LENGTH = 16384;

export function validateChannelCredentials(body = {}) {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.getPrototypeOf(body) !== Object.prototype
  ) {
    throw badRequest("Credentials must be a plain object.");
  }

  const entries = Object.entries(body);

  if (
    entries.length === 0 ||
    entries.length > MAX_CREDENTIAL_FIELDS
  ) {
    throw badRequest(
      `Credentials must contain 1 to ${MAX_CREDENTIAL_FIELDS} fields.`
    );
  }

  const credentials = {};
  let totalLength = 0;

  for (const [key, value] of entries) {
    if (
      !/^[a-zA-Z][a-zA-Z0-9_]{0,49}$/.test(key) ||
      ["constructor", "prototype", "__proto__"].includes(key)
    ) {
      throw badRequest(`Invalid credential field: ${key}.`);
    }

    if (
      typeof value !== "string" ||
      value.trim().length === 0 ||
      value.length > MAX_FIELD_LENGTH
    ) {
      throw badRequest(
        `Credential field '${key}' must be non-empty text up to ${MAX_FIELD_LENGTH} characters.`
      );
    }

    totalLength += Buffer.byteLength(key, "utf8");
    totalLength += Buffer.byteLength(value, "utf8");

    credentials[key] = value;
  }

  if (totalLength > MAX_TOTAL_LENGTH) {
    throw badRequest("Credential payload is too large.");
  }

  return credentials;
}