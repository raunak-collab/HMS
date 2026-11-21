
/**
 * Controllers are thin on purpose: read the request, call the service, send
 * the response. No SQL, no business rules. If a controller starts growing a
 * brain, the logic belongs in the service.
 *
 * Nothing here catches errors. Express 5 forwards a rejected promise to the
 * error middleware automatically, so a thrown AppError becomes its JSON there.
 */
import * as guests from "../services/guest.service.js";
import { idParam } from "../validators/common.js";
import {
  validateCreateGuest, validateUpdateGuest, validateDuplicateSearch,
} from "../validators/guest.validator.js";

export async function list(req, res) {
  res.json(await guests.listGuests(req.query, req.user.hotel_id));
}

export async function getOne(req, res) {
  res.json(await guests.getGuest(
    idParam(req.params.id, "guest id"),
    req.user.hotel_id
  ));
}

export async function create(req, res) {
  const guest = await guests.createGuest(
    validateCreateGuest(req.body),
    req.user.hotel_id
  );

  // 201 Created, and Location tells the client where the new thing lives.
  res.status(201).location(`/api/guests/${guest.guest_id}`).json(guest);
}

export async function update(req, res) {
  const id = idParam(req.params.id, "guest id");

  res.json(await guests.updateGuest(
    id,
    validateUpdateGuest(req.body),
    req.user.hotel_id
  ));
}

export async function remove(req, res) {
  await guests.deleteGuest(
    idParam(req.params.id, "guest id"),
    req.user.hotel_id
  );

  res.status(204).end(); // 204 No Content: it worked, there is nothing to say
}

/**
 * "Is this person already on file?" - called by the booking form while the
 * receptionist types, so the existing record is found before a second one is
 * created.
 */
export async function duplicates(req, res) {
  res.json(await guests.searchDuplicates(
    validateDuplicateSearch(req.query),
    req.user.hotel_id
  ));
}

export async function history(req, res) {
  res.json(await guests.guestHistory(
    idParam(req.params.id, "guest id"),
    req.user.hotel_id
  ));
}

/**
 * Guest 360 - the whole profile (details, current stay, bookings, payments,
 * invoices, food orders) in one read-only response.
 */
export async function overview(req, res) {
  res.json(await guests.guestOverview(
    idParam(req.params.id, "guest id"),
    req.user.hotel_id
  ));
}
