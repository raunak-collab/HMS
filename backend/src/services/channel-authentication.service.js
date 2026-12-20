import {
  getDecryptedChannelCredentials,
} from "./channel-credentials.service.js";

import {
  validateAuthenticationResult,
} from "../channel-providers/provider-adapter.js";

export function createChannelAuthenticationService({
  registry,
  credentialLoader = getDecryptedChannelCredentials,
}) {
  if (!registry || typeof registry.get !== "function") {
    throw new Error("A valid provider registry is required.");
  }

  if (typeof credentialLoader !== "function") {
    throw new Error("A valid credential loader is required.");
  }

  return Object.freeze({
    async authenticate(provider, hotelId) {
      if (!hotelId) {
        throw new Error("Hotel ID is required.");
      }

      const adapter = registry.get(provider);

      const credentials = await credentialLoader(
        provider,
        hotelId
      );

      const result = await adapter.authenticate(credentials);

      const normalized = validateAuthenticationResult(result);

      return {
        provider,
        mode: adapter.mode,
        authenticated: normalized.authenticated,
        accessToken: normalized.accessToken,
        tokenType: normalized.tokenType,
        expiresAt: normalized.expiresAt,
        verificationEligible: adapter.mode === "live",
      };
    },
  });
}