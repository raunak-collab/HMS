
import * as mappings from "../services/channel-mapping.service.js";
import { validateProvider } from "../validators/channel.validator.js";
import {
  validateMappingId,
  validateCreateRoomMapping,
  validateUpdateRoomMapping,
} from "../validators/channel-mapping.validator.js";

export async function listRoomMappings(req, res) {
  const provider = validateProvider(req.params.provider);

  res.json(
    await mappings.listRoomMappings(provider, req.user.hotel_id)
  );
}

export async function createRoomMapping(req, res) {
  const provider = validateProvider(req.params.provider);
  const data = validateCreateRoomMapping(req.body);

  res.status(201).json(
    await mappings.createRoomMapping(
      provider,
      req.user.hotel_id,
      data
    )
  );
}

export async function updateRoomMapping(req, res) {
  const provider = validateProvider(req.params.provider);
  const mappingId = validateMappingId(req.params.mappingId);
  const data = validateUpdateRoomMapping(req.body);

  res.json(
    await mappings.updateRoomMapping(
      provider,
      req.user.hotel_id,
      mappingId,
      data
    )
  );
}

export async function deleteRoomMapping(req, res) {
  const provider = validateProvider(req.params.provider);
  const mappingId = validateMappingId(req.params.mappingId);

  res.json(
    await mappings.deleteRoomMapping(
      provider,
      req.user.hotel_id,
      mappingId
    )
  );
}