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

  const phone = str(guest.phone, "phone", {
    max: 25,
  });

  const email = optionalText(guest.email, "email", 180);
  const address = optionalText(guest.address, "address", 500);

  if (!/^\+?[0-9\s().-]{7,25}$/.test(phone)) {
    throw badRequest("Enter a valid phone number.");
  }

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
