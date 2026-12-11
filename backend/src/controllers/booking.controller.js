import * as bookings from "../services/booking.service.js";
import { idParam, dateOnly } from "../validators/common.js";
import {
  validateCreateBooking,
  validateCreateReservationGroup,
  validateUpdateBooking,
  validateBookingListQuery,
  validateOccupancyQuery,
} from "../validators/booking.validator.js";
import { badRequest } from "../middleware/error.js";

export async function list(req, res) {
  res.json(
    await bookings.listBookings(
      validateBookingListQuery(req.query),
      req.user.hotel_id,
      req.query // page / limit - clamped by pagination()
    )
  );
}

/**
 * All reservations behind one Room Matrix cell: a night, and a room category.
 * The matrix's "booked" number is a count of these.
 */
export async function occupancy(req, res) {
  res.json(
    await bookings.occupancyForDate(
      validateOccupancyQuery(req.query),
      req.user.hotel_id
    )
  );
}

/**
 * The reservation calendar's data feed. `from` and `to` are required and must
 * be real dates; everything else (ordering, overlap, the 92-day cap, dropping
 * cancelled) lives in the service.
 */
export async function calendar(req, res) {
  if (!req.query.from || !req.query.to) {
    throw badRequest("Both `from` and `to` dates are required.");
  }

  const from = dateOnly(req.query.from, "from");
  const to = dateOnly(req.query.to, "to");

  res.json(
    await bookings.calendarBookings(
      { from, to },
      req.user.hotel_id
    )
  );
}

export async function today(req, res) {
  res.json(
    await bookings.todayMovements(req.user.hotel_id)
  );
}

export async function getOne(req, res) {
  res.json(
    await bookings.getBooking(
      idParam(req.params.id, "booking id"),
      req.user.hotel_id
    )
  );
}


export async function create(req, res) {
  const booking = await bookings.createBooking(
    validateCreateBooking(req.body),
    req.user.hotel_id,
    req.user.user_id
  );

  res.status(201).json(booking);
}

export async function createGroup(req, res) {
  const reservationGroup = await bookings.createReservationGroup(
    validateCreateReservationGroup(req.body),
    req.user.hotel_id,
    req.user.user_id
  );

  res.status(201).json(reservationGroup);
}

export async function update(req, res) {
  const booking = await bookings.updateBooking(
    idParam(req.params.id, "booking id"),
    validateUpdateBooking(req.body),
    req.user.hotel_id,
    req.user.user_id
  );

  res.json(booking);
}


export async function checkIn(req, res) {
  res.json(
    await bookings.checkIn(
      idParam(req.params.id, "booking id"),
      req.user.hotel_id
    )
  );
}

export async function checkOut(req, res) {
  res.json(
    await bookings.checkOut(
      idParam(req.params.id, "booking id"),
      req.user.hotel_id
    )
  );
}


export async function autoCheckOut(req, res) {
  res.json(
    await bookings.autoCheckOut(req.user.hotel_id)
  );
}


export async function cancel(req, res) {
  res.json(
    await bookings.cancelBooking(
      idParam(req.params.id, "booking id"),
      req.user.hotel_id
    )
  );
}
