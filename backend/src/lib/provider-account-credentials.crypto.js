import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const KEY_VERSION = 1;

function getEncryptionKey() {
  const encodedKey =
    process.env.CHANNEL_CREDENTIALS_ENCRYPTION_KEY_V1;

  if (!encodedKey) {
    throw new Error(
      "CHANNEL_CREDENTIALS_ENCRYPTION_KEY_V1 is not configured"
    );
  }

  const key = Buffer.from(encodedKey, "base64");

  if (
    key.length !== 32 ||
    key.toString("base64") !== encodedKey
  ) {
    throw new Error(
      "CHANNEL_CREDENTIALS_ENCRYPTION_KEY_V1 must be canonical base64 of exactly 32 bytes"
    );
  }

  return key;
}

function validateProviderAccountId(providerAccountId) {
  const valid =
    (typeof providerAccountId === "number" &&
      Number.isSafeInteger(providerAccountId) &&
      providerAccountId > 0) ||
    (typeof providerAccountId === "string" &&
      /^[1-9]\d*$/.test(providerAccountId));

  if (!valid) {
    throw new Error("Invalid provider account ID");
  }
}

function buildAAD(providerAccountId) {
  validateProviderAccountId(providerAccountId);

  return Buffer.from(
    `hms:channel-provider-account:v1:${providerAccountId}`,
    "utf8"
  );
}

export function encryptProviderAccountCredentials(
  credentials,
  providerAccountId
) {
  if (
    !credentials ||
    typeof credentials !== "object" ||
    Array.isArray(credentials)
  ) {
    throw new Error("Credentials must be a valid object");
  }

  const plaintext = Buffer.from(
    JSON.stringify(credentials),
    "utf8"
  );

  const key = getEncryptionKey();
  const nonce = randomBytes(12);
  const aad = buildAAD(providerAccountId);

  const cipher = createCipheriv(
    ALGORITHM,
    key,
    nonce
  );

  cipher.setAAD(aad);

  const ciphertext = Buffer.concat([
    cipher.update(plaintext),
    cipher.final(),
  ]);

  const authTag = cipher.getAuthTag();

  return {
    ciphertext,
    nonce,
    authTag,
    keyVersion: KEY_VERSION,
  };
}

export function decryptProviderAccountCredentials({
  ciphertext,
  nonce,
  authTag,
  keyVersion,
  providerAccountId,
}) {
  if (keyVersion !== KEY_VERSION) {
    throw new Error(
      `Unsupported provider credential key version: ${keyVersion}`
    );
  }

  if (
    !Buffer.isBuffer(ciphertext) ||
    ciphertext.length === 0 ||
    !Buffer.isBuffer(nonce) ||
    nonce.length !== 12 ||
    !Buffer.isBuffer(authTag) ||
    authTag.length !== 16
  ) {
    throw new Error("Invalid encrypted credential payload");
  }

  const key = getEncryptionKey();
  const aad = buildAAD(providerAccountId);

  const decipher = createDecipheriv(
    ALGORITHM,
    key,
    nonce
  );

  decipher.setAAD(aad);
  decipher.setAuthTag(authTag);

  const plaintext = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);

  const credentials = JSON.parse(
    plaintext.toString("utf8")
  );

  if (
    !credentials ||
    typeof credentials !== "object" ||
    Array.isArray(credentials)
  ) {
    throw new Error("Decrypted credentials are invalid");
  }

  return credentials;
}