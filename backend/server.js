/**
 * Starts the HTTP server. The only file that knows about ports.
 *   npm run dev    (nodemon, restarts on save)
 *   npm start
 */
import app from "./src/app.js";
import { pool } from "./src/config/db.js";

const PORT = process.env.PORT || 5000;

const server = app.listen(PORT, () => {
  console.log(`HMS API listening on http://localhost:${PORT}`);
  console.log(`Health check:        http://localhost:${PORT}/health`);
});

/**
 * Graceful shutdown. Ctrl+C sends SIGINT; Docker sends SIGTERM when stopping
 * a container. Without this, Node dies instantly and any request being served
 * is cut off mid-response and any borrowed Postgres connection is left open.
 *
 * Order matters: stop accepting new requests, let in-flight ones finish,
 * THEN close the pool.
 */
let isShuttingDown = false;

async function shutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;

  console.log(`\n${signal} received, shutting down...`);

  server.close(async (serverError) => {
    try {
      await pool.end();

      if (serverError) {
        console.error("HTTP server shutdown error:", serverError);
        process.exitCode = 1;
        return;
      }

      console.log("Closed cleanly.");
      process.exitCode = 0;
    } catch (error) {
      console.error("Error during shutdown:", error);
      process.exitCode = 1;
    }
  });
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => shutdown(signal));
}
