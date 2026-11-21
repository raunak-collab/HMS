/**
 * Pass 3: authentication, roles and tenant isolation.
 *
 *   node test-auth.js
 *
 * Proves:
 *   1. The API is closed by default - no token, no data.
 *   2. Wrong passwords are rejected without account enumeration.
 *   3. Each role can do its own job and nothing else.
 *   4. One hotel's users cannot access another hotel's records.
 *
 * Run against a development database, never production.
 */

import { BASE, signIn, authHeaders } from "./test-helpers.js";

let passed = 0;
let failed = 0;

const tag = Date.now().toString().slice(-8);

async function raw(method, path, body, token) {
  try {
    const res = await fetch(BASE + path, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });

    return {
      status: res.status,
      body:
        res.status === 204
          ? null
          : await res.json().catch(() => null),
    };
  } catch (err) {
    return {
      status: 0,
      body: { message: `Request failed: ${err.message}` },
    };
  }
}

async function t(name, expected, method, path, body, token) {
  const { status, body: payload } = await raw(
    method,
    path,
    body,
    token
  );

  if (status === expected) {
    passed += 1;
    console.log(`PASS  ${String(status).padEnd(3)} ${name}`);
  } else {
    failed += 1;
    console.log(
      `FAIL  expected ${expected}, got ${status}  ${name}\n` +
        `      ${JSON.stringify(payload)?.slice(0, 170)}`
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

function skip(name, reason = "required setup failed") {
  console.log(`SKIP      ${name} (${reason})`);
}

async function main() {
  console.log(`Testing ${BASE}\n`);

  // -------------------------------------------------------
  // Closed by default
  console.log("--- the API is closed by default ---");

  await t("no token -> 401 on guests", 401, "GET", "/api/guests");
  await t("no token -> 401 on bookings", 401, "GET", "/api/bookings");
  await t("no token -> 401 on payments", 401, "GET", "/api/payments");

  await t(
    "garbage token -> 401",
    401,
    "GET",
    "/api/guests",
    null,
    "not-a-real-token"
  );

  await t("health stays public", 200, "GET", "/health");

  // -------------------------------------------------------
  // Login
  console.log("\n--- login ---");

  const adminToken = await signIn();

  if (!adminToken) {
    throw new Error("Could not sign in as the test Admin.");
  }

  const me = await t(
    "GET /auth/me",
    200,
    "GET",
    "/api/auth/me",
    null,
    adminToken
  );

  const adminEmail = me?.email;

  check(
    "the API never returns a password hash",
    Boolean(me) && !("password_hash" in me),
    JSON.stringify(me)?.slice(0, 120)
  );

  check(
    "the test account is an Admin",
    me?.role === "Admin",
    `got ${me?.role}`
  );

  if (!adminEmail || !me?.user_id) {
    throw new Error("Admin identity could not be verified.");
  }

  const badLogin = await t(
    "wrong password -> 401",
    401,
    "POST",
    "/api/auth/login",
    {
      email: adminEmail,
      password: "definitely-wrong",
    }
  );

  const unknownLogin = await t(
    "unknown email -> 401",
    401,
    "POST",
    "/api/auth/login",
    {
      email: `nobody${tag}@hotel.test`,
      password: "whatever123",
    }
  );

  check(
    "the two failures are indistinguishable (no account enumeration)",
    badLogin?.message === unknownLogin?.message,
    `'${badLogin?.message}' vs '${unknownLogin?.message}'`
  );

  await t(
    "reject a short password",
    400,
    "POST",
    "/api/auth/register",
    {
      full_name: "Shorty",
      email: `short${tag}@hotel.test`,
      password: "abc",
    },
    adminToken
  );

  await t(
    "reject a duplicate email",
    409,
    "POST",
    "/api/auth/register",
    {
      full_name: "Clone",
      email: adminEmail,
      password: "another-password",
    },
    adminToken
  );

  await t(
    "reject an unknown role",
    400,
    "POST",
    "/api/auth/register",
    {
      full_name: "Ghost",
      email: `ghost${tag}@hotel.test`,
      password: "password123",
      role: "Overlord",
    },
    adminToken
  );

  // -------------------------------------------------------
  // Create one user per role
  console.log("\n--- creating one user per role ---");

  const tokens = {};
  const roles = [
    "Receptionist",
    "Housekeeping",
    "Restaurant",
    "Accountant",
    "Manager",
  ];

  for (const role of roles) {
    const email = `${role.toLowerCase()}${tag}@hotel.test`;
    const password = `${role.toLowerCase()}-password-1`;

    const created = await t(
      `create a ${role}`,
      201,
      "POST",
      "/api/auth/register",
      {
        full_name: `Test ${role}`,
        email,
        password,
        role,
      },
      adminToken
    );

    if (!created) {
      skip(`${role} login and permissions`, "account creation failed");
      continue;
    }

    const login = await raw("POST", "/api/auth/login", {
      email,
      password,
    });

    tokens[role] = login.body?.token;

    check(
      `${role} can log in`,
      Boolean(tokens[role]),
      login.body?.message || `HTTP ${login.status}`
    );
  }

  if (tokens.Receptionist) {
    await t(
      "a non-Admin cannot create accounts",
      403,
      "POST",
      "/api/auth/register",
      {
        full_name: "Sneaky",
        email: `sneaky${tag}@hotel.test`,
        password: "password123",
        role: "Admin",
      },
      tokens.Receptionist
    );
  } else {
    skip("non-Admin account creation restriction");
  }

  // -------------------------------------------------------
  // Permission matrix
  console.log("\n--- what each role may do ---");

  // Receptionist
  if (tokens.Receptionist) {
    await t(
      "Receptionist CAN list bookings",
      200,
      "GET",
      "/api/bookings",
      null,
      tokens.Receptionist
    );

    await t(
      "Receptionist CAN list guests",
      200,
      "GET",
      "/api/guests",
      null,
      tokens.Receptionist
    );

    await t(
      "Receptionist CANNOT see staff records",
      403,
      "GET",
      "/api/employees",
      null,
      tokens.Receptionist
    );

    await t(
      "Receptionist CANNOT create a room",
      403,
      "POST",
      "/api/rooms",
      {
        room_number: `R${tag}`.slice(0, 10),
        floor: 1,
        room_type: "Standard",
        price_per_night: 1,
        capacity: 1,
      },
      tokens.Receptionist
    );
  } else {
    skip("Receptionist permission tests");
  }

  // Housekeeping
  if (tokens.Housekeeping) {
    await t(
      "Housekeeping CAN see its task list",
      200,
      "GET",
      "/api/housekeeping",
      null,
      tokens.Housekeeping
    );

    await t(
      "Housekeeping CAN see inventory",
      200,
      "GET",
      "/api/inventory",
      null,
      tokens.Housekeeping
    );

    await t(
      "Housekeeping CANNOT see payments",
      403,
      "GET",
      "/api/payments",
      null,
      tokens.Housekeeping
    );

    await t(
      "Housekeeping CANNOT raise an invoice",
      403,
      "POST",
      "/api/invoices/1",
      {},
      tokens.Housekeeping
    );

    await t(
      "Housekeeping CANNOT book a room",
      403,
      "POST",
      "/api/bookings",
      {
        guest_id: 1,
        room_id: 1,
        check_in: "2027-01-01",
        check_out: "2027-01-02",
      },
      tokens.Housekeeping
    );
  } else {
    skip("Housekeeping permission tests");
  }

  // Restaurant
  if (tokens.Restaurant) {
    await t(
      "Restaurant CAN list food orders",
      200,
      "GET",
      "/api/food-orders",
      null,
      tokens.Restaurant
    );

    await t(
      "Restaurant CAN see bookings",
      200,
      "GET",
      "/api/bookings",
      null,
      tokens.Restaurant
    );

    await t(
      "Restaurant CANNOT touch housekeeping tasks",
      403,
      "GET",
      "/api/housekeeping",
      null,
      tokens.Restaurant
    );

    await t(
      "Restaurant CANNOT check a guest in",
      403,
      "POST",
      "/api/bookings/1/check-in",
      null,
      tokens.Restaurant
    );
  } else {
    skip("Restaurant permission tests");
  }

  // Accountant
  if (tokens.Accountant) {
    await t(
      "Accountant CAN list invoices",
      200,
      "GET",
      "/api/invoices",
      null,
      tokens.Accountant
    );

    await t(
      "Accountant CAN list payments",
      200,
      "GET",
      "/api/payments",
      null,
      tokens.Accountant
    );

    await t(
      "Accountant CANNOT check a guest in",
      403,
      "POST",
      "/api/bookings/1/check-in",
      null,
      tokens.Accountant
    );

    await t(
      "Accountant CANNOT edit a room",
      403,
      "PUT",
      "/api/rooms/1",
      { capacity: 4 },
      tokens.Accountant
    );
  } else {
    skip("Accountant permission tests");
  }

  // Manager
  if (tokens.Manager) {
    await t(
      "Manager CAN see staff records",
      200,
      "GET",
      "/api/employees",
      null,
      tokens.Manager
    );

    await t(
      "Manager CAN list users",
      200,
      "GET",
      "/api/auth/users",
      null,
      tokens.Manager
    );

    await t(
      "Manager CANNOT change a user's role",
      403,
      "PUT",
      "/api/auth/users/1",
      { role: "Receptionist" },
      tokens.Manager
    );
  } else {
    skip("Manager permission tests");
  }

  // -------------------------------------------------------
  // Tenant isolation
  console.log("\n--- tenant isolation ---");

  // Create a second hotel through public registration.
  // Public registration creates that hotel's first Admin.
  const secondHotelEmail = `tenantadmin${tag}@hotel.test`;
  const secondHotelPassword = "tenant-password-123";

  await t(
    "register a second hotel",
    201,
    "POST",
    "/api/auth/register",
    {
      hotel_name: `Tenant Test Hotel ${tag}`,
      full_name: "Tenant Test Admin",
      email: secondHotelEmail,
      password: secondHotelPassword,
    }
  );

  const secondLogin = await raw("POST", "/api/auth/login", {
    email: secondHotelEmail,
    password: secondHotelPassword,
  });

  const secondHotelToken = secondLogin.body?.token;

  check(
    "second hotel's Admin can log in",
    Boolean(secondHotelToken),
    secondLogin.body?.message || `HTTP ${secondLogin.status}`
  );

  // Create a guest in the original hotel's tenant.
  const guest = await t(
    "create a guest in the original hotel",
    201,
    "POST",
    "/api/guests",
    {
      full_name: `Tenant Isolation Guest ${tag}`,
      phone: `96${tag}`,
      email: `tenant-guest-${tag}@example.com`,
      id_type: "Aadhaar",
      id_number: `${tag}0000`.slice(0, 12),
    },
    adminToken
  );

  if (secondHotelToken && guest?.guest_id) {
    await t(
      "second hotel cannot read the first hotel's guest",
      404,
      "GET",
      `/api/guests/${guest.guest_id}`,
      null,
      secondHotelToken
    );

    await t(
      "second hotel can list its own guests",
      200,
      "GET",
      "/api/guests",
      null,
      secondHotelToken
    );
  } else {
    skip(
      "cross-tenant guest access tests",
      "second hotel login or original guest creation failed"
    );
  }

  // -------------------------------------------------------
  // Account administration
  console.log("\n--- account administration ---");

  const users = await raw("GET", "/api/auth/users", null, adminToken);

  const receptionist = users.body?.find(
    (u) => u.email === `receptionist${tag}@hotel.test`
  );

  const accountant = users.body?.find(
    (u) => u.email === `accountant${tag}@hotel.test`
  );

  if (receptionist?.user_id) {
    await t(
      "Admin promotes the receptionist to Manager",
      200,
      "PUT",
      `/api/auth/users/${receptionist.user_id}`,
      { role: "Manager" },
      adminToken
    );
  } else {
    skip("Admin promotes receptionist", "receptionist account not found");
  }

  await t(
    "Admin cannot change their OWN role",
    400,
    "PUT",
    `/api/auth/users/${me.user_id}`,
    { role: "Receptionist" },
    adminToken
  );

  await t(
    "the last active Admin cannot be disabled",
    409,
    "PUT",
    `/api/auth/users/${me.user_id}`,
    { status: "Disabled" },
    adminToken
  );

  if (accountant?.user_id && tokens.Accountant) {
    await t(
      "Admin disables the accountant",
      200,
      "PUT",
      `/api/auth/users/${accountant.user_id}`,
      { status: "Disabled" },
      adminToken
    );

    await t(
      "a disabled account's existing token stops working immediately",
      403,
      "GET",
      "/api/invoices",
      null,
      tokens.Accountant
    );

    await t(
      "a disabled account cannot log in",
      403,
      "POST",
      "/api/auth/login",
      {
        email: `accountant${tag}@hotel.test`,
        password: "accountant-password-1",
      }
    );
  } else {
    skip("disable accountant tests", "accountant account not found");
  }

  // -------------------------------------------------------
  // Password change
  console.log("\n--- changing a password ---");

  const hk = {
    email: `housekeeping${tag}@hotel.test`,
    password: "housekeeping-password-1",
  };

  if (tokens.Housekeeping) {
    await t(
      "wrong current password is refused",
      400,
      "POST",
      "/api/auth/change-password",
      {
        current_password: "not-it",
        new_password: "brand-new-password",
      },
      tokens.Housekeeping
    );

    await t(
      "cannot reuse the same password",
      400,
      "POST",
      "/api/auth/change-password",
      {
        current_password: hk.password,
        new_password: hk.password,
      },
      tokens.Housekeeping
    );

    await t(
      "change the password",
      200,
      "POST",
      "/api/auth/change-password",
      {
        current_password: hk.password,
        new_password: "brand-new-password",
      },
      tokens.Housekeeping
    );

    await t(
      "the old password no longer works",
      401,
      "POST",
      "/api/auth/login",
      hk
    );

    await t(
      "the new password works",
      200,
      "POST",
      "/api/auth/login",
      {
        email: hk.email,
        password: "brand-new-password",
      }
    );
  } else {
    skip("password change tests", "Housekeeping account could not log in");
  }

  console.log(`\n${"=".repeat(46)}`);
  console.log(`PASSED: ${passed}   FAILED: ${failed}`);
}

main()
  .catch((err) => {
    failed += 1;
    console.error("\nTest suite could not complete:", err.message);
  })
  .finally(() => {
    console.log(`\nFINAL: ${passed} passed, ${failed} failed`);
    if (failed > 0) {
      process.exitCode = 1;
    }
  });