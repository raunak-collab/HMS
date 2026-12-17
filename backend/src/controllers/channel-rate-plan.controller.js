import * as mappings from "../services/channel-rate-plan.service.js";
import { validateProvider } from "../validators/channel.validator.js";

import {
  validateRatePlanMappingId,
  validateCreateRatePlanMapping,
  validateUpdateRatePlanMapping,
} from "../validators/channel-rate-plan.validator.js";

export async function list(req, res) {
  const provider = validateProvider(req.params.provider);

  res.json(
    await mappings.listRatePlanMappings(
      provider,
      req.user.hotel_id
    )
  );
}

export async function create(req, res) {
  const provider = validateProvider(req.params.provider);
  const data = validateCreateRatePlanMapping(req.body);

  res.status(201).json(
    await mappings.createRatePlanMapping(
      provider,
      req.user.hotel_id,
      data
    )
  );
}

export async function update(req, res) {
  const provider = validateProvider(req.params.provider);
  const mappingId = validateRatePlanMappingId(
    req.params.mappingId
  );
  const data = validateUpdateRatePlanMapping(req.body);

  res.json(
    await mappings.updateRatePlanMapping(
      provider,
      req.user.hotel_id,
      mappingId,
      data
    )
  );
}

export async function remove(req, res) {
  const provider = validateProvider(req.params.provider);
  const mappingId = validateRatePlanMappingId(
    req.params.mappingId
  );

  res.json(
    await mappings.deleteRatePlanMapping(
      provider,
      req.user.hotel_id,
      mappingId
    )
  );
}