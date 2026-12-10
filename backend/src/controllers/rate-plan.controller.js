import * as ratePlans from "../services/rate-plan.service.js";

import { idParam, dateOnly } from "../validators/common.js";

import {
  validateCreateRatePlan,
  validateUpdateRatePlan,
  validateRatePlanListQuery,
  validateDailyRateRange,
  validateDailyRates,
} from "../validators/rate-plan.validator.js";

export async function list(req, res) {
  res.json(
    await ratePlans.listRatePlans(
      validateRatePlanListQuery(req.query),
      req.user.hotel_id
    )
  );
}

export async function getOne(req, res) {
  res.json(
    await ratePlans.getRatePlan(
      idParam(req.params.id, "rate plan id"),
      req.user.hotel_id
    )
  );
}

export async function create(req, res) {
  const result = await ratePlans.createRatePlan(
    validateCreateRatePlan(req.body),
    req.user.hotel_id
  );

  res
    .status(201)
    .location(`/api/rate-plans/${result.rate_plan_id}`)
    .json(result);
}

export async function update(req, res) {
  res.json(
    await ratePlans.updateRatePlan(
      idParam(req.params.id, "rate plan id"),
      validateUpdateRatePlan(req.body),
      req.user.hotel_id
    )
  );
}

export async function listDailyRates(req, res) {
  res.json(
    await ratePlans.listDailyRates(
      idParam(req.params.id, "rate plan id"),
      req.user.hotel_id,
      validateDailyRateRange(req.query)
    )
  );
}

export async function saveDailyRates(req, res) {
  res.json(
    await ratePlans.saveDailyRates(
      idParam(req.params.id, "rate plan id"),
      req.user.hotel_id,
      validateDailyRates(req.body)
    )
  );
}


export async function deleteDailyRate(req, res) {
  const result = await ratePlans.deleteDailyRate(
    idParam(req.params.id, "rate plan id"),
    req.user.hotel_id,
    dateOnly(req.params.stayDate, "stay_date")
  );

  res.json(result);
}

