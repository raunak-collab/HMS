/**
 * Authentication settings, in one place.
 *
 * JWT_SECRET is the key that signs every token. Anyone holding it can forge a
 * token for any user, including Admin - so it lives in .env, never in code,
 * and a different one is used in production. Refusing to start without it is
 * deliberate: a server running on a default secret is worse than one that
 * won't boot, because it looks fine.
 */
import { ENV_PATH, optional, required } from './env.js'

export const JWT_SECRET = required(
  'JWT_SECRET',
  'Generate one:\n  node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"'
)

if (JWT_SECRET.length < 32) {
  throw new Error(
    `JWT_SECRET in ${ENV_PATH} is only ${JWT_SECRET.length} characters; 32 is ` +
      `the minimum.\nA short secret can be brute-forced offline against any ` +
      `valid token - no network, no rate limit, no log entry.\n` +
      `Generate one:\n  node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
  )
}

/** Short enough that a stolen token expires; long enough for a work shift. */
export const TOKEN_EXPIRY = optional('TOKEN_EXPIRY', '8h')

/**
 * bcrypt work factor. Each +1 doubles the time to hash - that is the point.
 * Hashing must be SLOW so that guessing a stolen hash is slow too. 10 is
 * roughly 100ms, which a user never notices and an attacker feels badly.
 */
export const BCRYPT_ROUNDS = Number(optional('BCRYPT_ROUNDS', '10'))

if (!Number.isInteger(BCRYPT_ROUNDS) || BCRYPT_ROUNDS < 10 || BCRYPT_ROUNDS > 15) {
  throw new Error('BCRYPT_ROUNDS must be a whole number between 10 and 15.')
}

export const ROLES = [
  'Admin',
  'Manager',
  'Receptionist',
  'Housekeeping',
  'Restaurant',
  'Accountant',
]
