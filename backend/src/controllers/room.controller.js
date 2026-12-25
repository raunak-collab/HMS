import * as rooms from "../services/room.service.js";
import { idParam, dateOnly, requireFields } from "../validators/common.js";
import {
  validateCreateRoom,
  validateUpdateRoom,
  validateStatus,
} from "../validators/room.validator.js";

// List rooms belonging to the authenticated hotel.
export async function list(req, res) {
  res.json(await rooms.listRooms(req.query, req.user.hotel_id));
}

// Get room statistics for the authenticated hotel.
export async function stats(req, res) {
  res.json(await rooms.roomStats(req.user.hotel_id));
}

// Find available rooms for the requested date range.
export async function available(req, res) {
  requireFields(req.query, ["check_in", "check_out"]);

  res.json(
    await rooms.availableRooms(
      {
        check_in: dateOnly(req.query.check_in, "check_in"),
        check_out: dateOnly(req.query.check_out, "check_out"),
        capacity: req.query.capacity,
        room_type: req.query.room_type,
        search: req.query.search,
        page: req.query.page,
        limit: req.query.limit,
      },
      req.user.hotel_id
    )
  );
}
// room-type-wise availability summary, jisse Front Desk ko pata chalega ki kis room type mein kitne rooms available hain.
export async function availabilitySummary(req, res) {
  requireFields(req.query, ["check_in", "check_out"]);

  res.json(
    await rooms.roomTypeAvailability(
      {
        check_in: dateOnly(req.query.check_in, "check_in"),
        check_out: dateOnly(req.query.check_out, "check_out"),
        capacity: req.query.capacity,
      },
      req.user.hotel_id
    )
  );
}

// Get a single room belonging to the authenticated hotel.
export async function getOne(req, res) {
  res.json(
    await rooms.getRoom(
      idParam(req.params.id, "room id"),
      req.user.hotel_id
    )
  );
}

// Create a room for the authenticated hotel.
export async function create(req, res) {
  const room = await rooms.createRoom(
    validateCreateRoom(req.body),
    req.user.hotel_id
  );

  res.status(201).location(`/api/rooms/${room.room_id}`).json(room);
}

// Update a room belonging to the authenticated hotel.
export async function update(req, res) {
  res.json(
    await rooms.updateRoom(
      idParam(req.params.id, "room id"),
      validateUpdateRoom(req.body),
      req.user.hotel_id
    )
  );
}

// Change the status of a room belonging to the authenticated hotel.
export async function changeStatus(req, res) {
  res.json(
    await rooms.setStatus(
      idParam(req.params.id, "room id"),
      validateStatus(req.body),
      req.user.hotel_id
    )
  );
}

// Delete a room belonging to the authenticated hotel.
export async function remove(req, res) {
  await rooms.deleteRoom(
    idParam(req.params.id, "room id"),
    req.user.hotel_id
  );

  res.status(204).end();
}
