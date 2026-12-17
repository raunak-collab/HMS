import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const KEY_VERSION = 1;
const NONCE_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

function getEncryptionKey(version = KEY_VERSION) {
  if (version !== 1) {
    throw new Error("Unsupported channel credential key version.");
  }

  const encoded = process.env.CHANNEL_CREDENTIALS_ENCRYPTION_KEY_V1;

  if (!encoded || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    throw new Error("Channel credential encryption key is not configured.");
  }

  const key = Buffer.from(encoded, "base64");

  if (
    key.length !== 32 ||
    key.toString("base64") !== encoded
  ) {
    throw new Error(
      "Channel credential encryption key must be valid base64 encoding of 32 bytes."
    );
  }

  return key;
}

function validateContext(hotelId, channelId) {
  if (
    !Number.isSafeInteger(Number(hotelId)) ||
    Number(hotelId) < 1 ||
    !Number.isSafeInteger(Number(channelId)) ||
    Number(channelId) < 1
  ) {
    throw new Error("Invalid channel credential encryption context.");
  }
}

function buildAAD(hotelId, channelId, version) {
  validateContext(hotelId, channelId);

  return Buffer.from(
    `hms:channel-credentials:v${version}:hotel:${hotelId}:channel:${channelId}`,
    "utf8"
  );
}

function validateCredentials(credentials) {
  if (
    !credentials ||
    typeof credentials !== "object" ||
    Array.isArray(credentials) ||
    Object.getPrototypeOf(credentials) !== Object.prototype
  ) {
    throw new Error("Credentials must be a plain object.");
  }

  const serialized = JSON.stringify(credentials);

  if (!serialized || serialized === "{}") {
    throw new Error("Credentials cannot be empty.");
  }

  return serialized;
}

export function encryptChannelCredentials(
  credentials,
  { hotelId, channelId }
) {
  const plaintext = validateCredentials(credentials);
  const key = getEncryptionKey(KEY_VERSION);
  const nonce = randomBytes(NONCE_LENGTH);
  const aad = buildAAD(hotelId, channelId, KEY_VERSION);

  const cipher = createCipheriv(ALGORITHM, key, nonce);

  cipher.setAAD(aad);

  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);

  return {
    credentials_ciphertext: ciphertext,
    encryption_nonce: nonce,
    encryption_auth_tag: cipher.getAuthTag(),
    key_version: KEY_VERSION,
  };
}

export function decryptChannelCredentials(
  encrypted,
  { hotelId, channelId }
) {
  const version = Number(encrypted.key_version);

  if (version !== KEY_VERSION) {
    throw new Error("Unsupported channel credential key version.");
  }

  const ciphertext = encrypted.credentials_ciphertext;
  const nonce = encrypted.encryption_nonce;
  const authTag = encrypted.encryption_auth_tag;

  if (
    !Buffer.isBuffer(ciphertext) ||
    ciphertext.length === 0 ||
    !Buffer.isBuffer(nonce) ||
    nonce.length !== NONCE_LENGTH ||
    !Buffer.isBuffer(authTag) ||
    authTag.length !== AUTH_TAG_LENGTH
  ) {
    throw new Error("Invalid encrypted channel credential data.");
  }

  const key = getEncryptionKey(version);
  const aad = buildAAD(hotelId, channelId, version);

  try {
    const decipher = createDecipheriv(ALGORITHM, key, nonce);

    decipher.setAAD(aad);
    decipher.setAuthTag(authTag);

    const plaintext = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]).toString("utf8");

    const credentials = JSON.parse(plaintext);

    if (
      !credentials ||
      typeof credentials !== "object" ||
      Array.isArray(credentials)
    ) {
      throw new Error("Invalid credential payload.");
    }

    return credentials;
  } catch {
    throw new Error(
      "Channel credentials could not be decrypted or failed integrity verification."
    );
  }
}
