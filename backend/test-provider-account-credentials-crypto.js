import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import {
  encryptProviderAccountCredentials,
  decryptProviderAccountCredentials,
} from "./src/lib/provider-account-credentials.crypto.js";

// Is test ke liye temporary test encryption key.
process.env.CHANNEL_CREDENTIALS_ENCRYPTION_KEY_V1 =
  randomBytes(32).toString("base64");

const providerAccountId = "10";

const credentials = {
  clientId: "test-client-id",
  clientSecret: "test-client-secret",
};

function encrypt() {
  return encryptProviderAccountCredentials(
    credentials,
    providerAccountId
  );
}

function decrypt(payload, accountId = providerAccountId) {
  return decryptProviderAccountCredentials({
    ...payload,
    providerAccountId: accountId,
  });
}

// Test 1: Successful encryption and decryption.
{
  const encrypted = encrypt();

  assert.ok(Buffer.isBuffer(encrypted.ciphertext));
  assert.ok(Buffer.isBuffer(encrypted.nonce));
  assert.ok(Buffer.isBuffer(encrypted.authTag));
  assert.equal(encrypted.nonce.length, 12);
  assert.equal(encrypted.authTag.length, 16);
  assert.equal(encrypted.keyVersion, 1);

  assert.deepEqual(decrypt(encrypted), credentials);
}

// Test 2: Wrong provider account ID must fail.
{
  const encrypted = encrypt();

  assert.throws(
    () => decrypt(encrypted, "11")
  );
}

// Test 3: Tampered ciphertext must fail.
{
  const encrypted = encrypt();

  const tampered = {
    ...encrypted,
    ciphertext: Buffer.from(encrypted.ciphertext),
  };

  tampered.ciphertext[0] ^= 1;

  assert.throws(
    () => decrypt(tampered)
  );
}

// Test 4: Tampered authentication tag must fail.
{
  const encrypted = encrypt();

  const tampered = {
    ...encrypted,
    authTag: Buffer.from(encrypted.authTag),
  };

  tampered.authTag[0] ^= 1;

  assert.throws(
    () => decrypt(tampered)
  );
}

// Test 5: Unsupported key version must fail.
{
  const encrypted = encrypt();

  assert.throws(
    () =>
      decrypt({
        ...encrypted,
        keyVersion: 2,
      }),
    /Unsupported provider credential key version/
  );
}

// Test 6: Invalid encrypted payload must fail.
{
  assert.throws(
    () =>
      decryptProviderAccountCredentials({
        ciphertext: Buffer.from(""),
        nonce: Buffer.alloc(12),
        authTag: Buffer.alloc(16),
        keyVersion: 1,
        providerAccountId,
      }),
    /Invalid encrypted credential payload/
  );
}

// Test 7: Invalid provider account ID must fail.
{
  assert.throws(
    () =>
      encryptProviderAccountCredentials(
        credentials,
        0
      ),
    /Invalid provider account ID/
  );
}

// Test 8: Invalid credentials object must fail.
{
  assert.throws(
    () =>
      encryptProviderAccountCredentials(
        null,
        providerAccountId
      ),
    /Credentials must be a valid object/
  );
}

console.log(
  "Provider account credential encryption tests passed."
);