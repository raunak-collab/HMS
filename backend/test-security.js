/**
 * §22 / §23 / §24 - authentication hardening and HTTP protection.
 *
 *   node test-security.js
 *
 * Run this one LAST. It deliberately produces failed logins, and failed
 * logins count toward the rate limit.
 *
 * Set HMS_TEST_RATE_LIMIT=1 to also trip the login limiter for real. That is
 * opt-in because a tripped limiter lasts fifteen minutes and would block
 * whatever you run next from the same address.
 */

import { BASE, signIn } from "./test-helpers.js";

let passed = 0;
let failed = 0;

const tag = Date.now().toString().slice(-6);

async function raw(method, path, body, token, extraHeaders = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body !== undefined && body !== null
        ? { "Content-Type": "application/json" }
        : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...extraHeaders,
    },
    body:
      body === undefined || body === null
        ? undefined
        : typeof body === "string"
          ? body
          : JSON.stringify(body),
  });

  return {
    status: res.status,
    headers: res.headers,
    body:
      res.status === 204
        ? null
        : await res.json().catch(() => null),
  };
}

async function t(name, expected, method, path, body, token, extra) {
  const { status, body: payload } = await raw(
    method,
    path,
    body,
    token,
    extra,
  );

  if (status === expected) {
    passed += 1;
    console.log(`PASS  ${String(status).padEnd(3)} ${name}`);
  } else {
    failed += 1;
    console.log(
      `FAIL  expected ${expected}, got ${status}  ${name}\n      ${JSON.stringify(payload)?.slice(0, 160)}`,
    );
  }

  return payload;
}

function check(name, condition, detail = "") {
  if (condition) {
    passed += 1;
    console.log(`PASS      ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL      ${name}  ${detail}`);
  }
}

async function main() {
  console.log(`Testing ${BASE}\n`);

  const adminToken = await signIn();

  if (!adminToken) {
    throw new Error("Could not sign in as Admin. Security tests cannot continue.");
  }

  // =========================================================================
  console.log("--- §24  security headers ---");
  // =========================================================================

  const { headers } = await raw("GET", "/health");

  check(
    "X-Content-Type-Options: nosniff",
    headers.get("x-content-type-options") === "nosniff",
    headers.get("x-content-type-options"),
  );

  check(
    "X-Frame-Options is set (no clickjacking)",
    Boolean(headers.get("x-frame-options")),
    headers.get("x-frame-options"),
  );

  check(
    "Referrer-Policy is set",
    Boolean(headers.get("referrer-policy")),
    headers.get("referrer-policy"),
  );

  check(
    "the framework is not advertised (no X-Powered-By)",
    headers.get("x-powered-by") === null,
    headers.get("x-powered-by"),
  );

  check(
    "rate-limit headers are present",
    Boolean(headers.get("ratelimit-limit")),
    headers.get("ratelimit-limit"),
  );

  // =========================================================================
  console.log("\n--- §24  request size limit ---");
  // =========================================================================

  // ~2MB of JSON. Without a cap the parser holds all of it in memory.
  const huge = JSON.stringify({
    full_name: "x".repeat(2_000_000),
    phone: `96${tag}01`.slice(0, 10),
  });

  await t(
    "an oversized body is rejected",
    413,
    "POST",
    "/api/guests",
    huge,
    adminToken,
  );

  // A phone number unique to this run.
  const normal = await raw(
    "POST",
    "/api/guests",
    {
      full_name: `Size Probe ${tag}`,
      phone: `96${tag}00`.slice(0, 10),
      id_type: "Aadhaar",
      id_number: `${tag}000001`.slice(0, 12),
    },
    adminToken,
  );

  check(
    "a normal body still works",
    normal.status === 201,
    String(normal.status),
  );

  // =========================================================================
  console.log("\n--- §24  CORS is an allow-list, not a wildcard ---");
  // =========================================================================

  const allowed = await raw("GET", "/health", null, null, {
    Origin: "http://localhost:5173",
  });

  check(
    "the configured origin is allowed",
    allowed.headers.get("access-control-allow-origin") ===
      "http://localhost:5173",
    allowed.headers.get("access-control-allow-origin"),
  );

  const evil = await raw("GET", "/health", null, null, {
    Origin: "http://evil.example.com",
  });

  check(
    "an unknown origin is refused",
    evil.status === 403 ||
      !evil.headers.get("access-control-allow-origin"),
    `${evil.status} / ${evil.headers.get("access-control-allow-origin")}`,
  );

  check(
    "the allow-origin header is never '*'",
    allowed.headers.get("access-control-allow-origin") !== "*",
  );

  // =========================================================================
  console.log("\n--- §23  token handling ---");
  // =========================================================================

  await t("no token", 401, "GET", "/api/guests");

  await t(
    "malformed token",
    401,
    "GET",
    "/api/guests",
    null,
    "not.a.token",
  );

  await t(
    "a token signed with the wrong key",
    401,
    "GET",
    "/api/guests",
    null,
    `${adminToken.split(".").slice(0, 2).join(".")}.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`,
  );

  await t(
    "the right token still works",
    200,
    "GET",
    "/api/guests",
    null,
    adminToken,
  );

  const authHeader = await raw(
    "GET",
    "/api/guests",
    null,
    adminToken,
  );

  check(
    "a valid request does not echo the token back",
    !JSON.stringify(authHeader.body).includes(adminToken),
  );

  // =========================================================================
  console.log("\n--- §22  changing a password signs other sessions out ---");
  // =========================================================================

  const email = `sec-${tag}@hotel.test`;
  const first = "first-password-123";
  const second = "second-password-456";

  await t(
    "create a throwaway account",
    201,
    "POST",
    "/api/auth/register",
    {
      full_name: "Security Probe",
      email,
      password: first,
      role: "Receptionist",
    },
    adminToken,
  );

  // Verify that login errors do not reveal whether an account exists.
  const unknownLogin = await raw("POST", "/api/auth/login", {
    email: `unknown-${tag}@hotel.test`,
    password: "wrong-password-123",
  });

  const existingWrongLogin = await raw("POST", "/api/auth/login", {
    email,
    password: "wrong-password-123",
  });

  check(
    "existing and nonexistent accounts receive the same login error",
    unknownLogin.status === existingWrongLogin.status &&
      unknownLogin.body?.message === existingWrongLogin.body?.message &&
      unknownLogin.body?.message === "Invalid email or password.",
    `${unknownLogin.status} / ${existingWrongLogin.status}`,
  );

  const loginA = await raw("POST", "/api/auth/login", {
    email,
    password: first,
  });

  const loginB = await raw("POST", "/api/auth/login", {
    email,
    password: first,
  });

  const sessionA = loginA.body?.token;
  const sessionB = loginB.body?.token;

  check(
    "two sessions can exist at once",
    Boolean(sessionA) && Boolean(sessionB),
  );

  if (!sessionA || !sessionB) {
    throw new Error(
      "Security test cannot continue: could not create both login sessions.",
    );
  }

  await t(
    "session A works",
    200,
    "GET",
    "/api/auth/me",
    null,
    sessionA,
  );

  // Change the password using session B.
  const changed = await t(
    "change the password",
    200,
    "POST",
    "/api/auth/change-password",
    {
      current_password: first,
      new_password: second,
    },
    sessionB,
  );

  check(
    "the caller is handed a fresh token so they stay signed in",
    typeof changed?.token === "string" &&
      changed.token.length > 0 &&
      changed.token !== sessionB,
    JSON.stringify(changed)?.slice(0, 120),
  );

  /**
   * THE POINT OF THIS TEST. A JWT cannot be revoked - it stays valid until it
   * expires. So before token_version invalidation, a stolen token could keep
   * working after the victim changed their password.
   */

  await t(
    "session A is signed out by the password change",
    401,
    "GET",
    "/api/auth/me",
    null,
    sessionA,
  );

  await t(
    "session B - the one that made the change - is also invalidated",
    401,
    "GET",
    "/api/auth/me",
    null,
    sessionB,
  );

  await t(
    "but its replacement token works",
    200,
    "GET",
    "/api/auth/me",
    null,
    changed?.token,
  );

  await t(
    "the old password no longer works",
    401,
    "POST",
    "/api/auth/login",
    {
      email,
      password: first,
    },
  );

  await t(
    "the new password works",
    200,
    "POST",
    "/api/auth/login",
    {
      email,
      password: second,
    },
  );

  // =========================================================================
  console.log("\n--- §22  disabled accounts ---");
  // =========================================================================

  const usersResponse = await raw(
    "GET",
    "/api/auth/users",
    null,
    adminToken,
  );

  const users = usersResponse.body;

  if (!Array.isArray(users)) {
    throw new Error(
      `Could not retrieve users for disabled-account test. Status: ${usersResponse.status}`,
    );
  }

  const probe = users.find((user) => user.email === email);

  if (!probe?.user_id) {
    throw new Error(
      "Security test cannot continue: throwaway account was not found.",
    );
  }

  const liveLogin = await raw("POST", "/api/auth/login", {
    email,
    password: second,
  });

  const liveToken = liveLogin.body?.token;

  if (!liveToken) {
    throw new Error(
      "Security test cannot continue: could not obtain a live token before disabling the account.",
    );
  }

  await t(
    "disable the account",
    200,
    "PUT",
    `/api/auth/users/${probe.user_id}`,
    {
      status: "Disabled",
    },
    adminToken,
  );

  await t(
    "its live token stops working immediately",
    403,
    "GET",
    "/api/auth/me",
    null,
    liveToken,
  );

  await t(
    "it cannot sign in again",
    403,
    "POST",
    "/api/auth/login",
    {
      email,
      password: second,
    },
  );

  // =========================================================================
  console.log("\n--- §24  login rate limiting ---");
  // =========================================================================

  const limitHeaders = await raw("POST", "/api/auth/login", {
    email: `ghost-${tag}@hotel.test`,
    password: "wrong",
  });

  check(
    "the login endpoint is rate limited",
    Boolean(limitHeaders.headers.get("ratelimit-limit")),
    limitHeaders.headers.get("ratelimit-limit"),
  );

  const beforeFailure = Number(
    limitHeaders.headers.get("ratelimit-remaining"),
  );

  // Make another failed attempt. A successful login is deliberately not
  // placed between these requests, so the comparison isolates failed tries.
  const afterFailure = await raw("POST", "/api/auth/login", {
    email: `ghost2-${tag}@hotel.test`,
    password: "wrong",
  });

  const afterFailureRemaining = Number(
    afterFailure.headers.get("ratelimit-remaining"),
  );

  check(
    "a FAILED attempt consumes the allowance",
    Number.isFinite(beforeFailure) &&
      Number.isFinite(afterFailureRemaining) &&
      afterFailureRemaining < beforeFailure,
    `${beforeFailure} -> ${afterFailureRemaining}`,
  );

  if (process.env.HMS_TEST_RATE_LIMIT === "1") {
    console.log(
      "  (tripping the limiter for real - this blocks logins for the window)",
    );

    let got429 = false;

    for (let i = 0; i < 15; i += 1) {
      const r = await raw("POST", "/api/auth/login", {
        email: `flood-${tag}@hotel.test`,
        password: "wrong",
      });

      if (r.status === 429) {
        got429 = true;
        break;
      }
    }

    check(
      "repeated failures are eventually refused with 429",
      got429,
    );
  } else {
    console.log(
      "  (skipping the real flood - set HMS_TEST_RATE_LIMIT=1 to run it)",
    );
  }

  console.log(`\n${"=".repeat(46)}`);
  console.log(`PASSED: ${passed}   FAILED: ${failed}`);
}

main()
  .catch((err) => {
    console.error("\nSECURITY TEST ABORTED:", err.message);
    failed += 1;
  })
  .finally(() => {
    console.log(`\n${"=".repeat(46)}`);
    console.log(`PASSED: ${passed}   FAILED: ${failed}`);
    process.exitCode = failed === 0 ? 0 : 1;
  });
