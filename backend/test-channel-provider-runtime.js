import assert from "node:assert/strict";

import {
  providerRegistry,
  channelAuthenticationService,
} from "./src/channel-providers/provider-runtime.js";

assert.ok(providerRegistry);
assert.ok(channelAuthenticationService);

assert.equal(providerRegistry.has("BookingCom"), false);
assert.equal(providerRegistry.has("Expedia"), false);

assert.deepEqual(providerRegistry.list(), []);

assert.throws(
  () => providerRegistry.get("BookingCom"),
  /not implemented/
);

console.log("Channel provider runtime tests passed.");