/**
 * Loads .env, from one place, for the whole project.
 *
 * WHY THIS FILE EXISTS: `import "dotenv/config"` reads .env from the CURRENT
 * WORKING DIRECTORY - wherever you happened to be standing when you ran node.
 * That works until it doesn't: a script run from the repo root, or a test run
 * from backend/, silently sees a different set of variables.
 *
 * That is not hypothetical. It shipped: the test helper loaded no variables at
 * all, so SEED_ADMIN_EMAIL was invisible and the tests tried to bootstrap an
 * admin that already existed.
 *
 * Resolving from THIS FILE's location instead makes the answer the same no
 * matter where node was started. Import this once, first, anywhere that needs
 * configuration.
 */
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'

const here = dirname(fileURLToPath(import.meta.url))   // <repo>/backend/src/config

/**
 * backend/.env wins; the repo root is the fallback so a single shared file can
 * serve both backend and frontend during development.
 */
const BACKEND_ENV = resolve(here, '../../.env')
const ROOT_ENV = resolve(here, '../../../.env')

/** The file actually loaded - named in error messages, so a missing variable
 *  tells you exactly which file to edit. */
export const ENV_PATH = existsSync(BACKEND_ENV) ? BACKEND_ENV : ROOT_ENV

dotenv.config({ path: ENV_PATH, quiet: true })

/** Read a required variable, or fail loudly and immediately. */
export function required(name, extra = '') {
  const value = process.env[name]
  if (!value) {
    throw new Error(
      `${name} is missing. Add it to ${ENV_PATH}\n` +
        `See backend/.env.example for what each variable does.${extra ? `\n${extra}` : ''}`
    )
  }
  return value
}

export function optional(name, fallback) {
  return process.env[name] || fallback
}
