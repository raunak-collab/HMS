import {
  createProviderRegistry,
} from "./provider-registry.js";

import {
  createChannelAuthenticationService,
} from "../services/channel-authentication.service.js";

// No mock adapters are registered in production runtime.
const providerAdapters = [];

export const providerRegistry =
  createProviderRegistry(providerAdapters);

export const channelAuthenticationService =
  createChannelAuthenticationService({
    registry: providerRegistry,
  });