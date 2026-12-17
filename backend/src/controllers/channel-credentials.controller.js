import * as credentialsService from "../services/channel-credentials.service.js";

import { validateProvider } from "../validators/channel.validator.js";

import {
  validateChannelCredentials,
} from "../validators/channel-credentials.validator.js";

export async function save(req, res) {
  const provider = validateProvider(req.params.provider);

  const credentials = validateChannelCredentials(req.body);

  const result = await credentialsService.saveChannelCredentials(
    provider,
    req.user.hotel_id,
    credentials
  );

  res.status(200).json(result);
}

export async function status(req, res) {
  const provider = validateProvider(req.params.provider);

  const result = await credentialsService.getChannelCredentialsStatus(
    provider,
    req.user.hotel_id
  );

  res.json(result);
}

export async function remove(req, res) {
  const provider = validateProvider(req.params.provider);

  const result = await credentialsService.deleteChannelCredentials(
    provider,
    req.user.hotel_id
  );

  res.json(result);
}