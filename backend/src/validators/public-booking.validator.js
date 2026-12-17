import { badRequest } from "../middleware/error.js";
import { dateOnly, int, str } from "./common.js";

const ROOM_TYPES = ["Standard", "Deluxe", "Suite"];

function optionalText(value, field, max) {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  if (typeof value !== "string") {
    throw badRequest(`${field} must be text.`);
  }

  const result = value.trim();

  if (result.length > max) {
    throw badRequest(`${field} cannot exceed ${max} characters.`);
  }

  return result || null;
}


function normalizePhone(raw) {
  const cleaned = String(raw).trim();

  // Allow digits, spaces, brackets, dots, hyphens
  // and an optional leading plus only.
  if (!/^\+?[0-9\s().-]+$/.test(cleaned)) {
    throw badRequest("Enter a valid phone number.");
  }

  const hasPlus = cleaned.startsWith("+");
  const digits = cleaned.replace(/\D/g, "");

  if (digits.length < 7 || digits.length > 15) {
    throw badRequest("Enter a valid phone number.");
  }

  // International format
  if (hasPlus) {
    if (digits.startsWith("0")) {
      throw badRequest("Enter a valid phone number.");
    }

    return `+${digits}`;
  }

  // Indian local format: exactly 10 digits
  if (digits.length === 10) {
    if (!/^[6-9]\d{9}$/.test(digits)) {
      throw badRequest("Enter a valid phone number.");
    }

    return `+91${digits}`;
  }

  // Indian format with leading 0: 11 digits
  if (digits.length === 11 && digits.startsWith("0")) {
    const local = digits.slice(1);

    if (!/^[6-9]\d{9}$/.test(local)) {
      throw badRequest("Enter a valid phone number.");
    }

    return `+91${local}`;
  }

  // Indian format with country code 91: 12 digits
  if (digits.length === 12 && digits.startsWith("91")) {
    const local = digits.slice(2);

    if (!/^[6-9]\d{9}$/.test(local)) {
      throw badRequest("Enter a valid phone number.");
    }

    return `+91${local}`;
  }

  throw badRequest("Enter a valid phone number.");
}

export function validatePublicReservation(body = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw badRequest("Invalid reservation request.");
  }

  const guest = body.guest;

  if (!guest || typeof guest !== "object" || Array.isArray(guest)) {
    throw badRequest("Guest details are required.");
  }

  const full_name = str(guest.full_name, "full_name", {
    max: 120,
  });

  const phone = normalizePhone(str(guest.phone, "phone", { max: 25 }));

  const email = optionalText(guest.email, "email", 180);
  const address = optionalText(guest.address, "address", 500);

  if (
    email &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    throw badRequest("Enter a valid email address.");
  }

  const check_in = dateOnly(body.check_in, "check_in");
  const check_out = dateOnly(body.check_out, "check_out");

  if (!Array.isArray(body.rooms) || body.rooms.length < 1) {
    throw badRequest("At least one room is required.");
  }

  if (body.rooms.length > 20) {
    throw badRequest("Maximum 20 rooms are allowed.");
  }

  const rooms = body.rooms.map((room, index) => {
    const prefix = `rooms[${index}]`;

    if (!room || typeof room !== "object" || Array.isArray(room)) {
      throw badRequest(`Invalid ${prefix}.`);
    }

    if (!ROOM_TYPES.includes(room.room_type)) {
      throw badRequest(`${prefix}.room_type is invalid.`);
    }

    const rate_plan_id = int(
      room.rate_plan_id,
      `${prefix}.rate_plan_id`,
      { min: 1, max: 2147483647 }
    );

    const adults = int(room.adults, `${prefix}.adults`, {
      min: 1,
      max: 100,
    });

    const children = int(
      room.children ?? "0",
      `${prefix}.children`,
      { min: 0, max: 100 }
    );

    return {
      room_type: room.room_type,
      rate_plan_id,
      adults,
      children,
      special_request: optionalText(
        room.special_request,
        `${prefix}.special_request`,
        1000
      ),
    };
  });

  return {
    guest: {
      full_name,
      phone,
      email,
      address,
    },
    check_in,
    check_out,
    rooms,
  };
}

export function validatePublicReservationLookup(body = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw badRequest("Invalid lookup request.");
  }

  const reservation_reference = str(
    body.reservation_reference,
    "reservation_reference",
    { max: 40 }
  ).toUpperCase();

  const phone = normalizePhone(str(body.phone, "phone", { max: 25 }));

  if (!/^RG-[A-F0-9]{8,32}$/i.test(reservation_reference)) {
    throw badRequest("Invalid reservation reference.");
  }
  
  return {
    reservation_reference,
    phone,
  };
}


/** Validate a public cancellation request. */
export function validatePublicReservationCancellation(body = {}) {
  const lookup = validatePublicReservationLookup(body);
  const reason = optionalText(body.reason, "reason", 500);

  return {
    ...lookup,
    reason,
  };
}
