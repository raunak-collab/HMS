
import { requireFields, str, int, oneOf, email as emailField } from "./common.js";
import { badRequest } from "../middleware/error.js";
import { ROLES } from "../config/auth.js";

/**
 * Password rules. Length does far more work than symbol requirements - an
 * eight-character password with a "!" in it is weaker than a plain twelve
 * letter one, and forcing symbols mostly produces Password1!
 */
function password(value, field = "password") {
  if (typeof value !== "string") throw badRequest(`${field} must be text.`);
  if (value.length < 8) throw badRequest(`${field} must be at least 8 characters.`);
  if (Buffer.byteLength(value, "utf8") > 72) {
    // bcrypt silently truncates at 72 BYTES. Rejecting rather than truncating
    // avoids the trap where two different long passwords both work.
    throw badRequest(`${field} must be 72 characters or fewer.`);
  }
  return value;
}

/**
 * Public hotel registration.
 *
 * A new hotel owner creates the hotel and its first Admin account together.
 * The public request must never choose its own role, employee_id, or hotel_id.
 * Those values are assigned by the backend service.
 */
export function validateHotelRegister(body) {
  requireFields(body, ["hotel_name", "full_name", "email", "password"]);

  return {
    hotel_name: str(body.hotel_name, "hotel_name", { max: 150 }),
    full_name: str(body.full_name, "full_name", { max: 100 }),
    email: emailField(body.email).toLowerCase(),
    password: password(body.password),
  };
}

/**
 * Staff registration inside an existing hotel.
 *
 * This route is protected. The service checks that the authenticated actor
 * belongs to the hotel and has permission to create staff accounts.
 */
export function validateRegister(body) {
  requireFields(body, ["full_name", "email", "password"]);

  return {
    full_name: str(body.full_name, "full_name", { max: 100 }),
    email: emailField(body.email).toLowerCase(),
    password: password(body.password),
    role: body.role ? oneOf(body.role, "role", ROLES) : "Receptionist",
    employee_id: body.employee_id ? int(body.employee_id, "employee_id", { min: 1 }) : null,
  };
}

export function validateLogin(body) {
  requireFields(body, ["email", "password"]);

  return {
    email: emailField(body.email).toLowerCase(),
    password: String(body.password),
  };
}

export function validateChangePassword(body) {
  requireFields(body, ["current_password", "new_password"]);
  const next = password(body.new_password, "new_password");
  if (body.current_password === next) {
    throw badRequest("The new password must be different from the current one.");
  }
  return { current_password: String(body.current_password), new_password: next };
}

export function validateUpdateUser(body) {
  const clean = {};
  if (body.full_name !== undefined) clean.full_name = str(body.full_name, "full_name", { max: 100 });
  if (body.role !== undefined) clean.role = oneOf(body.role, "role", ROLES);
  if (body.status !== undefined) clean.status = oneOf(body.status, "status", ["Active", "Disabled"]);
  if (body.employee_id !== undefined) {
    clean.employee_id = body.employee_id === null ? null : int(body.employee_id, "employee_id", { min: 1 });
  }
  return clean;
}
