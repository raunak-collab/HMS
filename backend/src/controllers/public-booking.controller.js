import * as publicBooking from "../services/public-booking.service.js";
import {
  dateOnly,
  int,
  str,
} from "../validators/common.js";
import { validatePublicReservation, validatePublicReservationLookup } from "../validators/public-booking.validator.js";

export async function hotel(req, res) {
  const slug = str(req.params.slug, "slug", { max: 180 });

  res.json(await publicBooking.getPublicHotel(slug));
}

export async function availability(req, res) {
  const slug = str(req.params.slug, "slug", { max: 180 });

  const filters = {
    check_in: dateOnly(req.query.check_in, "check_in"),
    check_out: dateOnly(req.query.check_out, "check_out"),
    adults: int(req.query.adults ?? "1", "adults", {
      min: 1,
      max: 100,
    }),
    children: int(req.query.children ?? "0", "children", {
      min: 0,
      max: 100,
    }),
    rooms: int(req.query.rooms ?? "1", "rooms", {
      min: 1,
      max: 20,
    }),
  };

  res.json(
    await publicBooking.getPublicAvailability(slug, filters)
  );
}

export async function createReservation(req, res) {
  const slug = str(req.params.slug, "slug", { max: 180 });

  const payload = validatePublicReservation(req.body);

  const result = await publicBooking.createPublicReservation(
    slug,
    payload
  );

  res.status(201).json({
    message: "Reservation confirmed successfully.",
    reservation: result,
  });
}


export async function lookupReservation(req, res) {
  const slug = str(req.params.slug, "slug", { max: 180 });

  const payload = validatePublicReservationLookup(req.body);

  const reservation = await publicBooking.lookupPublicReservation(
    slug,
    payload
  );

  res.json({
    reservation,
  });
}