import { requireFields, str, phone, email } from "./common.js";
import { badRequest } from "../middleware/error.js";

const ID_TYPES = ["Aadhaar", "PAN", "Passport", "DrivingLicence", "VoterID"];

/**
 * One regex per supported ID type. These are the well-known official formats,
 * matched after stripping spaces and hyphens.
 *
 * Aadhaar        12 digits
 * PAN            5 letters, 4 digits, 1 letter
 * Passport       1 letter, 7 digits
 * DrivingLicence 2 letters followed by 13 digits
 * VoterID (EPIC) 3 letters, 7 digits
 */
const ID_FORMATS = {
  Aadhaar: /^\d{12}$/,
  PAN: /^[A-Z]{5}[0-9]{4}[A-Z]$/,
  Passport: /^[A-Z][0-9]{7}$/,
  DrivingLicence: /^[A-Z]{2}[0-9]{13}$/,
  VoterID: /^[A-Z]{3}[0-9]{7}$/,
};

const ID_EXAMPLES = {
  Aadhaar: "12 digits, e.g. 123456789012",
  PAN: "e.g. ABCDE1234F",
  Passport: "1 letter + 7 digits, e.g. A1234567",
  DrivingLicence: "2 letters + 13 digits, e.g. MH1220110012345",
  VoterID: "3 letters + 7 digits, e.g. ABC1234567",
};

/** Strip spaces/hyphens, uppercase - the same normalisation for every type. */
function normaliseIdNumber(value) {
  if (typeof value !== "string" || !value.trim()) {
    throw badRequest("id_number is required.");
  }

  return value.trim().toUpperCase().replace(/[\s-]/g, "");
}

function validateIdPair(id_type, id_number) {
  const type = str(id_type, "id_type", { max: 30 });

  if (!ID_TYPES.includes(type)) {
    throw badRequest(`id_type must be one of: ${ID_TYPES.join(", ")}`);
  }

  const cleanNumber = normaliseIdNumber(id_number);
  const pattern = ID_FORMATS[type];

  if (!pattern.test(cleanNumber)) {
    throw badRequest(
      `id_number does not look like a valid ${type} (${ID_EXAMPLES[type]}).`
    );
  }

  return { id_type: type, id_number: cleanNumber };
}

export function validateCreateGuest(body) {
  // ID type + ID number are mandatory (address stays optional).
  requireFields(body, ["full_name", "phone", "id_type", "id_number"]);

  const clean = {
    full_name: str(body.full_name, "full_name", { max: 100 }),
    phone: phone(body.phone),
  };

  if (body.email !== undefined && body.email !== null) {
    clean.email = email(body.email);
  }

  if (body.address !== undefined && body.address !== null) {
    clean.address = str(body.address, "address", { max: 500 });
  }

  Object.assign(clean, validateIdPair(body.id_type, body.id_number));

  /**
   * force: "yes, I have seen the possible duplicates and this really is a
   * different person". Only a human at the desk can make that call.
   */
  clean.force = body.force === true || body.force === "true";

  return clean;
}

/** Criteria for the duplicate search - every field optional, at least one set. */
export function validateDuplicateSearch(query) {
  const clean = {};

  if (query.full_name !== undefined && query.full_name !== "") {
    clean.full_name = str(query.full_name, "full_name", { max: 100 });
  }

  if (query.phone !== undefined && query.phone !== "") {
    clean.phone = str(query.phone, "phone", { max: 20 });
  }

  if (query.email !== undefined && query.email !== "") {
    clean.email = email(query.email);
  }

  if (query.id_number !== undefined && query.id_number !== "") {
    clean.id_number = normaliseIdNumber(query.id_number);
  }

  if (Object.keys(clean).length === 0) {
    throw badRequest("Give at least one of: full_name, phone, email, id_number.");
  }

  return clean;
}

/**
 * Update is partial: validate only what was sent. id_type and id_number are
 * still required TOGETHER if either one is being changed.
 */
export function validateUpdateGuest(body) {
  const clean = {};

  if (body.full_name !== undefined) {
    clean.full_name = str(body.full_name, "full_name", { max: 100 });
  }

  if (body.phone !== undefined) {
    clean.phone = phone(body.phone);
  }

  if (body.email !== undefined) {
    clean.email = body.email === null ? null : email(body.email);
  }

  if (body.address !== undefined) {
    clean.address =
      body.address === null ? null : str(body.address, "address", { max: 500 });
  }

  if (body.id_type !== undefined || body.id_number !== undefined) {
    if (
      body.id_type === undefined ||
      body.id_number === undefined ||
      body.id_type === null ||
      body.id_number === null
    ) {
      throw badRequest(
        "id_type and id_number must both be present - a guest record cannot have one without the other."
      );
    }

    Object.assign(clean, validateIdPair(body.id_type, body.id_number));
  }

  if (Object.keys(clean).length === 0) {
    throw badRequest("Send at least one field to update.");
  }

  return clean;
}

export { ID_TYPES, ID_FORMATS };