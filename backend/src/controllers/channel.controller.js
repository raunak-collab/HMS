import * as channels from "../services/channel.service.js";

import {
  validateProvider,
  validateChannelSettings,
} from "../validators/channel.validator.js";

export async function list(req, res) {
  res.json(
    await channels.listChannels(
      req.user.hotel_id
    )
  );
}

export async function readiness(req, res) {
  const provider = validateProvider(
    req.params.provider
  );

  res.json(
    await channels.getChannelReadiness(
      provider,
      req.user.hotel_id
    )
  );
}

export async function updateSettings(req, res) {
  const provider = validateProvider(
    req.params.provider
  );

  const data = validateChannelSettings(req.body);

  const result = await channels.updateChannelSettings(
    provider,
    req.user.hotel_id,
    data
  );

  res.json(result);
}
