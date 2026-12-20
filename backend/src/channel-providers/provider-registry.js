
import { CHANNEL_PROVIDERS } from "../validators/channel.validator.js";

const ADAPTER_MODES = ["mock", "live"];

export function createProviderRegistry(adapters = []) {
  const registry = new Map();

  for (const adapter of adapters) {
    if (
      !adapter ||
      !CHANNEL_PROVIDERS.includes(adapter.provider) ||
      typeof adapter.authenticate !== "function" ||
      !ADAPTER_MODES.includes(adapter.mode)
    ) {
      throw new Error("Invalid provider adapter registration.");
    }

    if (registry.has(adapter.provider)) {
      throw new Error(
        `Provider adapter already registered: ${adapter.provider}`
      );
    }

    registry.set(adapter.provider, adapter);
  }

  return Object.freeze({
    get(provider) {
      if (!CHANNEL_PROVIDERS.includes(provider)) {
        throw new Error("Unsupported channel provider.");
      }

      const adapter = registry.get(provider);

      if (!adapter) {
        throw new Error(
          `Provider adapter is not implemented: ${provider}`
        );
      }

      return adapter;
    },

    has(provider) {
      return registry.has(provider);
    },

    list() {
      return [...registry.keys()];
    },
  });
}