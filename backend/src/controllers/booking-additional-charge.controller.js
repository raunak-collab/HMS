
import * as charges from "../services/booking-additional-charge.service.js";
import { idParam } from "../validators/common.js";
import {
  validateCreateAdditionalCharge,
  validateUpdateAdditionalCharge,
  validateVoidAdditionalCharge,
} from "../validators/booking-additional-charge.validator.js";

export async function list(req, res) {
  const result = await charges.listAdditionalCharges(
    idParam(req.params.id, "booking id"),
    req.user.hotel_id
  );

  res.json(result);
}

export async function create(req, res) {
  const result = await charges.addAdditionalCharge(
    idParam(req.params.id, "booking id"),
    validateCreateAdditionalCharge(req.body),
    req.user.hotel_id,
    req.user.user_id
  );

  res.status(201).json(result);
}

export async function update(req, res) {
  const result = await charges.updateAdditionalCharge(
    idParam(req.params.id, "booking id"),
    idParam(req.params.chargeId, "charge id"),
    validateUpdateAdditionalCharge(req.body),
    req.user.hotel_id,
    req.user.user_id
  );

  res.json(result);
}

export async function voidCharge(req, res) {
  const { reason } = validateVoidAdditionalCharge(req.body);

  const result = await charges.voidAdditionalCharge(
    idParam(req.params.id, "booking id"),
    idParam(req.params.chargeId, "charge id"),
    reason,
    req.user.hotel_id,
    req.user.user_id
  );

  res.json(result);
}
