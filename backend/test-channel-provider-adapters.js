import assert from "node:assert/strict";

import {
  defineProviderAdapter,
  validateAuthenticationResult,
} from "./src/channel-providers/provider-adapter.js";

import {
  createProviderRegistry,
} from "./src/channel-providers/provider-registry.js";

// Create a simulated Booking.com adapter.
const bookingAdapter = defineProviderAdapter({
  provider: "BookingCom",

  async authenticate() {
    return {
      authenticated: true,
      accessToken: "mock-access-token",
      tokenType: "Bearer",
      expiresAt: new Date(Date.now() + 3600000),
    };
  },
});

// Create a simulated Expedia adapter.
const expediaAdapter = defineProviderAdapter({
  provider: "Expedia",

  async authenticate() {
    return {
      authenticated: true,
      accessToken: "mock-expedia-token",
      tokenType: "Bearer",
      expiresAt: new Date(Date.now() + 3600000),
    };
  },
});

// Register adapters.
const registry = createProviderRegistry([
  bookingAdapter,
  expediaAdapter,
]);

assert.equal(registry.has("BookingCom"), true);
assert.equal(registry.has("Expedia"), true);
assert.equal(registry.list().length, 2);

assert.equal(
  registry.get("BookingCom"),
  bookingAdapter
);

// Verify simulated authentication.
const result = await registry
  .get("BookingCom")
  .authenticate({});

const normalized = validateAuthenticationResult(result);

assert.equal(normalized.authenticated, true);
assert.equal(normalized.tokenType, "Bearer");
assert.ok(normalized.expiresAt instanceof Date);

// Unsupported provider.
assert.throws(() => {
  defineProviderAdapter({
    provider: "Unknown",
    authenticate: async () => ({}),
  });
});

// Missing authentication function.
assert.throws(() => {
  defineProviderAdapter({
    provider: "BookingCom",
  });
});

// Invalid authentication response.
assert.throws(() => {
  validateAuthenticationResult({
    authenticated: false,
  });
});

// Duplicate registration.
assert.throws(() => {
  createProviderRegistry([
    bookingAdapter,
    bookingAdapter,
  ]);
});

// Missing adapter.
assert.throws(() => {
  createProviderRegistry([]).get("BookingCom");
});

console.log("Channel provider adapter tests passed.");