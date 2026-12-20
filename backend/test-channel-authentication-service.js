import assert from "node:assert/strict";

import {
    defineProviderAdapter,
} from "./src/channel-providers/provider-adapter.js";

import {
    createProviderRegistry,
} from "./src/channel-providers/provider-registry.js";

import {
    createChannelAuthenticationService,
} from "./src/services/channel-authentication.service.js";

let credentialLoaderCalled = false;
let adapterCalled = false;

const mockCredentials = {
    clientId: "mock-client-id",
    clientSecret: "mock-client-secret",
};

const bookingAdapter = defineProviderAdapter({
    provider: "BookingCom",

    async authenticate(credentials) {
        adapterCalled = true;

        assert.deepEqual(credentials, mockCredentials);

        return {
            authenticated: true,
            accessToken: "mock-access-token",
            tokenType: "Bearer",
            expiresAt: new Date(Date.now() + 3600000),
        };
    },
});

const registry = createProviderRegistry([
    bookingAdapter,
]);

const authenticationService =
    createChannelAuthenticationService({
        registry,

        async credentialLoader(provider, hotelId) {
            credentialLoaderCalled = true;

            assert.equal(provider, "BookingCom");
            assert.equal(hotelId, 101);

            return mockCredentials;
        },
    });

// Successful mock authentication.
const result = await authenticationService.authenticate(
    "BookingCom",
    101
);

assert.equal(credentialLoaderCalled, true);
assert.equal(adapterCalled, true);
assert.equal(result.authenticated, true);
assert.equal(result.accessToken, "mock-access-token");
assert.equal(result.tokenType, "Bearer");
assert.equal(result.mode, "mock");
assert.equal(result.verificationEligible, false);
assert.ok(result.expiresAt instanceof Date);

// Missing hotel ID.
await assert.rejects(
    () => authenticationService.authenticate("BookingCom", null),
    /Hotel ID is required/
);

// Invalid adapter response.
const invalidRegistry = createProviderRegistry([
    defineProviderAdapter({
        provider: "Expedia",

        async authenticate() {
            return {
                authenticated: false,
            };
        },
    }),
]);

const liveRegistry = createProviderRegistry([
    defineProviderAdapter({
        provider: "Expedia",
        mode: "live",

        async authenticate() {
            return {
                authenticated: true,
                accessToken: "mock-live-token",
                tokenType: "Bearer",
                expiresAt: new Date(Date.now() + 3600000),
            };
        },
    }),
]);

const liveService = createChannelAuthenticationService({
    registry: liveRegistry,
    credentialLoader: async () => mockCredentials,
});

const liveResult = await liveService.authenticate("Expedia", 101);

assert.equal(liveResult.mode, "live");
assert.equal(liveResult.verificationEligible, true);

const invalidService = createChannelAuthenticationService({
    registry: invalidRegistry,
    credentialLoader: async () => mockCredentials,
});

await assert.rejects(
    () => invalidService.authenticate("Expedia", 101),
    /invalid authentication result/
);

// Missing credentials should stop authentication.
const missingCredentialsService =
    createChannelAuthenticationService({
        registry,
        credentialLoader: async () => {
            throw new Error("Channel credentials are not configured.");
        },
    });

await assert.rejects(
    () => missingCredentialsService.authenticate("BookingCom", 101),
    /credentials are not configured/
);

console.log("Channel authentication orchestration tests passed.");