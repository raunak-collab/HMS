
/**
 * §14 / §36  Guests: creation, updates, and duplicate detection.
 *
 *   node test-guests.js
 *
 * The design is one guest, many bookings. That only holds if a repeat visitor
 * reaches their EXISTING record - otherwise their history quietly splits in
 * two and "show me this guest's stays" starts lying.
 */
import { BASE, signIn, authHeaders } from "./test-helpers.js";

let passed = 0;
let failed = 0;

const tag = Date.now().toString().slice(-6);

// A REAL ten-digit Indian mobile. Matching compares the last ten digits, so
// that "+91 98765 43210" and "9876543210" are the same number.
const PHONE = `98${tag}00`.slice(0, 10);

/**
 * Other numbers must be unique PER RUN, not fixed constants.
 *
 * A hardcoded number collides with rows left behind by the previous run.
 */
const other = (n) => `97${tag}0${n}`.slice(0, 10);

async function call(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: authHeaders(Boolean(body)),
    body: body ? JSON.stringify(body) : undefined,
  });

  return {
    status: res.status,
    body:
      res.status === 204
        ? null
        : await res.json().catch(() => null),
  };
}

/**
 * Expected-result test.
 *
 * A failed assertion is recorded, not thrown, so independent validation
 * tests can continue running.
 */
async function t(name, expected, method, path, body) {
  const { status, body: payload } = await call(method, path, body);

  if (status === expected) {
    passed += 1;
    console.log(`PASS  ${String(status).padEnd(3)} ${name}`);
  } else {
    failed += 1;
    console.log(
      `FAIL  expected ${expected}, got ${status}  ${name}\n      ${JSON.stringify(payload)?.slice(0, 200)}`,
    );
  }

  return payload;
}

/**
 * Setup requests are different from assertions:
 * if a fixture cannot be created, continuing would produce misleading
 * failures or crash later while reading a missing ID.
 */
function requireRecord(name, record, requiredFields = []) {
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    throw new Error(
      `${name} was not created. Received: ${JSON.stringify(record)}`,
    );
  }

  const missing = requiredFields.filter(
    (field) => record[field] === undefined || record[field] === null,
  );

  if (missing.length > 0) {
    throw new Error(
      `${name} is missing fields: ${missing.join(", ")}. ` +
      `Received: ${JSON.stringify(record)}`,
    );
  }

  return record;
}

function requireArray(name, value) {
  if (!Array.isArray(value)) {
    throw new Error(
      `${name} must be an array. Received: ${JSON.stringify(value)}`,
    );
  }

  return value;
}

async function mustCall(
  name,
  expected,
  method,
  path,
  body,
  requiredFields = [],
) {
  const result = await call(method, path, body);

  if (result.status !== expected) {
    throw new Error(
      `${name}: expected HTTP ${expected}, got ${result.status}. ` +
      `${JSON.stringify(result.body)}`,
    );
  }

  if (requiredFields.length > 0) {
    requireRecord(name, result.body, requiredFields);
  }

  return result.body;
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
 * Use local calendar fields instead of toISOString().
 *
 * toISOString() converts to UTC and can shift the date around midnight.
 */
const day = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);

  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const date = String(d.getDate()).padStart(2, "0");

  return `${year}-${month}-${date}`;
};

async function main() {
  console.log(`Testing ${BASE}\n`);

  await signIn();

  // =========================================================================
  console.log("--- creating and updating ---");
  // =========================================================================

  const AADHAAR = `${tag}100000`.slice(0, 12);

  const guest = await mustCall(
    "create a guest",
    201,
    "POST",
    "/api/guests",
    {
      full_name: `Rahul Sharma ${tag}`,
      phone: PHONE,
      email: `rahul${tag}@example.com`,
      id_type: "Aadhaar",
      id_number: AADHAAR,
    },
    ["guest_id", "phone", "id_number"],
  );

  await t("name is required", 400, "POST", "/api/guests", {
    phone: "9800000000",
  });

  await t("phone is required", 400, "POST", "/api/guests", {
    full_name: "No Phone",
  });

  await t("a blank name is refused", 400, "POST", "/api/guests", {
    full_name: "   ",
    phone: "9800000000",
  });

  await t("a malformed email is refused", 400, "POST", "/api/guests", {
    full_name: "Bad Email",
    phone: "9800000000",
    email: "not-an-email",
    id_type: "Aadhaar",
    id_number: `${tag}150000`.slice(0, 12),
  });

  // =========================================================================
  console.log("\n--- ID type + number: mandatory, and format-checked ---");
  // =========================================================================

  await t("id_type is required", 400, "POST", "/api/guests", {
    full_name: "No Id Type",
    phone: other(9),
    id_number: `${tag}160000`.slice(0, 12),
  });

  await t("id_number is required", 400, "POST", "/api/guests", {
    full_name: "No Id Number",
    phone: other(8),
    id_type: "Aadhaar",
  });

  await t("an unsupported id_type is refused", 400, "POST", "/api/guests", {
    full_name: "Bad Id Type",
    phone: other(7),
    id_type: "SchoolId",
    id_number: "12345",
  });

  await t("an Aadhaar must be 12 digits", 400, "POST", "/api/guests", {
    full_name: "Bad Aadhaar",
    phone: `97${tag}17`.slice(0, 10),
    id_type: "Aadhaar",
    id_number: "12345",
  });

  await t("a PAN must match AAAAA9999A", 400, "POST", "/api/guests", {
    full_name: "Bad PAN",
    phone: `97${tag}18`.slice(0, 10),
    id_type: "PAN",
    id_number: "NOTAPAN123",
  });

  // Valid IDs carry this run's tag, avoiding duplicate IDs on later runs.
  const panGuest = await t(
    "a valid PAN is accepted",
    201,
    "POST",
    "/api/guests",
    {
      full_name: "Good PAN",
      phone: `97${tag}19`.slice(0, 10),
      id_type: "PAN",
      id_number: `abcde${tag.slice(2)}f`,
    },
  );

  check(
    "the PAN is normalised to uppercase",
    panGuest?.id_number === `ABCDE${tag.slice(2)}F`,
    panGuest?.id_number,
  );

  await t(
    "a Passport must be 1 letter + 7 digits",
    400,
    "POST",
    "/api/guests",
    {
      full_name: "Bad Passport",
      phone: `97${tag}20`.slice(0, 10),
      id_type: "Passport",
      id_number: "1234567",
    },
  );

  await t(
    "a valid Passport is accepted",
    201,
    "POST",
    "/api/guests",
    {
      full_name: "Good Passport",
      phone: `97${tag}21`.slice(0, 10),
      id_type: "Passport",
      id_number: `A${tag}1`,
    },
  );

  await t(
    "a Driving Licence must be 2 letters + 13 digits",
    400,
    "POST",
    "/api/guests",
    {
      full_name: "Bad DL",
      phone: `97${tag}22`.slice(0, 10),
      id_type: "DrivingLicence",
      id_number: "MH12",
    },
  );

  await t(
    "a valid Driving Licence (with spaces) is accepted",
    201,
    "POST",
    "/api/guests",
    {
      full_name: "Good DL",
      phone: `97${tag}23`.slice(0, 10),
      id_type: "DrivingLicence",
      id_number: `MH12 20${tag}123`,
    },
  );

  await t(
    "a Voter ID must be 3 letters + 7 digits",
    400,
    "POST",
    "/api/guests",
    {
      full_name: "Bad Voter",
      phone: `97${tag}24`.slice(0, 10),
      id_type: "VoterID",
      id_number: "AB123",
    },
  );

  await t(
    "a valid Voter ID is accepted",
    201,
    "POST",
    "/api/guests",
    {
      full_name: "Good Voter",
      phone: `97${tag}25`.slice(0, 10),
      id_type: "VoterID",
      id_number: `ABC${tag}1`,
    },
  );

  const updated = await t(
    "update one field",
    200,
    "PUT",
    `/api/guests/${guest.guest_id}`,
    {
      address: "12 MG Road, Chittorgarh",
    },
  );

  check(
    "the update applied",
    updated?.address === "12 MG Road, Chittorgarh",
    updated?.address,
  );

  check(
    "other fields are untouched",
    updated?.phone === PHONE,
    updated?.phone,
  );

  await t(
    "an empty update is refused",
    400,
    "PUT",
    `/api/guests/${guest.guest_id}`,
    {},
  );

  await t(
    "updating a guest that does not exist",
    404,
    "PUT",
    "/api/guests/999999",
    { address: "x" },
  );

  // =========================================================================
  console.log("\n--- §14  duplicate detection ---");
  // =========================================================================

  const byPhone = await t(
    "the same phone number is flagged",
    409,
    "POST",
    "/api/guests",
    {
      full_name: "Rahul S.",
      phone: PHONE,
      id_type: "Aadhaar",
      id_number: `${tag}200000`.slice(0, 12),
    },
  );

  check(
    "the refusal explains itself",
    byPhone?.details?.reason === "possible_duplicate",
    JSON.stringify(byPhone)?.slice(0, 160),
  );

  check(
    "the existing guest is offered, not just refused",
    byPhone?.details?.candidates?.[0]?.guest_id === guest.guest_id,
    JSON.stringify(byPhone?.details?.candidates)?.slice(0, 160),
  );

  check(
    "the match is labelled by confidence",
    byPhone?.details?.candidates?.[0]?.confidence === "likely",
    byPhone?.details?.candidates?.[0]?.confidence,
  );

  check(
    "the phone match message says it was matched by phone",
    /phone/i.test(byPhone?.message ?? ""),
    JSON.stringify(byPhone)?.slice(0, 200),
  );

  const byId = await t(
    "the same ID number is flagged",
    409,
    "POST",
    "/api/guests",
    {
      full_name: "Completely Different Name",
      phone: other(1),
      id_type: "Aadhaar",
      id_number: AADHAAR,
    },
  );

  check(
    "a matching ID is 'certain', not a guess",
    byId?.details?.candidates?.[0]?.confidence === "certain",
    byId?.details?.candidates?.[0]?.confidence,
  );

  check(
    "the ID match message says it was matched by ID",
    /\bID\b/.test(byId?.message ?? ""),
    JSON.stringify(byId)?.slice(0, 200),
  );

  // Phone formatting must not defeat duplicate detection.
  await t(
    "a differently formatted phone still matches",
    409,
    "POST",
    "/api/guests",
    {
      full_name: "Rahul Sharma",
      phone: `+91 ${PHONE.slice(0, 5)} ${PHONE.slice(5)}`,
      id_type: "Aadhaar",
      id_number: `${tag}300000`.slice(0, 12),
    },
  );

  /**
   * A shared NAME must NOT block. There are a great many Rahul Sharmas.
   */
  await t(
    "the same NAME alone does not block",
    201,
    "POST",
    "/api/guests",
    {
      full_name: `Rahul Sharma ${tag}`,
      phone: other(2),
      id_type: "Aadhaar",
      id_number: `${tag}400000`.slice(0, 12),
    },
  );

  // Families share a phone. The human at the desk decides.
  const forced = await t(
    "force: true creates a separate record anyway",
    201,
    "POST",
    "/api/guests",
    {
      full_name: "Priya Sharma",
      phone: PHONE,
      force: true,
      id_type: "Aadhaar",
      id_number: `${tag}500000`.slice(0, 12),
    },
  );

  check(
    "forcing really does create a NEW guest",
    forced?.guest_id !== guest.guest_id &&
    forced?.guest_id !== undefined,
    `${forced?.guest_id} vs ${guest.guest_id}`,
  );

  // =========================================================================
  console.log("\n--- §14  searching before creating ---");
  // =========================================================================

  const found = await t(
    "search by phone",
    200,
    "GET",
    `/api/guests/duplicates?phone=${PHONE}`,
  );

  requireArray("phone duplicate search", found);

  check(
    "the search finds both people on that number",
    found.length >= 2,
    `got ${found.length}`,
  );

  check(
    "results carry a booking count, so the desk can see who is a regular",
    typeof found[0]?.booking_count === "number",
    JSON.stringify(found[0])?.slice(0, 120),
  );

  const byName = await t(
    "search by name",
    200,
    "GET",
    `/api/guests/duplicates?full_name=${encodeURIComponent(`Rahul Sharma ${tag}`)}`,
  );

  requireArray("name duplicate search", byName);

  check(
    "name search finds the original",
    byName.some((g) => g.guest_id === guest.guest_id),
  );

  const byIdSearch = await t(
    "search by id_number",
    200,
    "GET",
    `/api/guests/duplicates?id_number=${AADHAAR}`,
  );

  requireArray("ID duplicate search", byIdSearch);

  check(
    "id_number search finds the original guest",
    byIdSearch.some((g) => g.guest_id === guest.guest_id),
    JSON.stringify(byIdSearch)?.slice(0, 160),
  );

  await t(
    "a search needs at least one criterion",
    400,
    "GET",
    "/api/guests/duplicates",
  );

  // =========================================================================
  console.log("\n--- history is never destroyed ---");
  // =========================================================================

  const room = await mustCall(
    "history room",
    201,
    "POST",
    "/api/rooms",
    {
      room_number: `G${tag}`.slice(0, 10),
      floor: 6,
      room_type: "Standard",
      price_per_night: 1500,
      capacity: 2,
    },
    ["room_id", "room_number"],
  );

  // A past booking is sufficient to test history and deletion protection.
  // It is deliberately not checked in.
  await mustCall(
    "history booking",
    201,
    "POST",
    "/api/bookings",
    {
      guest_id: guest.guest_id,
      room_id: room.room_id,
      check_in: day(1),
      check_out: day(3),
    },
    ["booking_id"],
  );

  await t(
    "a guest with bookings cannot be deleted",
    409,
    "DELETE",
    `/api/guests/${guest.guest_id}`,
  );

  const history = await t(
    "their stays are listed",
    200,
    "GET",
    `/api/guests/${guest.guest_id}/history`,
  );

  requireArray("guest history", history);

  check(
    "the booking appears in their history",
    history.length >= 1,
    `got ${history.length}`,
  );

  const noBookings = await mustCall(
    "guest without bookings",
    201,
    "POST",
    "/api/guests",
    {
      full_name: `Never Stayed ${tag}`,
      phone: other(3),
      id_type: "Aadhaar",
      id_number: `${tag}600000`.slice(0, 12),
    },
    ["guest_id"],
  );

  await t(
    "a guest with no bookings can be deleted",
    204,
    "DELETE",
    `/api/guests/${noBookings.guest_id}`,
  );

  // =========================================================================
  console.log("\n--- Guest 360 overview ---");
  // =========================================================================

  // Guest A: a full history - a current (checked-in) stay, a payment,
  // an invoice and a food order.
  const gA = await mustCall(
    "Guest 360 guest A",
    201,
    "POST",
    "/api/guests",
    {
      full_name: `Overview A ${tag}`,
      phone: other(4),
      id_type: "Aadhaar",
      id_number: `${tag}700000`.slice(0, 12),
    },
    ["guest_id"],
  );

  const roomA = await mustCall(
    "Guest 360 room A",
    201,
    "POST",
    "/api/rooms",
    {
      room_number: `O${tag}`.slice(0, 10),
      floor: 7,
      room_type: "Standard",
      price_per_night: 2000,
      capacity: 3,
    },
    ["room_id", "room_number"],
  );

  const bkA = await mustCall(
    "Guest 360 booking A",
    201,
    "POST",
    "/api/bookings",
    {
      guest_id: gA.guest_id,
      room_id: roomA.room_id,
      // Starting yesterday avoids a UTC/local-midnight check-in mismatch.
      check_in: day(0),
      check_out: day(2),
      adults: 2,
      children: 1,
    },
    ["booking_id"],
  );

  await mustCall(
    "check in Guest 360 booking A",
    200,
    "POST",
    `/api/bookings/${bkA.booking_id}/check-in`,
    undefined,
    ["booking_id"],
  );

  await mustCall(
    "payment for Guest 360 booking A",
    201,
    "POST",
    "/api/payments",
    {
      booking_id: bkA.booking_id,
      amount: "500.00",
      payment_method: "Cash",
    },
    ["payment_id", "booking_id"],
  );

  await mustCall(
    "invoice for Guest 360 booking A",
    201,
    "POST",
    `/api/invoices/${bkA.booking_id}`,
    { gst_percent: 12 },
    ["invoice_id", "booking_id"],
  );

  /**
   * Create our own menu fixtures.
   *
   * This keeps the food-order test independent of pre-existing menu data.
   * It adds uniquely named test records and does not modify existing items.
   */
  const category = await mustCall(
    "Guest 360 test menu category",
    201,
    "POST",
    "/api/menu/categories",
    {
      name: `Guest Test Category ${tag}`,
      description: "Created by test-guests.js",
    },
    ["category_id"],
  );

  const menuItem = await mustCall(
    "Guest 360 test menu item",
    201,
    "POST",
    "/api/menu/items",
    {
      category_id: category.category_id,
      name: `Guest Test Dish ${tag}`,
      description: "Created by test-guests.js",
      price: "125.00",
      is_available: true,
    },
    ["menu_item_id"],
  );

  const itemId = menuItem.menu_item_id;

  await mustCall(
    "food order for Guest 360 booking A",
    201,
    "POST",
    "/api/food-orders",
    {
      booking_id: bkA.booking_id,
      items: [{ menu_item_id: itemId, quantity: 2 }],
    },
    ["order_id", "booking_id"],
  );

  // -- shape: all six sections present --
  const ov = await t(
    "overview returns 200",
    200,
    "GET",
    `/api/guests/${gA.guest_id}/overview`,
  );

  requireRecord("Guest 360 overview A", ov, [
    "guest",
    "current_stay",
    "bookings",
    "payments",
    "invoices",
    "food_orders",
  ]);

  requireArray("overview bookings", ov.bookings);
  requireArray("overview payments", ov.payments);
  requireArray("overview invoices", ov.invoices);
  requireArray("overview food_orders", ov.food_orders);

  for (const key of [
    "guest",
    "current_stay",
    "bookings",
    "payments",
    "invoices",
    "food_orders",
  ]) {
    check(`overview has a "${key}" section`, key in ov);
  }

  check(
    "overview is for the requested guest",
    ov.guest?.guest_id === gA.guest_id,
  );

  check(
    "guest block carries every detail field",
    [
      "guest_id",
      "full_name",
      "phone",
      "email",
      "address",
      "id_type",
      "id_number",
      "created_at",
    ].every((key) => key in (ov.guest ?? {})),
  );

  // -- current stay --
  check(
    "current_stay is the checked-in booking",
    ov.current_stay?.booking_id === bkA.booking_id,
    JSON.stringify(ov.current_stay),
  );

  check(
    "current_stay status is CheckedIn",
    ov.current_stay?.booking_status === "CheckedIn",
  );

  check(
    "current_stay names the room",
    ov.current_stay?.room_number === roomA.room_number,
  );

  // -- history is present and correctly associated --
  check(
    "booking history includes the stay",
    ov.bookings.some((b) => b.booking_id === bkA.booking_id),
  );

  check(
    "booking history carries adults and children",
    ov.bookings[0] &&
    "adults" in ov.bookings[0] &&
    "children" in ov.bookings[0],
  );

  check(
    "payment history is present",
    ov.payments.length >= 1,
  );

  check(
    "every payment belongs to one of the guest's bookings",
    ov.payments.every((p) =>
      ov.bookings.some((b) => b.booking_id === p.booking_id),
    ),
  );

  check(
    "payment carries method, status, amount, transaction and date",
    [
      "payment_id",
      "booking_id",
      "amount",
      "payment_method",
      "payment_status",
      "transaction_id",
      "paid_at",
    ].every((key) => key in (ov.payments[0] ?? {})),
  );

  check(
    "invoice history is present",
    ov.invoices.length >= 1,
  );

  check(
    "invoice carries subtotal, gst, discount and grand_total",
    [
      "invoice_id",
      "booking_id",
      "subtotal",
      "gst",
      "gst_percent",
      "discount",
      "grand_total",
      "generated_at",
    ].every((key) => key in (ov.invoices[0] ?? {})),
  );

  check(
    "food order history is present",
    ov.food_orders.length >= 1,
  );

  check(
    "food order carries room, status and total",
    [
      "order_id",
      "booking_id",
      "room_number",
      "order_time",
      "status",
      "total_amount",
    ].every((key) => key in (ov.food_orders[0] ?? {})),
  );

  // -- empty guest: found, but nothing to show. Not a 404. --
  const gEmpty = await mustCall(
    "Guest 360 empty guest",
    201,
    "POST",
    "/api/guests",
    {
      full_name: `Overview Empty ${tag}`,
      phone: other(5),
      id_type: "Aadhaar",
      id_number: `${tag}800000`.slice(0, 12),
    },
    ["guest_id"],
  );

  const ovE = await t(
    "overview for a guest with no bookings still returns 200",
    200,
    "GET",
    `/api/guests/${gEmpty.guest_id}/overview`,
  );

  // current_stay is allowed to be null for a guest with no bookings.
  check(
    "empty guest overview has all six sections",
    ovE !== null &&
    typeof ovE === "object" &&
    [
      "guest",
      "current_stay",
      "bookings",
      "payments",
      "invoices",
      "food_orders",
    ].every((key) => key in ovE),
    JSON.stringify(ovE)
  );

  requireArray("empty guest bookings", ovE.bookings);
  requireArray("empty guest payments", ovE.payments);
  requireArray("empty guest invoices", ovE.invoices);
  requireArray("empty guest food orders", ovE.food_orders);

  check(
    "empty guest: current_stay is null",
    ovE.current_stay === null,
  );

  check(
    "empty guest: bookings is an empty array",
    Array.isArray(ovE.bookings) && ovE.bookings.length === 0,
  );

  check(
    "empty guest: payments is an empty array",
    Array.isArray(ovE.payments) && ovE.payments.length === 0,
  );

  check(
    "empty guest: invoices is an empty array",
    Array.isArray(ovE.invoices) && ovE.invoices.length === 0,
  );

  check(
    "empty guest: food_orders is an empty array",
    Array.isArray(ovE.food_orders) && ovE.food_orders.length === 0,
  );

  // -- a guest that does not exist is a 404, not an empty 200 --
  await t(
    "overview for a missing guest is 404",
    404,
    "GET",
    "/api/guests/999999/overview",
  );

  // -- ISOLATION: guest B's data must never appear in guest A's overview --
  const gB = await mustCall(
    "Guest 360 guest B",
    201,
    "POST",
    "/api/guests",
    {
      full_name: `Overview B ${tag}`,
      phone: other(6),
      id_type: "Aadhaar",
      id_number: `${tag}900000`.slice(0, 12),
    },
    ["guest_id"],
  );

  const roomB = await mustCall(
    "Guest 360 room B",
    201,
    "POST",
    "/api/rooms",
    {
      room_number: `P${tag}`.slice(0, 10),
      floor: 8,
      room_type: "Deluxe",
      price_per_night: 3000,
      capacity: 2,
    },
    ["room_id", "room_number"],
  );

  const bkB = await mustCall(
    "Guest 360 booking B",
    201,
    "POST",
    "/api/bookings",
    {
      guest_id: gB.guest_id,
      room_id: roomB.room_id,
      check_in: day(0),
      check_out: day(2),
      adults: 1,
    },
    ["booking_id"],
  );

  await mustCall(
    "check in Guest 360 booking B",
    200,
    "POST",
    `/api/bookings/${bkB.booking_id}/check-in`,
    undefined,
    ["booking_id"],
  );

  await mustCall(
    "payment for Guest 360 booking B",
    201,
    "POST",
    "/api/payments",
    {
      booking_id: bkB.booking_id,
      amount: "300.00",
      payment_method: "Cash",
    },
    ["payment_id", "booking_id"],
  );

  await mustCall(
    "invoice for Guest 360 booking B",
    201,
    "POST",
    `/api/invoices/${bkB.booking_id}`,
    { gst_percent: 12 },
    ["invoice_id", "booking_id"],
  );

  await mustCall(
    "food order for Guest 360 booking B",
    201,
    "POST",
    "/api/food-orders",
    {
      booking_id: bkB.booking_id,
      items: [{ menu_item_id: itemId, quantity: 1 }],
    },
    ["order_id", "booking_id"],
  );

  const ovA = await mustCall(
    "re-fetch Guest A overview for isolation",
    200,
    "GET",
    `/api/guests/${gA.guest_id}/overview`,
    undefined,
    [
      "guest",
      "current_stay",
      "bookings",
      "payments",
      "invoices",
      "food_orders",
    ],
  );

  requireArray("Guest A isolation bookings", ovA.bookings);
  requireArray("Guest A isolation payments", ovA.payments);
  requireArray("Guest A isolation invoices", ovA.invoices);
  requireArray("Guest A isolation food orders", ovA.food_orders);

  check(
    "isolation: A's bookings contain none of B's",
    !ovA.bookings.some((b) => b.booking_id === bkB.booking_id),
  );

  check(
    "isolation: A's payments are all A's",
    ovA.payments.every((p) =>
      ovA.bookings.some((b) => b.booking_id === p.booking_id),
    ),
  );

  check(
    "isolation: A's invoices contain none of B's",
    !ovA.invoices.some((i) => i.booking_id === bkB.booking_id),
  );

  check(
    "isolation: A's food orders contain none of B's",
    !ovA.food_orders.some((o) => o.booking_id === bkB.booking_id),
  );

  check(
    "isolation: A's current stay is still A's booking",
    ovA.current_stay?.booking_id === bkA.booking_id,
  );

  console.log(`\n${"=".repeat(46)}`);
  console.log(`PASSED: ${passed}   FAILED: ${failed}`);

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("\nGuest tests aborted:", err);
  process.exitCode = 1;
});
