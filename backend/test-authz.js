/**
 * §21 AUTHORIZATION AUDIT - every protected endpoint against every role.
 *
 *   node test-authz.js
 *
 * The frontend hides buttons a role cannot use. That is a convenience, not
 * security: anyone can open devtools, or curl the API directly. This file
 * checks the only thing that actually stops them - the server.
 *
 * It is a TABLE rather than a list of hand-written cases, so adding an
 * endpoint means adding a row, and forgetting to think about who may call it
 * becomes impossible.
 *
 * Reading a row:
 *   allow: [...] these roles must get through (any 2xx/4xx except 401/403)
 *   everyone else must get 403.
 *   Admin must get through every endpoint.
 */

import { BASE, signIn } from "./test-helpers.js";

const ROLES = [
  "Manager",
  "Receptionist",
  "Housekeeping",
  "Restaurant",
  "Accountant",
];

let passed = 0;
let failed = 0;

const tag = Date.now().toString().slice(-6);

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
      body: { message: err.message },
    };
  }
}

function check(name, condition, detail = "") {
  if (condition) {
    passed += 1;
  } else {
    failed += 1;
    console.log(`FAIL  ${name}  ${detail}`);
  }
}

function skip(name, reason) {
  console.log(`SKIP  ${name} (${reason})`);
}

/**
 * A valid token should not be rejected as unauthenticated.
 * Invalid requests such as missing records or malformed bodies are acceptable:
 * this audit checks authorization gates, not business validation.
 */
function reachedAuthorizationGate(status) {
  return (
    status >= 200 &&
    status < 500 &&
    status !== 401 &&
    status !== 403
  );
}

async function main() {
  console.log(`Testing ${BASE}\n`);

  const adminToken = await signIn();

  if (!adminToken) {
    throw new Error("Could not sign in as the test Admin.");
  }

  // -------------------------------------------------------
  // One live account per role
  console.log("--- creating role accounts ---");

  const tokens = {};

  for (const role of ROLES) {
    const email = `authz-${role.toLowerCase()}-${tag}@hotel.test`;
    const password = `authz-${role.toLowerCase()}-pass-1`;

    const created = await raw(
      "POST",
      "/api/auth/register",
      {
        full_name: `Authz ${role}`,
        email,
        password,
        role,
      },
      adminToken
    );

    if (created.status !== 201) {
      throw new Error(
        `Could not create ${role}: HTTP ${created.status} - ` +
        `${created.body?.message || "unknown error"}`
      );
    }

    const login = await raw("POST", "/api/auth/login", {
      email,
      password,
    });

    tokens[role] = login.body?.token;

    if (!tokens[role]) {
      throw new Error(
        `Could not sign in as ${role}: HTTP ${login.status}`
      );
    }

    console.log(`PASS  created and signed in as ${role}`);
  }

  /**
   * THE MATRIX.
   *
   * Bodies are deliberately minimal or invalid. We are testing the GATE, not
   * the handler: a role that is allowed through may get a 400 or 404, and
   * that still proves authorization let it past.
   *
   * A valid authenticated request returning 401 or 403 is not considered
   * successful access.
   */
  const MATRIX = [
    // --- guests ---------------------------------------------------------
    ["GET", "/api/guests", null, ["Manager", "Receptionist", "Accountant"]],
    ["POST", "/api/guests", { full_name: "Authz Probe", phone: `98${tag}05`.slice(0, 10), id_type: "Aadhaar", id_number: `${tag}0500000`.slice(0, 12) }, ["Manager", "Receptionist"]],
    ["GET", "/api/guests/1", null, ["Manager", "Receptionist", "Accountant"]],
    ["PUT", "/api/guests/1", { address: "probe" }, ["Manager", "Receptionist"]],
    ["GET", "/api/guests/1/history", null, ["Manager", "Receptionist", "Accountant"]],
    ["GET", "/api/guests/1/overview", null, ["Manager", "Receptionist", "Accountant"]],
    ["DELETE", "/api/guests/999999", null, ["Manager"]],

    // --- rooms ----------------------------------------------------------
    ["GET", "/api/rooms", null, ROLES],
    ["GET", "/api/rooms/stats", null, ROLES],
    ["GET", "/api/rooms/available?check_in=2027-01-01&check_out=2027-01-02", null, ROLES],
    ["POST", "/api/rooms", { room_number: `Z${tag}`.slice(0, 10), floor: 9, room_type: "Standard", price_per_night: 1, capacity: 1 }, ["Manager"]],
    ["PUT", "/api/rooms/1", { capacity: 2 }, ["Manager"]],
    ["PATCH", "/api/rooms/1/status", { status: "Cleaning" }, ["Manager", "Receptionist", "Housekeeping"]],
    ["DELETE", "/api/rooms/999999", null, ["Manager"]],

    // --- bookings -------------------------------------------------------
    ["GET", "/api/bookings", null, ["Manager", "Receptionist", "Accountant", "Restaurant"]],
    ["GET", "/api/bookings/today", null, ["Manager", "Receptionist", "Accountant", "Restaurant"]],
    ["GET", "/api/bookings/calendar?from=2030-01-01&to=2030-01-05", null, ["Manager", "Receptionist", "Accountant", "Restaurant"]],
    ["GET", "/api/bookings/occupancy?date=2030-01-01&room_type=Deluxe", null, ["Manager", "Receptionist", "Accountant", "Restaurant"]],
    ["GET", "/api/bookings/1", null, ["Manager", "Receptionist", "Accountant", "Restaurant"]],
    ["POST", "/api/bookings", { guest_id: 1, room_id: 1, check_in: "2027-06-01", check_out: "2027-06-02" }, ["Manager", "Receptionist"]],
    ["PUT", "/api/bookings/1", { adults: 1 }, ["Manager", "Receptionist"]],
    ["POST", "/api/bookings/1/check-in", null, ["Manager", "Receptionist"]],
    ["POST", "/api/bookings/1/check-out", null, ["Manager", "Receptionist"]],
    ["POST", "/api/bookings/1/cancel", null, ["Manager", "Receptionist"]],

    // --- money ----------------------------------------------------------
    ["GET", "/api/payments", null, ["Manager", "Accountant", "Receptionist"]],
    ["GET", "/api/payments/balance/1", null, ["Manager", "Accountant", "Receptionist"]],
    ["POST", "/api/payments", { booking_id: 1, amount: 1, payment_method: "Cash" }, ["Manager", "Accountant", "Receptionist"]],
    ["PATCH", "/api/payments/1/status", { payment_status: "Refunded", reason: "probe" }, ["Manager", "Accountant"]],
    ["GET", "/api/invoices", null, ["Manager", "Accountant", "Receptionist"]],
    ["GET", "/api/invoices/preview/1", null, ["Manager", "Accountant", "Receptionist"]],
    ["GET", "/api/invoices/1", null, ["Manager", "Accountant", "Receptionist"]],
    ["POST", "/api/invoices/1", {}, ["Manager", "Accountant", "Receptionist"]],

    // --- restaurant -----------------------------------------------------
    ["GET", "/api/food-orders", null, ["Manager", "Restaurant", "Receptionist", "Accountant"]],
    ["GET", "/api/food-orders/1", null, ["Manager", "Restaurant", "Receptionist", "Accountant"]],
    ["POST", "/api/food-orders", { booking_id: 1, items: [{ menu_item_id: 1, quantity: 1 }] }, ["Manager", "Restaurant", "Receptionist"]],

    // --- menu -----------------------------------------------------------
    ["GET", "/api/menu/categories", null, ["Manager", "Restaurant", "Receptionist", "Accountant"]],
    ["GET", "/api/menu/categories/1", null, ["Manager", "Restaurant", "Receptionist", "Accountant"]],
    ["POST", "/api/menu/categories", { name: `AZ ${tag}` }, ["Manager", "Restaurant"]],
    ["PUT", "/api/menu/categories/1", { display_order: 1 }, ["Manager", "Restaurant"]],
    ["PATCH", "/api/menu/categories/1/status", { is_active: true }, ["Manager", "Restaurant"]],
    ["GET", "/api/menu/items", null, ["Manager", "Restaurant", "Receptionist", "Accountant"]],
    ["GET", "/api/menu/items/1", null, ["Manager", "Restaurant", "Receptionist", "Accountant"]],
    ["POST", "/api/menu/items", { category_id: 1, name: `AZ ${tag}`, price: 10 }, ["Manager", "Restaurant"]],
    ["PUT", "/api/menu/items/1", { price: 11 }, ["Manager", "Restaurant"]],
    ["PATCH", "/api/menu/items/1/availability", { is_available: true }, ["Manager", "Restaurant"]],
    ["PATCH", "/api/menu/items/1/status", { is_active: true }, ["Manager", "Restaurant"]],
    ["PATCH", "/api/food-orders/1/status", { status: "Preparing" }, ["Manager", "Restaurant"]],

    // --- housekeeping ---------------------------------------------------
    ["GET", "/api/housekeeping", null, ["Manager", "Housekeeping", "Receptionist"]],
    ["GET", "/api/housekeeping/1", null, ["Manager", "Housekeeping", "Receptionist"]],
    ["POST", "/api/housekeeping", { room_id: 1 }, ["Manager", "Housekeeping", "Receptionist"]],
    ["PUT", "/api/housekeeping/1", { remarks: "probe" }, ["Manager", "Housekeeping"]],
    ["DELETE", "/api/housekeeping/999999", null, ["Manager"]],

    // --- inventory ------------------------------------------------------
    ["GET", "/api/inventory", null, ["Manager", "Housekeeping", "Restaurant", "Accountant"]],
    ["GET", "/api/inventory/low-stock", null, ["Manager", "Housekeeping", "Restaurant", "Accountant"]],
    ["GET", "/api/inventory/1", null, ["Manager", "Housekeeping", "Restaurant", "Accountant"]],
    ["GET", "/api/inventory/1/movements", null, ["Manager", "Housekeeping", "Restaurant", "Accountant"]],
    ["POST", "/api/inventory", { item_name: `probe-${tag}`, unit: "pieces" }, ["Manager", "Housekeeping"]],
    ["PUT", "/api/inventory/1", { supplier: "probe" }, ["Manager", "Housekeeping"]],
    ["PATCH", "/api/inventory/1/adjust", { change: 1, reason: "authz probe" }, ["Manager", "Housekeeping", "Restaurant"]],
    ["DELETE", "/api/inventory/999999", null, ["Manager"]],
    ["GET", "/api/inventory/units", null, ["Manager", "Housekeeping", "Restaurant", "Accountant"]],
    ["POST", "/api/inventory/units", { unit_name: `probe-unit-${tag}` }, ["Manager"]],

    // --- maintenance ----------------------------------------------------
    ["GET", "/api/maintenance", null, ROLES],
    ["GET", "/api/maintenance/1", null, ROLES],
    ["POST", "/api/maintenance", { room_id: 1, problem: "authz probe" }, ROLES],
    ["PUT", "/api/maintenance/1", { remarks: "probe" }, ["Manager", "Housekeeping"]],
    ["DELETE", "/api/maintenance/999999", null, ["Manager"]],

    // --- staff and accounts ---------------------------------------------
    ["GET", "/api/employees", null, ["Manager"]],
    ["POST", "/api/employees", { full_name: "probe", phone: "9800000001", department: "Reception", role: "Desk", joining_date: "2026-01-01" }, ["Manager"]],
    ["GET", "/api/employees/1", null, ["Manager"]],
    ["PUT", "/api/employees/1", { role: "probe" }, ["Manager"]],
    ["DELETE", "/api/employees/999999", null, []], // Admin only
    ["GET", "/api/auth/users", null, ["Manager"]],
    ["GET", "/api/auth/users/1", null, ["Manager"]],

    // --- reports --------------------------------------------------------
    ["GET", "/api/reports/summary?from=2030-01-01&to=2030-02-01", null, ["Manager", "Accountant"]],
    ["GET", "/api/reports/revenue?from=2030-01-01&to=2030-02-01&granularity=day", null, ["Manager", "Accountant"]],
    ["GET", "/api/reports/rooms?from=2030-01-01&to=2030-02-01", null, ["Manager", "Accountant"]],
    ["GET", "/api/reports/restaurant?from=2030-01-01&to=2030-02-01", null, ["Manager", "Accountant"]],
    ["GET", "/api/reports/payments?from=2030-01-01&to=2030-02-01", null, ["Manager", "Accountant"]],
    ["PUT", "/api/auth/users/1", { full_name: "probe" }, []], // Admin only
  ];

  console.log(
    `\n${MATRIX.length} endpoints x ${ROLES.length} roles = ` +
    `${MATRIX.length * ROLES.length} role checks, plus Admin checks\n`
  );

  const denied = [];
  const leaked = [];

  // -------------------------------------------------------
  // Role matrix + Admin assertion
  for (const [method, path, body, allow] of MATRIX) {
    for (const role of ROLES) {
      const { status } = await raw(method, path, body, tokens[role]);

      const shouldPass = allow.includes(role);
      const didPass = reachedAuthorizationGate(status);

      if (shouldPass && !didPass) {
        denied.push(`${role} blocked from ${method} ${path} (${status})`);
      }

      if (!shouldPass && status !== 403) {
        leaked.push(`${role} reached ${method} ${path} (${status})`);
      }

      check(
        `${role} ${method} ${path}`,
        shouldPass ? didPass : status === 403,
        `expected ${shouldPass ? "allowed" : "403"}, got ${status}`
      );
    }

    const { status: adminStatus } = await raw(
      method,
      path,
      body,
      adminToken
    );

    check(
      `Admin ${method} ${path}`,
      reachedAuthorizationGate(adminStatus),
      `Admin expected access, got ${adminStatus}`
    );
  }

  // -------------------------------------------------------
  // Unauthenticated access
  console.log("\n--- with no token at all ---");

  let closed = true;

  for (const [method, path, body] of MATRIX) {
    const { status } = await raw(method, path, body, null);

    if (status !== 401) {
      closed = false;
      console.log(
        `FAIL  ${method} ${path} answered ${status} without a token`
      );
    }
  }

  check("every endpoint requires a token", closed);

  // -------------------------------------------------------
  // Tenant isolation
  console.log("\n--- tenant isolation ---");

  const secondHotelEmail = `authz-tenant-${tag}@hotel.test`;
  const secondHotelPassword = "tenant-password-123";

  const registration = await raw("POST", "/api/auth/register", {
    hotel_name: `Authz Tenant Hotel ${tag}`,
    full_name: "Authz Tenant Admin",
    email: secondHotelEmail,
    password: secondHotelPassword,
  });

  if (registration.status !== 201) {
    throw new Error(
      `Second hotel registration failed: HTTP ${registration.status} - ` +
      `${registration.body?.message || "unknown error"}`
    );
  }

  const secondLogin = await raw("POST", "/api/auth/login", {
    email: secondHotelEmail,
    password: secondHotelPassword,
  });

  const secondHotelToken = secondLogin.body?.token;

  if (!secondHotelToken) {
    throw new Error(
      `Second hotel login failed: HTTP ${secondLogin.status}`
    );
  }

  const guest = await raw(
    "POST",
    "/api/guests",
    {
      full_name: `Authz Tenant Guest ${tag}`,
      phone: `97${tag}05`.slice(0, 10),
      email: `authz-guest-${tag}@example.com`,
      id_type: "Aadhaar",
      id_number: `${tag}0700000`.slice(0, 12),
    },
    adminToken
  );

  if (guest.status !== 201 || !guest.body?.guest_id) {
    throw new Error(
      `Could not create original hotel's test guest: HTTP ${guest.status}`
    );
  }

  const crossTenantRead = await raw(
    "GET",
    `/api/guests/${guest.body.guest_id}`,
    null,
    secondHotelToken
  );


  const crossTenantUpdate = await raw(
    "PUT",
    `/api/guests/${guest.body.guest_id}`,
    { full_name: "HACKED BY ANOTHER HOTEL" },
    secondHotelToken
  );

  check(
    "another hotel's Admin cannot update this hotel's guest",
    crossTenantUpdate.status === 404,
    `expected 404, got ${crossTenantUpdate.status}`
  );

  const crossTenantDelete = await raw(
    "DELETE",
    `/api/guests/${guest.body.guest_id}`,
    null,
    secondHotelToken
  );

  check(
    "another hotel's Admin cannot delete this hotel's guest",
    crossTenantDelete.status === 404,
    `expected 404, got ${crossTenantDelete.status}`
  );

  const originalGuest = await raw(
    "GET",
    `/api/guests/${guest.body.guest_id}`,
    null,
    adminToken
  );

  check(
    "original hotel's guest remains unchanged",
    originalGuest.status === 200 &&
    originalGuest.body?.full_name === `Authz Tenant Guest ${tag}`,
    `expected original guest, got HTTP ${originalGuest.status}`
  );


  check(
    "another hotel's Admin cannot read this hotel's guest",
    crossTenantRead.status === 404,
    `expected 404, got ${crossTenantRead.status}`
  );

  const ownTenantList = await raw(
    "GET",
    "/api/guests",
    null,
    secondHotelToken
  );

  check(
    "second hotel's Admin can access its own guest list",
    reachedAuthorizationGate(ownTenantList.status),
    `expected access, got ${ownTenantList.status}`
  );

  // -------------------------------------------------------
  // Summary
  console.log(`\n${"=".repeat(52)}`);

  if (leaked.length) {
    console.log(`\nPRIVILEGE ESCALATION (${leaked.length}):`);
    leaked.forEach((line) => console.log(`  ${line}`));
  }

  if (denied.length) {
    console.log(`\nOVER-RESTRICTED (${denied.length}):`);
    denied.forEach((line) => console.log(`  ${line}`));
  }

  console.log(`\nPASSED: ${passed}   FAILED: ${failed}`);
}

main()
  .catch((err) => {
    failed += 1;
    console.error("\nAuthorization audit could not complete:", err.message);
  })
  .finally(() => {
    console.log(`\nFINAL: ${passed} passed, ${failed} failed`);

    if (failed > 0) {
      process.exitCode = 1;
    }
  });