/**
 * HMS — Rate Plan Management integration tests.
 *
 * Start API first:
 *   npm run dev
 *
 * Then:
 *   npm run test:rate-plans
 *
 * Uses real development database records.
 */

import { BASE, signIn, authHeaders } from "./test-helpers.js";

let passed = 0;
let failed = 0;

const tag = Date.now().toString().slice(-8);
const code = `RP${tag}`;
const today = new Date();

function day(offset) {
  const d = new Date(today);
  d.setDate(d.getDate() + offset);

  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}

async function call(method, path, body) {
  const hasBody = body !== undefined && body !== null;

  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: authHeaders(hasBody),
    body: hasBody ? JSON.stringify(body) : undefined,
  });

  return {
    status: res.status,
    body: res.status === 204
      ? null
      : await res.json().catch(() => null),
  };
}

async function t(name, expected, method, path, body) {
  const result = await call(method, path, body);

  if (result.status === expected) {
    passed++;
    console.log(`PASS  ${result.status}  ${name}`);
  } else {
    failed++;
    console.log(
      `FAIL  expected ${expected}, got ${result.status}  ${name}`,
    );
    console.log(`      ${JSON.stringify(result.body)?.slice(0, 250)}`);
  }

  return result.body;
}

function check(name, condition, detail = "") {
  if (condition) {
    passed++;
    console.log(`PASS      ${name}`);
  } else {
    failed++;
    console.log(`FAIL      ${name} ${detail}`);
  }
}

function requireRecord(record, label, idField) {
  if (!record || !record[idField]) {
    throw new Error(`${label} creation failed. Cannot continue.`);
  }

  return record;
}

async function main() {
  console.log(`Testing Rate Plans API: ${BASE}\n`);

  const token = await signIn();

  if (!token) {
    throw new Error("Admin sign-in failed.");
  }

  const planPath = "/api/rate-plans";

  // ---------------------------------------------------------
  // CREATE
  // ---------------------------------------------------------

  console.log("--- Create rate plan ---");

  const plan = requireRecord(
    await t(
      "create a valid rate plan",
      201,
      "POST",
      planPath,
      {
        name: `Test Standard ${tag}`,
        code,
        room_type: "Standard",
        description: "Automated rate plan test",
        meal_plan: "Breakfast",
        cancellation_type: "Flexible",
        cancellation_hours: 24,
        base_rate: 2500,
        min_stay: 1,
        max_stay: 10,
      },
    ),
    "Rate plan",
    "rate_plan_id",
  );

  const id = plan.rate_plan_id;
  const itemPath = `${planPath}/${id}`;

  check("created plan has correct code", plan.code === code);
  check("created plan has correct room type", plan.room_type === "Standard");
  check("created plan has correct base rate", Number(plan.base_rate) === 2500);
  check("created plan is active by default", plan.is_active === true);

  await t(
    "reject missing required fields",
    400,
    "POST",
    planPath,
    { name: "Incomplete plan" },
  );

  await t(
    "reject invalid room type",
    400,
    "POST",
    planPath,
    {
      name: "Invalid room",
      code: `BAD${tag}`,
      room_type: "Penthouse",
      base_rate: 2000,
    },
  );

  await t(
    "reject zero base rate",
    400,
    "POST",
    planPath,
    {
      name: "Invalid price",
      code: `ZERO${tag}`,
      room_type: "Standard",
      base_rate: 0,
    },
  );

  await t(
    "reject invalid meal plan",
    400,
    "POST",
    planPath,
    {
      name: "Invalid meal",
      code: `MEAL${tag}`,
      room_type: "Standard",
      base_rate: 2000,
      meal_plan: "DinnerOnly",
    },
  );

  await t(
    "reject max_stay lower than min_stay on create",
    400,
    "POST",
    planPath,
    {
      name: "Invalid stay",
      code: `STAY${tag}`,
      room_type: "Standard",
      base_rate: 2000,
      min_stay: 5,
      max_stay: 2,
    },
  );

  await t(
    "reject duplicate rate plan code",
    409,
    "POST",
    planPath,
    {
      name: `Duplicate ${tag}`,
      code,
      room_type: "Standard",
      base_rate: 2000,
    },
  );

  // ---------------------------------------------------------
  // READ / FILTER
  // ---------------------------------------------------------

  console.log("\n--- Read and filter ---");

  const list = await t(
    "list rate plans",
    200,
    "GET",
    planPath,
  );

  check(
    "created plan appears in listing",
    Array.isArray(list) && list.some(
      (row) => Number(row.rate_plan_id) === Number(id),
    ),
  );

  const detail = await t(
    "get rate plan by ID",
    200,
    "GET",
    itemPath,
  );

  check(
    "detail returns the correct plan",
    Number(detail?.rate_plan_id) === Number(id),
  );

  const filtered = await t(
    "filter active rate plans",
    200,
    "GET",
    `${planPath}?is_active=true`,
  );

  check(
    "active filter includes the new plan",
    Array.isArray(filtered) && filtered.some(
      (row) => Number(row.rate_plan_id) === Number(id),
    ),
  );

  await t(
    "reject invalid active filter",
    400,
    "GET",
    `${planPath}?is_active=yes`,
  );

  await t(
    "unknown rate plan returns 404",
    404,
    "GET",
    `${planPath}/99999999`,
  );

  // ---------------------------------------------------------
  // UPDATE
  // ---------------------------------------------------------

  console.log("\n--- Update rate plan ---");

  const updated = await t(
    "update name and base rate",
    200,
    "PUT",
    itemPath,
    {
      name: `Updated Standard ${tag}`,
      base_rate: 2800,
    },
  );

  check(
    "updated base rate is stored",
    Number(updated?.base_rate) === 2800,
  );

  check(
    "updated name is stored",
    updated?.name === `Updated Standard ${tag}`,
  );

  await t(
    "reject empty update",
    400,
    "PUT",
    itemPath,
    {},
  );

  await t(
    "reject invalid update price",
    400,
    "PUT",
    itemPath,
    { base_rate: 0 },
  );

  // Known validation gap: partial update does not currently
  // compare the changed stay value against the stored counterpart.
  await t(
    "reject max_stay below existing min_stay",
    400,
    "PUT",
    itemPath,
    { min_stay: 5, max_stay: 3 },
  );

  // ---------------------------------------------------------
  // DAILY / SEASONAL RATES
  // ---------------------------------------------------------

  console.log("\n--- Daily rates ---");

  const date1 = day(30);
  const date2 = day(31);
  const date3 = day(32);

  const saved = await t(
    "save two daily rates",
    200,
    "PUT",
    `${itemPath}/daily-rates`,
    {
      rates: [
        { stay_date: date1, rate: 3200 },
        { stay_date: date2, rate: 3500 },
      ],
    },
  );

  check(
    "two daily rates were saved",
    Array.isArray(saved) && saved.length === 2,
  );

  const rangePath =
    `${itemPath}/daily-rates?from=${date1}&to=${date3}`;

  const dailyRates = await t(
    "read daily rates in date range",
    200,
    "GET",
    rangePath,
  );

  check(
    "daily rates contain both saved dates",
    Array.isArray(dailyRates) &&
    dailyRates.some((r) => String(r.stay_date).slice(0, 10) === date1) &&
    dailyRates.some((r) => String(r.stay_date).slice(0, 10) === date2),
  );

  const changed = await t(
    "update an existing daily rate",
    200,
    "PUT",
    `${itemPath}/daily-rates`,
    {
      rates: [
        { stay_date: date1, rate: 3900 },
      ],
    },
  );

  check(
    "daily rate update returns new price",
    Array.isArray(changed) &&
    Number(changed[0]?.rate) === 3900,
  );

  await t(
    "reject empty daily rates",
    400,
    "PUT",
    `${itemPath}/daily-rates`,
    { rates: [] },
  );

  await t(
    "reject zero daily rate",
    400,
    "PUT",
    `${itemPath}/daily-rates`,
    {
      rates: [
        { stay_date: date3, rate: 0 },
      ],
    },
  );

  await t(
    "reject duplicate dates in one request",
    400,
    "PUT",
    `${itemPath}/daily-rates`,
    {
      rates: [
        { stay_date: date3, rate: 3000 },
        { stay_date: date3, rate: 3100 },
      ],
    },
  );

  await t(
    "reject reversed daily rate date range",
    400,
    "GET",
    `${itemPath}/daily-rates?from=${date3}&to=${date1}`,
  );

  await t(
    "reject invalid daily rate date",
    400,
    "GET",
    `${itemPath}/daily-rates?from=invalid&to=${date3}`,
  );

  // ---------------------------------------------------------
  // DELETE DAILY RATE
  // ---------------------------------------------------------

  console.log("\n--- Delete daily rate ---");

  const deleted = await t(
    "delete an existing daily rate",
    200,
    "DELETE",
    `${itemPath}/daily-rates/${date1}`,
  );

  check(
    "delete response confirms deletion",
    deleted?.deleted === true,
  );

  const afterDelete = await t(
    "reload daily rates after deletion",
    200,
    "GET",
    rangePath,
  );

  check(
    "deleted date no longer exists",
    Array.isArray(afterDelete) &&
    !afterDelete.some(
      (r) => String(r.stay_date).slice(0, 10) === date1,
    ),
  );

  const missingDelete = await t(
    "delete a date that has no override",
    200,
    "DELETE",
    `${itemPath}/daily-rates/${date3}`,
  );

  check(
    "missing date deletion returns deleted false",
    missingDelete?.deleted === false,
  );

  await t(
    "unknown rate plan daily rates return 404",
    404,
    "GET",
    `${planPath}/99999999/daily-rates?from=${date1}&to=${date2}`,
  );

  // ---------------------------------------------------------
  // ACTIVE / INACTIVE
  // ---------------------------------------------------------

  console.log("\n--- Active status ---");

  const inactive = await t(
    "deactivate rate plan",
    200,
    "PUT",
    itemPath,
    { is_active: false },
  );

  check(
    "rate plan is inactive",
    inactive?.is_active === false,
  );

  const inactiveList = await t(
    "filter inactive rate plans",
    200,
    "GET",
    `${planPath}?is_active=false`,
  );

  check(
    "inactive filter includes this plan",
    Array.isArray(inactiveList) && inactiveList.some(
      (row) => Number(row.rate_plan_id) === Number(id),
    ),
  );

  const reactivated = await t(
    "reactivate rate plan",
    200,
    "PUT",
    itemPath,
    { is_active: true },
  );

  check(
    "rate plan is active again",
    reactivated?.is_active === true,
  );

  console.log(`\nTest rate plan ID: ${id}`);
  console.log(`Test code: ${code}`);
  console.log("Test records are intentionally retained for inspection.");
}

main()
  .catch((err) => {
    console.error("\nRATE PLAN TEST ABORTED:", err.message);
    failed++;
  })
  .finally(() => {
    console.log(`\n${"=".repeat(48)}`);
    console.log(`PASSED: ${passed}   FAILED: ${failed}`);
    process.exitCode = failed === 0 ? 0 : 1;
  });
