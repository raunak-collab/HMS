/**
 * Builds the Express application. Does NOT start a server.
 *
 * Keeping `listen()` out of this file means tests can import `app` and fire
 * requests straight into it without binding a port. See server.js.
 *
 * MIDDLEWARE ORDER IS THE SECURITY MODEL. Express runs these in the order
 * written, so each layer only protects what comes after it:
 *
 *   1. security headers   - on every response, including errors
 *   2. CORS               - reject a disallowed origin before any work is done
 *   3. rate limit         - stop a flood before it reaches the body parser
 *   4. body parser        - bounded in size
 *   5. request log
 *   6. health             - public, so a load balancer can reach it
 *   7. /api routes        - which begin by requiring a token
 *   8. 404
 *   9. error handler      - last, catching everything above
 */
import express from "express";
import { pool } from "./config/db.js";
import apiRoutes from "./routes/index.js";
import { notFound, errorHandler } from "./middleware/error.js";
import { securityHeaders, corsPolicy, apiLimiter } from "./middleware/security.js";
import { MAX_BODY_SIZE, TRUST_PROXY } from "./config/security.js";

const app = express();

// Behind a proxy, req.ip is the proxy unless we say otherwise - which would
// make the rate limiter treat the entire internet as a single client.
if (TRUST_PROXY) app.set("trust proxy", TRUST_PROXY);

// Do not advertise the framework. Free information for an attacker choosing
// which exploits to try.
app.disable("x-powered-by");

app.use(securityHeaders);
app.use(corsPolicy);
app.use(apiLimiter);

/**
 * Parses JSON request bodies into req.body, with a size ceiling.
 * MUST come before any route that reads req.body - middleware runs in order.
 */
app.use(express.json({ limit: MAX_BODY_SIZE }));

/** One line per request. Crude, but it is the first thing you want when
 *  something misbehaves and you cannot reproduce it. */
app.use((req, res, next) => {
  const started = Date.now();
  res.on("finish", () => {
    console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - started}ms`);
  });
  next();
});

/**
 * Health check. Not decoration: this is what a load balancer, Docker's
 * HEALTHCHECK, or a deploy script calls to decide whether this instance is
 * actually alive. So it checks the DATABASE too - a server that is running
 * but cannot reach Postgres is not healthy, it just looks healthy.
 *
 * It reports liveness and nothing else. No version, no hostname, no
 * connection details: this endpoint is public by necessity.
 */
app.get("/health", async (req, res) => {
  const started = Date.now();
  await pool.query("SELECT 1");
  res.json({
    status: "ok",
    database: "connected",
    latencyMs: Date.now() - started,
    timestamp: new Date().toISOString(),
  });
});

/** Everything real lives under /api. */
app.use("/api", apiRoutes);

/** Nothing matched. JSON, not Express's default HTML page. */
app.use(notFound);

/** Last. Anything thrown above lands here and becomes the same JSON shape. */
app.use(errorHandler);

export default app;
