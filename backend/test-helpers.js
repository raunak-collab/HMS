
/**
 * Shared login for the test scripts.
 *
 * Every /api route except /auth/login now needs a token, so each test file
 * signs in once and sends the token with every request afterwards.
 *
 * On a fresh database the FIRST registration creates a hotel and its Admin.
 * After that this just logs in.
 */
import "./src/config/env.js";

export const BASE = (
  process.env.API_URL || "http://localhost:5000"
).replace(/\/+$/, "");

/**
 * Credentials, in order of preference:
 *   1. TEST_EMAIL / TEST_PASSWORD             - explicit override
 *   2. SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD - the account `npm run seed` made
 *   3. the built-in test admin                - bootstrap, for a database with
 *                                               no users at all
 *
 * Order matters. Once ANY user exists the bootstrap window is closed and
 * /auth/register requires an Admin token, so on a seeded database the tests
 * must sign in as the seeded admin rather than trying to create their own.
 */
const ADMIN = {
  hotel_name: process.env.TEST_HOTEL_NAME || "Test Hotel",
  full_name: "Test Admin",
  email:
    process.env.TEST_EMAIL ||
    process.env.SEED_ADMIN_EMAIL ||
    "admin@hotel.test",
  password:
    process.env.TEST_PASSWORD ||
    process.env.SEED_ADMIN_PASSWORD ||
    "test-admin-password",
};

let token = null;

/**
 * Fetch with a readable failure.
 *
 * Without this, running the tests while the API happens to be stopped throws a
 * raw `TypeError: fetch failed` with forty lines of AggregateError and two
 * ECONNREFUSED stacks - which says nothing about the actual problem, that the
 * server is not running. A test harness that cannot explain its own failure
 * wastes more time than it saves.
 */
async function request(path, options) {
  try {
    return await fetch(BASE + path, options);
  } catch (err) {
    const causes = [
      err.code,
      err.cause?.code,
      ...(err.cause?.errors || []).map((item) => item.code),
    ];

    if (causes.includes("ECONNREFUSED")) {
      console.error(
        `\nCannot reach the API at ${BASE}\n\n` +
          `  Start it in another terminal:   npm run dev\n` +
          `  Then run the tests again.\n\n` +
          `  (Or point them elsewhere:       API_URL=http://host:port node <test>)\n`
      );

      process.exit(1);
    }

    throw err;
  }
}

export async function signIn() {
  // Try to log in first; only register if that account doesn't exist yet.
  let res = await request("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: ADMIN.email,
      password: ADMIN.password,
    }),
  });

  if (res.status === 401) {
    const created = await request("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(ADMIN),
    });

    if (!created.ok) {
      /**
       * The account may already exist with a different password. Public
       * registration also rejects duplicate emails, so a failed registration
       * after a failed login is not necessarily a server problem.
       */
      const registrationBody = await created.text();

      console.error(
        `\nCould not sign in as ${ADMIN.email}, and could not create the test hotel/admin either.\n\n` +
          (created.status === 409 || created.status === 403
            ? `  The account may already exist, but the password in .env does not match it.\n\n` +
              `  Reset it:   npm run set-password ${ADMIN.email}\n` +
              `  Then set TEST_PASSWORD or SEED_ADMIN_PASSWORD in .env to the same value.\n`
            : `  Registration returned ${created.status}:\n  ${registrationBody}\n`)
      );

      process.exit(1);
    }

    // Log in after registration so the test uses the normal login flow.
    res = await request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: ADMIN.email,
        password: ADMIN.password,
      }),
    });
  }

  if (!res.ok) {
    const body = await res.text();

    console.error(
      `\nCould not sign in as ${ADMIN.email} (${res.status}).\n` +
        (res.status === 429
          ? `  The login rate limiter is tripped. Wait for the window to pass.\n`
          : `  Check TEST_EMAIL / TEST_PASSWORD or SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD in .env.\n` +
            `  You can reset the account password with:\n` +
            `      npm run set-password ${ADMIN.email}\n`) +
        `\n  ${body}\n`
    );

    process.exit(1);
  }

  const data = await res.json();

  if (!data.token || !data.user) {
    console.error(
      "\nLogin response did not contain the expected token and user.\n"
    );
    process.exit(1);
  }

  token = data.token;

  console.log(`Signed in as ${data.user.email} (${data.user.role})\n`);

  return token;
}

export function authHeaders(hasBody) {
  return {
    ...(hasBody ? { "Content-Type": "application/json" } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}
