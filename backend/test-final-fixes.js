
/**
 * Final fix pass - one block per confirmed issue.
 *
 *   node test-final-fixes.js
 *
 * API must be running on :5000.
 *
 * 1. Housekeeping: InProgress/Completed always require an assigned employee.
 * 2. Restaurant: inventory view + stock adjustment only.
 * 3. Guest 360: invoice history includes only the food orders belonging
 *    to that invoice, exactly once, without changing invoice totals.
 * 4. Duplicate guests: refusal identifies PHONE, ID, or both.
 */

import { BASE, signIn } from "./test-helpers.js";
import { pool } from "./src/config/db.js";

let passed = 0;
let failed = 0;

const tag = Date.now().toString().slice(-6);

let admin;

async function raw(method, path, body, token = admin) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body !== undefined && body !== null
        ? { "Content-Type": "application/json" }
        : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body:
      body !== undefined && body !== null
        ? JSON.stringify(body)
        : undefined,
  });

  return {
    status: res.status,
    body:
      res.status === 204
        ? null
        : await res.json().catch(() => null),
  };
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
      `      ${JSON.stringify(payload)?.slice(0, 300)}`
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

/**
 * Setup helper:
 * A fixture failure should stop the suite instead of allowing undefined IDs
 * to cause dozens of unrelated test failures.
 */
async function fixture(name, method, path, body, expected = 201) {
  const { status, body: payload } = await raw(method, path, body);

  if (status !== expected) {
    throw new Error(
      `Fixture failed: ${name}. Expected ${expected}, got ${status}. ` +
      JSON.stringify(payload)
    );
  }

  if (!payload || typeof payload !== "object") {
    throw new Error(`Fixture returned no usable data: ${name}`);
  }

  return payload;
}

function requireId(value, field, description) {
  if (!value?.[field]) {
    throw new Error(
      `${description} did not return ${field}: ${JSON.stringify(value)}`
    );
  }

  return value[field];
}

/**
 * Use the database's date instead of the machine's UTC date.
 * Booking validation uses PostgreSQL CURRENT_DATE.
 */
function makeDayHelper(databaseDate) {
  return (offset) => {
    const date = new Date(`${databaseDate}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  };
}

async function tokenFor(role) {
  const email = `final-${role.toLowerCase()}-${tag}@hotel.test`;
  const password = `final-${role.toLowerCase()}-pass-1`;

  const registration = await raw(
    "POST",
    "/api/auth/register",
    {
      full_name: `Final ${role}`,
      email,
      password,
      role,
    }
  );

  if (![200, 201].includes(registration.status)) {
    throw new Error(
      `Could not register ${role}: ${JSON.stringify(registration.body)}`
    );
  }

  const login = await raw(
    "POST",
    "/api/auth/login",
    { email, password },
    null
  );

  if (!login.body?.token) {
    throw new Error(
      `Could not sign in as ${role}: ${JSON.stringify(login.body)}`
    );
  }

  return login.body.token;
}

async function main() {
  console.log(`Testing ${BASE}\n`);

  admin = await signIn();

  const dateResult = await pool.query(
    "SELECT CURRENT_DATE::text AS today"
  );

  const today = dateResult.rows[0]?.today;

  if (!today) {
    throw new Error("Could not read PostgreSQL CURRENT_DATE.");
  }

  const day = makeDayHelper(today);

  console.log(`Database date: ${today}`);

  // ========================================================================
  // 1. HOUSEKEEPING
  // ========================================================================

  console.log(
    "\n--- 1  housekeeping: no InProgress/Completed without an assignee ---"
  );

  const hkRoom = await fixture(
    "housekeeping room",
    "POST",
    "/api/rooms",
    {
      room_number: `H${tag}`.slice(0, 10),
      floor: 2,
      room_type: "Standard",
      price_per_night: 900,
      capacity: 2,
    }
  );

  const hkRoomId = requireId(hkRoom, "room_id", "Housekeeping room");

  const cleaner = await fixture(
    "cleaner employee",
    "POST",
    "/api/employees",
    {
      full_name: `Final Cleaner ${tag}`,
      phone: `93${tag}00`.slice(0, 10),
      department: "Housekeeping",
      role: "Cleaner",
      joining_date: "2026-01-01",
      salary: 15000,
    }
  );

  const cleanerId = requireId(
    cleaner,
    "employee_id",
    "Cleaner employee"
  );

  const housekeeper = await tokenFor("Housekeeping");

  // Creating a live task without an employee must fail.
  await t(
    "create as Completed with no employee is refused",
    400,
    "POST",
    "/api/housekeeping",
    { room_id: hkRoomId, status: "Completed" }
  );

  await t(
    "create as InProgress with no employee is refused",
    400,
    "POST",
    "/api/housekeeping",
    { room_id: hkRoomId, status: "InProgress" }
  );

  await t(
    "same restriction applies to Housekeeping role",
    400,
    "POST",
    "/api/housekeeping",
    { room_id: hkRoomId, status: "Completed" },
    housekeeper
  );

  const orphansResult = await raw(
    "GET",
    `/api/housekeeping?room_id=${hkRoomId}`
  );

  const orphans = Array.isArray(orphansResult.body)
    ? orphansResult.body
    : [];

  check(
    "no unassigned InProgress/Completed task was written",
    !orphans.some(
      (task) =>
        ["InProgress", "Completed"].includes(task.status) &&
        !task.employee_id
    ),
    JSON.stringify(orphans)
  );

  const withEmp = await t(
    "create InProgress WITH an employee works",
    201,
    "POST",
    "/api/housekeeping",
    {
      room_id: hkRoomId,
      status: "InProgress",
      employee_id: cleanerId,
    }
  );

  check(
    "InProgress task was created",
    Boolean(withEmp?.housekeeping_id),
    JSON.stringify(withEmp)
  );

  const pending = await t(
    "create Pending without an employee is allowed",
    201,
    "POST",
    "/api/housekeeping",
    { room_id: hkRoomId }
  );

  check(
    "Pending task was created",
    Boolean(pending?.housekeeping_id),
    JSON.stringify(pending)
  );

  if (!pending?.housekeeping_id || !withEmp?.housekeeping_id) {
    throw new Error("Housekeeping test setup failed: missing task ID.");
  }

  const pendingId = pending.housekeeping_id;
  const assignedTaskId = withEmp.housekeeping_id;

  await t(
    "Pending -> InProgress without employee is refused",
    400,
    "PUT",
    `/api/housekeeping/${pendingId}`,
    { status: "InProgress" }
  );

  await t(
    "Pending -> Completed without employee is refused",
    400,
    "PUT",
    `/api/housekeeping/${pendingId}`,
    { status: "Completed" }
  );

  await t(
    "Pending -> InProgress with explicit null employee is refused",
    400,
    "PUT",
    `/api/housekeeping/${pendingId}`,
    { status: "InProgress", employee_id: null }
  );

  await t(
    "assign + start in one request works",
    200,
    "PUT",
    `/api/housekeeping/${pendingId}`,
    {
      status: "InProgress",
      employee_id: cleanerId,
    }
  );

  // Unassigning an already-live task must also be rejected.
  await t(
    "un-assigning an InProgress task is refused",
    400,
    "PUT",
    `/api/housekeeping/${pendingId}`,
    { employee_id: null }
  );

  const still = (
    await raw("GET", `/api/housekeeping/${pendingId}`)
  ).body;

  check(
    "InProgress task kept its employee",
    String(still?.employee_id) === String(cleanerId),
    JSON.stringify(still)
  );

  await t(
    "remarks-only edit on assigned task works",
    200,
    "PUT",
    `/api/housekeeping/${pendingId}`,
    { remarks: "towels restocked" }
  );

  await t(
    "completing an assigned task works",
    200,
    "PUT",
    `/api/housekeeping/${pendingId}`,
    { status: "Completed" }
  );

  await t(
    "un-assigning a Completed task is refused",
    400,
    "PUT",
    `/api/housekeeping/${assignedTaskId}`,
    {
      status: "Completed",
      employee_id: null,
    }
  );

  const unassignOk = await t(
    "assigned Pending task setup",
    201,
    "POST",
    "/api/housekeeping",
    {
      room_id: hkRoomId,
      employee_id: cleanerId,
    }
  );

  check(
    "assigned Pending task was created",
    Boolean(unassignOk?.housekeeping_id),
    JSON.stringify(unassignOk)
  );

  if (!unassignOk?.housekeeping_id) {
    throw new Error("Could not create Pending housekeeping task.");
  }

  await t(
    "un-assigning a Pending task is allowed",
    200,
    "PUT",
    `/api/housekeeping/${unassignOk.housekeeping_id}`,
    { employee_id: null }
  );

  // ========================================================================
  // 2. RESTAURANT + INVENTORY PERMISSIONS
  // ========================================================================

  console.log(
    "\n--- 2  Restaurant: inventory view + adjust only ---"
  );

  const restaurant = await tokenFor("Restaurant");

  const invItem = await fixture(
    "inventory item",
    "POST",
    "/api/inventory",
    {
      item_name: `Final Rice ${tag}`,
      unit: "pieces",
      quantity: 20,
      minimum_stock: 5,
    }
  );

  const itemId = requireId(invItem, "item_id", "Inventory item");

  await t(
    "Restaurant can list inventory",
    200,
    "GET",
    "/api/inventory",
    null,
    restaurant
  );

  await t(
    "Restaurant can view one item",
    200,
    "GET",
    `/api/inventory/${itemId}`,
    null,
    restaurant
  );

  await t(
    "Restaurant can view low stock",
    200,
    "GET",
    "/api/inventory/low-stock",
    null,
    restaurant
  );

  await t(
    "Restaurant can view stock movements",
    200,
    "GET",
    `/api/inventory/${itemId}/movements`,
    null,
    restaurant
  );

  await t(
    "Restaurant can list inventory units",
    200,
    "GET",
    "/api/inventory/units",
    null,
    restaurant
  );

  const adj = await t(
    "Restaurant CAN adjust stock (consumption)",
    200,
    "PATCH",
    `/api/inventory/${itemId}/adjust`,
    {
      change: -2,
      reason: "kitchen use",
    },
    restaurant
  );

  check(
    "stock adjustment moved quantity 20 -> 18",
    Number(adj?.quantity) === 18,
    adj?.quantity
  );

  const itemName = `Restaurant Made ${tag}`;

  await t(
    "Restaurant CANNOT create an inventory item",
    403,
    "POST",
    "/api/inventory",
    {
      item_name: itemName,
      unit: "pieces",
      quantity: 5,
    },
    restaurant
  );

  await t(
    "Restaurant CANNOT update an inventory item",
    403,
    "PUT",
    `/api/inventory/${itemId}`,
    {
      item_name: "renamed by restaurant",
      minimum_stock: 1,
    },
    restaurant
  );

  await t(
    "Restaurant CANNOT delete an inventory item",
    403,
    "DELETE",
    `/api/inventory/${itemId}`,
    null,
    restaurant
  );

  await t(
    "Restaurant CANNOT create an inventory unit",
    403,
    "POST",
    "/api/inventory/units",
    { unit_name: `r${tag}` },
    restaurant
  );

  const listAfter = (
    await raw("GET", "/api/inventory")
  ).body ?? [];

  check(
    "Restaurant create attempt did not add an item",
    !listAfter.some((item) => item.item_name === itemName)
  );

  const itemAfter = (
    await raw("GET", `/api/inventory/${itemId}`)
  ).body;

  check(
    "inventory master data remains unchanged",
    itemAfter?.item_name === `Final Rice ${tag}` &&
      Number(itemAfter?.minimum_stock) === 5,
    JSON.stringify(itemAfter)
  );

  // ========================================================================
  // 3. GUEST 360 INVOICE FOOD HISTORY
  // ========================================================================

  console.log(
    "\n--- 3  Guest 360: food lines inside each invoice ---"
  );

  const cat = await fixture(
    "menu category",
    "POST",
    "/api/menu/categories",
    { name: `Final Cat ${tag}` }
  );

  const categoryId = requireId(
    cat,
    "category_id",
    "Menu category"
  );

  const dosa = await fixture(
    "Dosa menu item",
    "POST",
    "/api/menu/items",
    {
      category_id: categoryId,
      name: `Final Dosa ${tag}`,
      price: 120,
    }
  );

  const lassi = await fixture(
    "Lassi menu item",
    "POST",
    "/api/menu/items",
    {
      category_id: categoryId,
      name: `Final Lassi ${tag}`,
      price: 60,
    }
  );

  const dosaId = requireId(dosa, "menu_item_id", "Dosa menu item");
  const lassiId = requireId(lassi, "menu_item_id", "Lassi menu item");

  const guest = await fixture(
    "invoice guest",
    "POST",
    "/api/guests",
    {
      full_name: `Invoice Guest ${tag}`,
      phone: `97${tag}11`.slice(0, 10),
      id_type: "Aadhaar",
      id_number: `${tag}1100000`.slice(0, 12),
    }
  );

  const guestId = requireId(guest, "guest_id", "Invoice guest");

  const room = await fixture(
    "invoice room",
    "POST",
    "/api/rooms",
    {
      room_number: `I${tag}`.slice(0, 10),
      floor: 4,
      room_type: "Standard",
      price_per_night: 1500,
      capacity: 2,
    }
  );

  const roomId = requireId(room, "room_id", "Invoice room");

  const booking = await fixture(
    "invoice booking",
    "POST",
    "/api/bookings",
    {
      guest_id: guestId,
      room_id: roomId,
      check_in: day(0),
      check_out: day(2),
      adults: 1,
    }
  );

  const bookingId = requireId(booking, "booking_id", "Invoice booking");

  const checkIn = await raw(
    "POST",
    `/api/bookings/${bookingId}/check-in`
  );

  if (![200, 201].includes(checkIn.status)) {
    throw new Error(
      `Could not check in invoice booking: ${JSON.stringify(checkIn.body)}`
    );
  }

  const order = await t(
    "two-line food order",
    201,
    "POST",
    "/api/food-orders",
    {
      booking_id: bookingId,
      items: [
        { menu_item_id: dosaId, quantity: 2 },
        { menu_item_id: lassiId, quantity: 1 },
      ],
    }
  );

  check(
    "food order returned an ID",
    Boolean(order?.order_id),
    JSON.stringify(order)
  );

  const invoice = await t(
    "raise invoice",
    201,
    "POST",
    `/api/invoices/${bookingId}`,
    {}
  );

  check(
    "invoice returned an ID",
    Boolean(invoice?.invoice_id),
    JSON.stringify(invoice)
  );

  if (!order?.order_id || !invoice?.invoice_id) {
    throw new Error("Invoice test setup failed: missing order/invoice ID.");
  }

  // This order is intentionally placed AFTER invoice generation.
  const late = await t(
    "food order placed after invoice",
    201,
    "POST",
    "/api/food-orders",
    {
      booking_id: bookingId,
      items: [
        { menu_item_id: lassiId, quantity: 3 },
      ],
    }
  );

  check(
    "late food order returned an ID",
    Boolean(late?.order_id),
    JSON.stringify(late)
  );

  const overview = (
    await raw("GET", `/api/guests/${guestId}/overview`)
  ).body;

  const history = Array.isArray(overview?.invoices)
    ? overview.invoices
    : [];

  const hist = history.find(
    (item) => String(item.invoice_id) === String(invoice.invoice_id)
  );

  check(
    "invoice appears in Guest 360 invoice history",
    Boolean(hist),
    JSON.stringify(history)
  );

  check(
    "invoice history row contains food_orders",
    Array.isArray(hist?.food_orders),
    JSON.stringify(hist)
  );

  check(
    "included food order appears EXACTLY once",
    hist?.food_orders?.filter(
      (item) => String(item.order_id) === String(order.order_id)
    ).length === 1,
    JSON.stringify(hist?.food_orders)
  );

  check(
    "food order placed after invoice is NOT included",
    !hist?.food_orders?.some(
      (item) => String(item.order_id) === String(late?.order_id)
    ),
    JSON.stringify(hist?.food_orders)
  );

  const includedOrder = hist?.food_orders?.find(
    (item) => String(item.order_id) === String(order.order_id)
  );

  const lines = includedOrder?.items ?? [];

  check(
    "both dishes are itemised by name and quantity",
    lines.some(
      (line) =>
        line.food_name === `Final Dosa ${tag}` &&
        Number(line.quantity) === 2
    ) &&
      lines.some(
        (line) =>
          line.food_name === `Final Lassi ${tag}` &&
          Number(line.quantity) === 1
      ),
    JSON.stringify(lines)
  );

  check(
    "each dish appears exactly once in the order",
    lines.length === 2,
    JSON.stringify(lines)
  );

  check(
    "room charge is 2 nights x 1500",
    Number(hist?.room_charge) === 3000,
    hist?.room_charge
  );

  // Compare Guest 360's stamped invoice totals with the invoice endpoint.
  const billed = (
    await raw("GET", `/api/invoices/${bookingId}`)
  ).body;

  check(
    "history subtotal equals invoice subtotal",
    Number(hist?.subtotal) === Number(billed?.subtotal),
    `${hist?.subtotal} vs ${billed?.subtotal}`
  );

  check(
    "history GST equals invoice GST",
    Number(hist?.gst) === Number(billed?.gst),
    `${hist?.gst} vs ${billed?.gst}`
  );

  check(
    "history grand total equals invoice grand total",
    Number(hist?.grand_total) === Number(billed?.grand_total),
    `${hist?.grand_total} vs ${billed?.grand_total}`
  );

  check(
    "invoice subtotal = room 3000 + included food 300",
    Number(hist?.subtotal) === 3300,
    hist?.subtotal
  );

  const shownFoodTotal = (hist?.food_orders ?? []).reduce(
    (sum, item) => sum + Number(item.total_amount),
    0
  );

  const shownSum = Number(hist?.room_charge) + shownFoodTotal;

  check(
    "displayed room + included food equals invoice subtotal",
    shownSum === Number(hist?.subtotal),
    `${shownSum} vs ${hist?.subtotal}`
  );

  // ========================================================================
  // 4. DUPLICATE GUEST MATCH REASONS
  // ========================================================================

  console.log(
    "\n--- 4  duplicate-guest warning names PHONE vs ID ---"
  );

  const PHONE = `96${tag}22`.slice(0, 10);
  const AADHAAR = `${tag}2200000`.slice(0, 12);

  const original = await fixture(
    "original duplicate-check guest",
    "POST",
    "/api/guests",
    {
      full_name: `Dup Original ${tag}`,
      phone: PHONE,
      id_type: "Aadhaar",
      id_number: AADHAAR,
    }
  );

  const originalId = requireId(
    original,
    "guest_id",
    "Original duplicate-check guest"
  );

  // PHONE match only.
  const byPhone = await t(
    "same phone, different ID -> 409",
    409,
    "POST",
    "/api/guests",
    {
      full_name: `Dup Phone ${tag}`,
      phone: PHONE,
      id_type: "Aadhaar",
      id_number: `${tag}2300000`.slice(0, 12),
    }
  );

  check(
    "phone match message says Matched by phone number",
    /^Matched by phone number\b/.test(byPhone?.message ?? ""),
    byPhone?.message
  );

  check(
    "phone-only message does not claim an ID match",
    !/\bID\b/i.test(byPhone?.message ?? ""),
    byPhone?.message
  );

  const phoneCandidate = byPhone?.details?.candidates?.find(
    (candidate) =>
      String(candidate.guest_id) === String(originalId)
  );

  check(
    "phone match matched_on is exactly ['phone']",
    JSON.stringify(phoneCandidate?.matched_on) === '["phone"]',
    JSON.stringify(byPhone?.details?.candidates)
  );

  // ID match only.
  const byId = await t(
    "same ID, different phone -> 409",
    409,
    "POST",
    "/api/guests",
    {
      full_name: `Dup Id ${tag}`,
      phone: `95${tag}33`.slice(0, 10),
      id_type: "Aadhaar",
      id_number: AADHAAR,
    }
  );

  check(
    "ID match message says Matched by ID number",
    /^Matched by ID number\b/.test(byId?.message ?? ""),
    byId?.message
  );

  check(
    "ID-only message does not claim a phone match",
    !/phone/i.test(byId?.message ?? ""),
    byId?.message
  );

  const idCandidate = byId?.details?.candidates?.find(
    (candidate) =>
      String(candidate.guest_id) === String(originalId)
  );

  check(
    "ID match matched_on is exactly ['id']",
    JSON.stringify(idCandidate?.matched_on) === '["id"]',
    JSON.stringify(byId?.details?.candidates)
  );

  // Both ID and phone match.
  const both = await t(
    "same ID AND same phone -> 409",
    409,
    "POST",
    "/api/guests",
    {
      full_name: `Dup Both ${tag}`,
      phone: PHONE,
      id_type: "Aadhaar",
      id_number: AADHAAR,
    }
  );

  check(
    "both-match message names ID number AND phone number",
    /^Matched by ID number and phone number\b/.test(
      both?.message ?? ""
    ),
    both?.message
  );

  const bothCandidate = both?.details?.candidates?.find(
    (candidate) =>
      String(candidate.guest_id) === String(originalId)
  );

  check(
    "both-match matched_on contains id and phone",
    ["id", "phone"].every(
      (key) => bothCandidate?.matched_on?.includes(key)
    ),
    JSON.stringify(bothCandidate)
  );

  // Duplicate lookup used while typing in the guest form.
  const typingResult = await raw(
    "GET",
    `/api/guests/duplicates?phone=${encodeURIComponent(PHONE)}`
  );

  const typing = Array.isArray(typingResult.body)
    ? typingResult.body
    : [];

  const typingCandidate = typing.find(
    (candidate) =>
      String(candidate.guest_id) === String(originalId)
  );

  check(
    "while-typing duplicate lookup returns matched_on",
    typingCandidate?.matched_on?.includes("phone"),
    JSON.stringify(typing)
  );

  console.log(`\nPASSED: ${passed}   FAILED: ${failed}`);

  if (failed > 0) {
    process.exitCode = 1;
  }
}

try {
  await main();
} catch (error) {
  console.error("\nTEST SETUP / EXECUTION ERROR:");
  console.error(error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
