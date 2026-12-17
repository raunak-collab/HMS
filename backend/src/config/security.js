/**
 * Security settings, read once from the environment.
 *
 * Everything here has a safe default, so the app is protected out of the box
 * and each value can still be tuned per deployment without editing code.
 */
import { optional } from './env.js'

export const IS_PRODUCTION = optional('NODE_ENV', 'development') === 'production'

/**
 * Origins allowed to call this API from a browser.
 *
 * In development Vite proxies /api, so the browser makes no cross-origin
 * request at all and this is unused. It matters the moment the frontend is
 * deployed separately.
 *
 * Deliberately NOT "*": a wildcard lets any site on the internet call this API
 * with a logged-in user's browser. The list is explicit, and an empty list
 * means same-origin only.
 */
export const CORS_ORIGINS = optional('CORS_ORIGIN', 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim().replace(/\/$/, ''))
  .filter(Boolean)

/**
 * Largest JSON body accepted.
 *
 * Without a cap, one request can hold megabytes of JSON in memory while the
 * parser works through it - the cheapest denial-of-service there is. Nothing
 * this API accepts is large: the biggest legitimate body is a food order with
 * fifty lines.
 */
export const MAX_BODY_SIZE = optional('MAX_BODY_SIZE', '100kb')

/**
 * Rate limits, per IP.
 *
 * LOGIN counts only FAILED attempts (successes are skipped). Brute force is
 * failed attempts by definition, and counting successes would lock out a busy
 * front desk on a shared connection - punishing the wrong people while barely
 * inconveniencing an attacker.
 */
export const AUTH_RATE_WINDOW_MS = Number(optional('AUTH_RATE_WINDOW_MS', String(15 * 60 * 1000)))
export const AUTH_RATE_MAX = Number(optional('AUTH_RATE_MAX', '20'))

export const API_RATE_WINDOW_MS = Number(optional('API_RATE_WINDOW_MS', String(15 * 60 * 1000)))
export const API_RATE_MAX = Number(optional('API_RATE_MAX', '2000'))

/**
 * Behind a reverse proxy (nginx, Railway, a load balancer) every request
 * arrives from the proxy's address, so rate limiting by req.ip would treat the
 * whole internet as one client. Setting this makes Express read
 * X-Forwarded-For instead.
 *
 * Off by default, because trusting that header when you are NOT behind a proxy
 * lets anyone spoof their address and slip past the limiter entirely.
 */
export const TRUST_PROXY = optional('TRUST_PROXY', '')

/**
 * Public booking protection.
 *
 * These limits are independent from the global API limiter.
 * They are applied only to public reservation endpoints.
 */
export const PUBLIC_LOOKUP_RATE_WINDOW_MS = Number(
  optional("PUBLIC_LOOKUP_RATE_WINDOW_MS", String(15 * 60 * 1000))
);

export const PUBLIC_LOOKUP_RATE_MAX = Number(
  optional("PUBLIC_LOOKUP_RATE_MAX", "10")
);

export const PUBLIC_RESERVATION_RATE_WINDOW_MS = Number(
  optional("PUBLIC_RESERVATION_RATE_WINDOW_MS", String(15 * 60 * 1000))
);

export const PUBLIC_RESERVATION_RATE_MAX = Number(
  optional("PUBLIC_RESERVATION_RATE_MAX", "5")
);

export const PUBLIC_CANCELLATION_RATE_WINDOW_MS = Number(
  optional("PUBLIC_CANCELLATION_RATE_WINDOW_MS", String(15 * 60 * 1000))
);

export const PUBLIC_CANCELLATION_RATE_MAX = Number(
  optional("PUBLIC_CANCELLATION_RATE_MAX", "5")
);
