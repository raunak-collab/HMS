
import { requireFields, str, int, decimal, oneOf } from "./common.js";
import { badRequest } from "../middleware/error.js";

/** Must match the CHECK constraint on rooms.status exactly. */
export const ROOM_STATUSES = [
  "Available",
  "Reserved",
  "Occupied",
  "Cleaning",
  "Maintenance",
];

export const ROOM_TYPES = ["Standard", "Deluxe", "Suite"];

export function validateCreateRoom(body = {}) {
  requireFields(body, [
    "room_number",
    "floor",
    "room_type",
    "price_per_night",
    "capacity",
  ]);

  const clean = {
    room_number: str(body.room_number, "room_number", { max: 10 }),
    floor: int(body.floor, "floor", { min: 0, max: 200 }),

    // Only supported room types are accepted.
    room_type: oneOf(body.room_type, "room_type", ROOM_TYPES),

    price_per_night: decimal(body.price_per_night, "price_per_night", {
      min: 0,
    }),
    capacity: int(body.capacity, "capacity", { min: 1, max: 20 }),
  };

  if (body.status !== undefined) {
    oneOf(body.status, "status", ROOM_STATUSES);
  }

  clean.status = "Available";
  return clean;
}

export function validateUpdateRoom(body = {}) {
  const clean = {};

  if (body.room_number !== undefined) {
    clean.room_number = str(body.room_number, "room_number", { max: 10 });
  }

  if (body.floor !== undefined) {
    clean.floor = int(body.floor, "floor", { min: 0, max: 200 });
  }

  if (body.room_type !== undefined) {
    clean.room_type = oneOf(body.room_type, "room_type", ROOM_TYPES);
  }

  if (body.price_per_night !== undefined) {
    clean.price_per_night = decimal(body.price_per_night, "price_per_night", {
      min: 0,
    });
  }

  if (body.capacity !== undefined) {
    clean.capacity = int(body.capacity, "capacity", { min: 1, max: 20 });
  }

  // if (body.status !== undefined) {
  //   clean.status = oneOf(body.status, "status", ROOM_STATUSES);
  // }

  if (Object.keys(clean).length === 0) {
    throw badRequest("At least one field is required to update the room.");
  }

  return clean;
}

export function validateStatus(body = {}) {
  requireFields(body, ["status"]);
  return oneOf(body.status, "status", ROOM_STATUSES);
}
