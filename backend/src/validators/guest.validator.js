
import { requireFields, str, phone, email } from "./common.js";
import { badRequest } from "../middleware/error.js";

const ID_TYPES = ["Aadhaar", "PAN", "Passport", "DrivingLicence", "VoterID"];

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

/**
 * Create guest:
 * Only full_name and phone are mandatory.
 * All other fields are optional.
 */
export function validateCreateGuest(body) {
  requireFields(body, ["full_name", "phone"]);

  const clean = {
    full_name: str(body.full_name, "full_name", { max: 100 }),
    phone: phone(body.phone),
  };

  if (body.email !== undefined && body.email !== null && body.email !== "") {
    clean.email = email(body.email);
  }

  if (body.address !== undefined && body.address !== null && body.address !== "") {
    clean.address = str(body.address, "address", { max: 500 });
  }

  if (
    body.company_name !== undefined &&
    body.company_name !== null &&
    body.company_name !== ""
  ) {
    clean.company_name = str(body.company_name, "company_name", {
      max: 150,
    });
  }

  if (body.gst_no !== undefined && body.gst_no !== null && body.gst_no !== "") {
    const gst = str(body.gst_no, "gst_no", { max: 15 }).toUpperCase();

    // Indian GSTIN format.
    if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gst)) {
      throw badRequest("gst_no must be a valid 15-character GSTIN.");
    }

    clean.gst_no = gst;
  }

  // ID details are optional, but must be supplied together.
  const hasIdType =
    body.id_type !== undefined &&
    body.id_type !== null &&
    body.id_type !== "";

  const hasIdNumber =
    body.id_number !== undefined &&
    body.id_number !== null &&
    body.id_number !== "";

  if (hasIdType !== hasIdNumber) {
    throw badRequest(
      "id_type and id_number must both be provided, or both left empty."
    );
  }

  if (hasIdType && hasIdNumber) {
    Object.assign(clean, validateIdPair(body.id_type, body.id_number));
  }

  /**
   * force: human confirmation after reviewing possible duplicates.
   */
  clean.force = body.force === true || body.force === "true";

  return clean;
}

/** Criteria for duplicate search - every field optional, at least one set. */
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
 * Update is partial.
 * ID type and number must be supplied together if either is changed.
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
    clean.email =
      body.email === null || body.email === ""
        ? null
        : email(body.email);
  }

  if (body.address !== undefined) {
    clean.address =
      body.address === null || body.address === ""
        ? null
        : str(body.address, "address", { max: 500 });
  }

  if (body.company_name !== undefined) {
    clean.company_name =
      body.company_name === null || body.company_name === ""
        ? null
        : str(body.company_name, "company_name", { max: 150 });
  }

  if (body.gst_no !== undefined) {
    if (body.gst_no === null || body.gst_no === "") {
      clean.gst_no = null;
    } else {
      const gst = str(body.gst_no, "gst_no", { max: 15 }).toUpperCase();

      if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gst)) {
        throw badRequest("gst_no must be a valid 15-character GSTIN.");
      }

      clean.gst_no = gst;
    }
  }

  if (body.id_type !== undefined || body.id_number !== undefined) {
    const hasIdType =
      body.id_type !== null && body.id_type !== undefined && body.id_type !== "";

    const hasIdNumber =
      body.id_number !== null &&
      body.id_number !== undefined &&
      body.id_number !== "";

    if (!hasIdType && !hasIdNumber) {
      clean.id_type = null;
      clean.id_number = null;
    } else if (hasIdType && hasIdNumber) {
      Object.assign(clean, validateIdPair(body.id_type, body.id_number));
    } else {
      throw badRequest(
        "id_type and id_number must both be provided, or both cleared."
      );
    }
  }

  if (Object.keys(clean).length === 0) {
    throw badRequest("Send at least one field to update.");
  }

  return clean;
}

export { ID_TYPES, ID_FORMATS };