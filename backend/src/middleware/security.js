/**
 * Baseline HTTP protection. Deliberately small: four things that matter,
 * configured properly, rather than a pile of middleware nobody understands.
 */
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import {
  CORS_ORIGINS,
  IS_PRODUCTION,
  AUTH_RATE_WINDOW_MS,
  AUTH_RATE_MAX,
  API_RATE_WINDOW_MS,
  API_RATE_MAX,
  PUBLIC_LOOKUP_RATE_WINDOW_MS,
  PUBLIC_LOOKUP_RATE_MAX,
  PUBLIC_RESERVATION_RATE_WINDOW_MS,
  PUBLIC_RESERVATION_RATE_MAX,
  PUBLIC_CANCELLATION_RATE_WINDOW_MS,
  PUBLIC_CANCELLATION_RATE_MAX,
} from "../config/security.js";

/**
 * Security headers.
 *
 * The ones that earn their place for a JSON API:
 *   X-Content-Type-Options: nosniff  - stop a browser guessing that a JSON
 *                                      response is really HTML and running it
 *   Strict-Transport-Security        - once seen over HTTPS, never speak HTTP
 *   X-Frame-Options / frame-ancestors- no framing, so no clickjacking
 *   Referrer-Policy                  - do not leak our URLs to other sites
 *
 * contentSecurityPolicy is off: this process serves JSON, not HTML, so there
 * is no page for a CSP to protect. The frontend is served separately and needs
 * its own.
 */
export const securityHeaders = helmet({
  contentSecurityPolicy: false,
  crossOriginResourcePolicy: { policy: "same-site" },
  hsts: IS_PRODUCTION
    ? { maxAge: 15552000, includeSubDomains: true }
    : false, // pointless on http://localhost, and it poisons the browser cache
});

/**
 * CORS.
 *
 * An explicit allow-list, never "*". A wildcard means any website a logged-in
 * member of staff visits can call this API from their browser.
 *
 * TWO THINGS THAT LOOK WRONG AND ARE NOT:
 *
 * 1. A request with NO Origin header is allowed. That header is set by
 *    browsers; curl, the test scripts and server-to-server calls have none,
 *    and it is browsers this protects.
 *
 * 2. An unrecognised origin is NOT rejected with an error - we simply decline
 *    to send the allow header, and the browser blocks the read itself. That is
 *    how CORS is designed to work, and rejecting instead was a real bug: the
 *    Vite dev proxy forwards the browser's original Origin unchanged, so a
 *    developer on 127.0.0.1 rather than localhost got a 403 from the SERVER on
 *    a request the browser considered same-origin. The page just said "Origin
 *    is not allowed" and nobody could sign in.
 *
 *    Declining the header still blocks a genuine cross-origin read, which is
 *    the thing that matters, without breaking requests that were never
 *    cross-origin to begin with.
 */
export const corsPolicy = cors({
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    if (CORS_ORIGINS.includes(origin.replace(/\/$/, ""))) return callback(null, true);
    callback(null, false);
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
  allowedHeaders: ["Content-Type", "Authorization"],
  maxAge: 600,
});

/** One JSON body for every rate-limit refusal, matching the API's error shape. */
function limitHandler(message) {
  return (req, res) => {
    res.status(429).json({ error: "TooManyRequests", message });
  };
}

/**
 * Login limiter.
 *
 * skipSuccessfulRequests is the important setting. Brute force IS failed
 * attempts, so only those count - a busy front desk signing in all morning
 * from one office IP is never locked out, while a run of wrong passwords is.
 *
 * Applied to /login only. It used to cover /register and /change-password too,
 * which meant a rejected "password too short" counted as a failed SIGN-IN and
 * helped lock the account out - punishing a typo like an attack.
 */
export const authLimiter = rateLimit({
  windowMs: AUTH_RATE_WINDOW_MS,
  max: AUTH_RATE_MAX,
  skipSuccessfulRequests: true,

  /**
   * Count ONLY 401s - a wrong email or password.
   *
   * Without this, a 403 ("this account is disabled") counts as a guess, and
   * so does a 429 from the limiter itself. Neither is someone trying
   * passwords: the first is a known account being turned away, the second is
   * a client that has already been told to stop. Counting them inflates the
   * tally with events that carry no information about brute force, and locks
   * out real staff sooner.
   */
  requestWasSuccessful: (req, res) => res.statusCode !== 401,
  standardHeaders: true,
  legacyHeaders: false,
  handler: limitHandler(
    "Too many failed sign-in attempts. Please wait a few minutes and try again."
  ),
});

/** A broad ceiling on everything else - a backstop, not a business rule. */
export const apiLimiter = rateLimit({
  windowMs: API_RATE_WINDOW_MS,
  max: API_RATE_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  handler: limitHandler("Too many requests. Please slow down."),
});



/**
 * Public booking rate-limit response.
 *
 * Retry-After is expressed in seconds so clients know when to retry.
 */
function publicLimitHandler(message, windowMs) {
  return (req, res) => {
    const resetTime = req.rateLimit?.resetTime;

    const retryAfter = resetTime
      ? Math.max(
        1,
        Math.ceil(
          (new Date(resetTime).getTime() - Date.now()) / 1000
        )
      )
      : Math.ceil(windowMs / 1000);

    res.setHeader("Retry-After", String(retryAfter));

    return res.status(429).json({
      error: "TooManyRequests",
      message,
      retry_after_seconds: retryAfter,
    });
  };
}

/**
 * Prevents repeated reservation-reference and phone guesses.
 * Counts successful and unsuccessful lookup attempts.
 */
export const publicLookupLimiter = rateLimit({
  windowMs: PUBLIC_LOOKUP_RATE_WINDOW_MS,
  max: PUBLIC_LOOKUP_RATE_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  handler: publicLimitHandler(
    "Too many reservation lookup attempts. Please wait before trying again.",
    PUBLIC_LOOKUP_RATE_WINDOW_MS
  ),
});

/**
 * Prevents automated repeated public reservation submissions.
 */
export const publicReservationLimiter = rateLimit({
  windowMs: PUBLIC_RESERVATION_RATE_WINDOW_MS,
  max: PUBLIC_RESERVATION_RATE_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  handler: publicLimitHandler(
    "Too many booking attempts. Please wait before submitting another reservation.",
    PUBLIC_RESERVATION_RATE_WINDOW_MS
  ),
});


/** Separate limiter for customer cancellation attempts. */
export const publicCancellationLimiter = rateLimit({
  windowMs: PUBLIC_CANCELLATION_RATE_WINDOW_MS,
  max: PUBLIC_CANCELLATION_RATE_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  handler: publicLimitHandler(
    "Too many cancellation attempts. Please wait before trying again.",
    PUBLIC_CANCELLATION_RATE_WINDOW_MS
  ),
});
