import assert from "node:assert/strict";

import {
  encryptChannelCredentials,
  decryptChannelCredentials,
} from "./src/lib/channel-credentials.crypto.js";

const context = {
  hotelId: 1,
  channelId: 1,
};

const original = {
  api_key: "test-secret-key",
  username: "test-user",
  password: "test-password",
};

const encrypted = encryptChannelCredentials(original, context);

assert.ok(Buffer.isBuffer(encrypted.credentials_ciphertext));
assert.ok(Buffer.isBuffer(encrypted.encryption_nonce));
assert.ok(Buffer.isBuffer(encrypted.encryption_auth_tag));
assert.equal(encrypted.key_version, 1);

const decrypted = decryptChannelCredentials(encrypted, context);

assert.deepEqual(decrypted, original);

// Same credentials must generate different nonces.
const encryptedAgain = encryptChannelCredentials(original, context);

assert.notDeepEqual(
  encrypted.encryption_nonce,
  encryptedAgain.encryption_nonce
);

// Wrong hotel context must fail.
assert.throws(() =>
  decryptChannelCredentials(encrypted, {
    hotelId: 2,
    channelId: 1,
  })
);

// Tampered ciphertext must fail.
const tampered = {
  ...encrypted,
  credentials_ciphertext: Buffer.from(encrypted.credentials_ciphertext),
};

tampered.credentials_ciphertext[0] ^= 1;

assert.throws(() =>
  decryptChannelCredentials(tampered, context)
);

console.log("Channel credential encryption tests passed.");