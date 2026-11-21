import * as payments from "../services/payment.service.js";
import { idParam } from "../validators/common.js";
import {
  validateCreatePayment,
  validatePaymentStatus,
} from "../validators/payment.validator.js";

/**
 * req.user is passed through to the service as the ACTOR.
 *
 * That is what turns "this payment was refunded" into "Priya refunded this
 * payment at 14:02 because the guest was double-charged". requireAuth has
 * already put it there; the service records it.
 *
 * The hotel_id is also taken from req.user, never from client input.
 */
export async function list(req, res) {
  res.json(
    await payments.listPayments(req.query, req.user.hotel_id)
  );
}

export async function getOne(req, res) {
  res.json(
    await payments.getPayment(
      idParam(req.params.id, "payment id"),
      req.user.hotel_id
    )
  );
}

export async function create(req, res) {
  const p = await payments.createPayment(
    validateCreatePayment(req.body),
    req.user,
    req.user.hotel_id
  );

  res
    .status(201)
    .location(`/api/payments/${p.payment_id}`)
    .json(p);
}

export async function setStatus(req, res) {
  res.json(
    await payments.setPaymentStatus(
      idParam(req.params.id, "payment id"),
      validatePaymentStatus(req.body),
      req.user,
      req.user.hotel_id
    )
  );
}

export async function balance(req, res) {
  res.json(
    await payments.bookingBalance(
      idParam(req.params.bookingId, "booking id"),
      req.user.hotel_id
    )
  );
}