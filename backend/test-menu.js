
/**
 * Restaurant menu & pricing.
 *
 *   node test-menu.js
 *
 * The server owns the price.
 *
 * Important regression rules:
 * 1. A client cannot set an order's price or total.
 * 2. The menu price is stamped onto each order line.
 * 3. Changing a menu price never changes an existing order.
 * 4. Inactive/unavailable items and inactive categories cannot be ordered.
 */

import { BASE, signIn } from "./test-helpers.js";

let passed = 0;
let failed = 0;

const tag = `${Date.now()}${Math.floor(Math.random() * 1000)}`
  .slice(-8);

async function raw(method, path, body, token) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body !== undefined
        ? { "Content-Type": "application/json" }
        : {}),
      ...(token
        ? { Authorization: `Bearer ${token}` }
        : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  let payload = null;

  if (res.status !== 204) {
    const text = await res.text();

    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = { raw: text };
      }
    }
  }

  return {
    status: res.status,
    body: payload,
  };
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
      `      ${JSON.stringify(payload)?.slice(0, 250)}`
    );
  }

  return payload;
}

/**
 * Fixture creation must succeed before dependent tests continue.
 * Otherwise an undefined ID could make later tests misleading.
 */
async function mustCall(
  name,
  expected,
  method,
  path,
  body,
  token,
  requiredFields = []
) {
  const { status, body: payload } = await raw(
    method,
    path,
    body,
    token
  );

  if (status !== expected) {
    throw new Error(
      `${name}: expected ${expected}, got ${status}. ` +
      `Response: ${JSON.stringify(payload)}`
    );
  }

  for (const field of requiredFields) {
    if (payload?.[field] === undefined || payload?.[field] === null) {
      throw new Error(
        `${name}: response is missing ${field}. ` +
        `Response: ${JSON.stringify(payload)}`
      );
    }
  }

  console.log(`FIXTURE ${status} ${name}`);

  return payload;
}

/**
 * Use local calendar dates rather than toISOString().
 *
 * The database uses CURRENT_DATE for check-in validation. Starting the
 * booking yesterday avoids a UTC/local-time boundary problem.
 */
function day(offset = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offset);

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const dateOfMonth = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${dateOfMonth}`;
}

function assertOrderLine(order, index = 0) {
  const line = order?.items?.[index];

  if (!line) {
    throw new Error(
      `Expected order line ${index}, received: ${JSON.stringify(order)}`
    );
  }

  return line;
}

async function main() {
  console.log(`Testing ${BASE}\n`);

  const admin = await signIn();

  // =========================================================================
  console.log("--- 1. Categories ---");
  // =========================================================================

  const categoryName = `Test Cat ${tag}`;

  const cat = await mustCall(
    "create a category",
    201,
    "POST",
    "/api/menu/categories",
    {
      name: categoryName,
      description: "Automated menu test",
      display_order: 50,
    },
    admin,
    ["category_id"]
  );

  await t(
    "a category needs a name",
    400,
    "POST",
    "/api/menu/categories",
    {
      description: "Missing category name",
    },
    admin
  );

  await t(
    "a duplicate active category name is refused",
    409,
    "POST",
    "/api/menu/categories",
    {
      name: categoryName,
    },
    admin
  );

  const updatedCategory = await mustCall(
    "update category display order",
    200,
    "PUT",
    `/api/menu/categories/${cat.category_id}`,
    {
      display_order: 60,
    },
    admin,
    ["category_id"]
  );

  check(
    "category display order was updated",
    updatedCategory.display_order === 60,
    JSON.stringify(updatedCategory)
  );

  const categories = await mustCall(
    "list categories",
    200,
    "GET",
    "/api/menu/categories",
    undefined,
    admin
  );

  check(
    "category list contains the new category",
    Array.isArray(categories) &&
    categories.some((item) => item.category_id === cat.category_id),
    JSON.stringify(categories)
  );

  // =========================================================================
  console.log("\n--- 2. Menu items ---");
  // =========================================================================

  const itemName = `Tea ${tag}`;

  const item = await mustCall(
    "create a menu item",
    201,
    "POST",
    "/api/menu/items",
    {
      category_id: cat.category_id,
      name: itemName,
      price: 30,
    },
    admin,
    ["menu_item_id"]
  );

  check(
    "price comes back as an exact decimal string",
    item.price === "30.00",
    item.price
  );

  check(
    "category name is joined into the item",
    item.category_name === categoryName,
    item.category_name
  );

  await t(
    "a zero price is refused",
    400,
    "POST",
    "/api/menu/items",
    {
      category_id: cat.category_id,
      name: `Free ${tag}`,
      price: 0,
    },
    admin
  );

  await t(
    "a negative price is refused",
    400,
    "POST",
    "/api/menu/items",
    {
      category_id: cat.category_id,
      name: `Owed ${tag}`,
      price: -5,
    },
    admin
  );

  await t(
    "a price above the configured limit is refused",
    400,
    "POST",
    "/api/menu/items",
    {
      category_id: cat.category_id,
      name: `Expensive ${tag}`,
      price: 100001,
    },
    admin
  );

  await t(
    "an item in a nonexistent category is refused",
    400,
    "POST",
    "/api/menu/items",
    {
      category_id: 2147483647,
      name: `Ghost ${tag}`,
      price: 10,
    },
    admin
  );

  await t(
    "a duplicate active item name in the same category is refused",
    409,
    "POST",
    "/api/menu/items",
    {
      category_id: cat.category_id,
      name: itemName,
      price: 35,
    },
    admin
  );

  const repricedItem = await mustCall(
    "change the menu price to 35",
    200,
    "PUT",
    `/api/menu/items/${item.menu_item_id}`,
    {
      price: 35,
    },
    admin,
    ["menu_item_id"]
  );

  check(
    "updated menu item has price 35.00",
    repricedItem.price === "35.00",
    repricedItem.price
  );

  const unavailable = await mustCall(
    "mark item unavailable",
    200,
    "PATCH",
    `/api/menu/items/${item.menu_item_id}/availability`,
    {
      is_available: false,
    },
    admin,
    ["menu_item_id"]
  );

  check(
    "item is unavailable",
    unavailable.is_available === false,
    JSON.stringify(unavailable)
  );

  const availableAgain = await mustCall(
    "mark item available again",
    200,
    "PATCH",
    `/api/menu/items/${item.menu_item_id}/availability`,
    {
      is_available: true,
    },
    admin,
    ["menu_item_id"]
  );

  check(
    "item is available again",
    availableAgain.is_available === true,
    JSON.stringify(availableAgain)
  );

  // =========================================================================
  console.log("\n--- 3. Create a checked-in guest stay ---");
  // =========================================================================

  const guest = await mustCall(
    "create menu test guest",
    201,
    "POST",
    "/api/guests",
    {
      full_name: `Menu Guest ${tag}`,
      phone: `98${tag}`.slice(0, 10),
      id_type: "Aadhaar",
      id_number: `${tag}0000000`.slice(0, 12),
    },
    admin,
    ["guest_id"]
  );

  const room = await mustCall(
    "create menu test room",
    201,
    "POST",
    "/api/rooms",
    {
      room_number: `M${tag}`.slice(0, 10),
      floor: 3,
      room_type: "Standard",
      price_per_night: 1000,
      capacity: 2,
    },
    admin,
    ["room_id"]
  );

  const booking = await mustCall(
    "create menu test booking",
    201,
    "POST",
    "/api/bookings",
    {
      guest_id: guest.guest_id,
      room_id: room.room_id,
      check_in: day(0),
      check_out: day(2),
    },
    admin,
    ["booking_id"]
  );

  const checkedIn = await mustCall(
    "check in menu test booking",
    200,
    "POST",
    `/api/bookings/${booking.booking_id}/check-in`,
    undefined,
    admin,
    ["booking_id"]
  );

  check(
    "booking is CheckedIn",
    checkedIn.booking_status === "CheckedIn",
    JSON.stringify(checkedIn)
  );

  // =========================================================================
  console.log("\n--- 4. Ordering against the menu ---");
  // =========================================================================

  const order = await mustCall(
    "order 2 items at the menu price",
    201,
    "POST",
    "/api/food-orders",
    {
      booking_id: booking.booking_id,
      items: [
        {
          menu_item_id: item.menu_item_id,
          quantity: 2,
        },
      ],
    },
    admin,
    ["order_id"]
  );

  const orderLine = assertOrderLine(order);

  check(
    "server calculated 2 x 35 = 70",
    Number(order.total_amount) === 70,
    `got ${order.total_amount}`
  );

  check(
    "order line has stamped unit price 35.00",
    orderLine.unit_price === "35.00",
    orderLine.unit_price
  );

  check(
    "order line contains item name and category",
    orderLine.food_name === itemName &&
    orderLine.category_name === categoryName,
    JSON.stringify(orderLine)
  );

  // Client must not control money.
  const sneaky = await mustCall(
    "client-supplied price and total are ignored",
    201,
    "POST",
    "/api/food-orders",
    {
      booking_id: booking.booking_id,
      total_amount: 1,
      items: [
        {
          menu_item_id: item.menu_item_id,
          quantity: 1,
          price: 1,
          unit_price: 1,
        },
      ],
    },
    admin,
    ["order_id"]
  );

  const sneakyLine = assertOrderLine(sneaky);

  check(
    "server used menu price instead of client price",
    Number(sneaky.total_amount) === 35 &&
    sneakyLine.unit_price === "35.00",
    JSON.stringify(sneaky)
  );

  await t(
    "an order for a nonexistent item is refused",
    400,
    "POST",
    "/api/food-orders",
    {
      booking_id: booking.booking_id,
      items: [
        {
          menu_item_id: 2147483647,
          quantity: 1,
        },
      ],
    },
    admin
  );

  await t(
    "zero quantity is refused",
    400,
    "POST",
    "/api/food-orders",
    {
      booking_id: booking.booking_id,
      items: [
        {
          menu_item_id: item.menu_item_id,
          quantity: 0,
        },
      ],
    },
    admin
  );

  await t(
    "negative quantity is refused",
    400,
    "POST",
    "/api/food-orders",
    {
      booking_id: booking.booking_id,
      items: [
        {
          menu_item_id: item.menu_item_id,
          quantity: -3,
        },
      ],
    },
    admin
  );

  await t(
    "quantity above 99 is refused",
    400,
    "POST",
    "/api/food-orders",
    {
      booking_id: booking.booking_id,
      items: [
        {
          menu_item_id: item.menu_item_id,
          quantity: 100,
        },
      ],
    },
    admin
  );

  await t(
    "an order with no items is refused",
    400,
    "POST",
    "/api/food-orders",
    {
      booking_id: booking.booking_id,
      items: [],
    },
    admin
  );

  // =========================================================================
  console.log("\n--- 5. Availability and active-state rules ---");
  // =========================================================================

  await mustCall(
    "make item unavailable",
    200,
    "PATCH",
    `/api/menu/items/${item.menu_item_id}/availability`,
    {
      is_available: false,
    },
    admin,
    ["menu_item_id"]
  );

  await t(
    "an unavailable item cannot be ordered",
    400,
    "POST",
    "/api/food-orders",
    {
      booking_id: booking.booking_id,
      items: [
        {
          menu_item_id: item.menu_item_id,
          quantity: 1,
        },
      ],
    },
    admin
  );

  await mustCall(
    "make item available again",
    200,
    "PATCH",
    `/api/menu/items/${item.menu_item_id}/availability`,
    {
      is_available: true,
    },
    admin,
    ["menu_item_id"]
  );

  const retired = await mustCall(
    "retire the menu item",
    200,
    "PATCH",
    `/api/menu/items/${item.menu_item_id}/status`,
    {
      is_active: false,
    },
    admin,
    ["menu_item_id"]
  );

  check(
    "retired item is inactive and unavailable",
    retired.is_active === false &&
    retired.is_available === false,
    JSON.stringify(retired)
  );

  await t(
    "a retired item cannot be ordered",
    400,
    "POST",
    "/api/food-orders",
    {
      booking_id: booking.booking_id,
      items: [
        {
          menu_item_id: item.menu_item_id,
          quantity: 1,
        },
      ],
    },
    admin
  );

  const restored = await mustCall(
    "restore the retired menu item",
    200,
    "PATCH",
    `/api/menu/items/${item.menu_item_id}/status`,
    {
      is_active: true,
    },
    admin,
    ["menu_item_id"]
  );

  check(
    "restored item is active and available",
    restored.is_active === true &&
    restored.is_available === true,
    JSON.stringify(restored)
  );

  // =========================================================================
  console.log("\n--- 6. Multiple order lines ---");
  // =========================================================================

  const multi = await mustCall(
    "create an order with multiple lines",
    201,
    "POST",
    "/api/food-orders",
    {
      booking_id: booking.booking_id,
      items: [
        {
          menu_item_id: item.menu_item_id,
          quantity: 3,
        },
        {
          menu_item_id: item.menu_item_id,
          quantity: 1,
        },
      ],
    },
    admin,
    ["order_id"]
  );

  check(
    "multi-line total is 4 x 35 = 140",
    Number(multi.total_amount) === 140 &&
    multi.items?.length === 2,
    JSON.stringify(multi)
  );

  // =========================================================================
  console.log("\n--- 7. Category active-state rule ---");
  // =========================================================================

  const inactiveCategory = await mustCall(
    "deactivate the test category",
    200,
    "PATCH",
    `/api/menu/categories/${cat.category_id}/status`,
    {
      is_active: false,
    },
    admin,
    ["category_id"]
  );

  check(
    "category is inactive",
    inactiveCategory.is_active === false,
    JSON.stringify(inactiveCategory)
  );

  await t(
    "an item in an inactive category cannot be ordered",
    400,
    "POST",
    "/api/food-orders",
    {
      booking_id: booking.booking_id,
      items: [
        {
          menu_item_id: item.menu_item_id,
          quantity: 1,
        },
      ],
    },
    admin
  );

  const activeCategory = await mustCall(
    "reactivate the test category",
    200,
    "PATCH",
    `/api/menu/categories/${cat.category_id}/status`,
    {
      is_active: true,
    },
    admin,
    ["category_id"]
  );

  check(
    "category is active again",
    activeCategory.is_active === true,
    JSON.stringify(activeCategory)
  );

  // =========================================================================
  console.log("\n--- 8. Historical price integrity (mandatory) ---");
  // =========================================================================

  const historicalItem = await mustCall(
    "create historical-price test item",
    201,
    "POST",
    "/api/menu/items",
    {
      category_id: cat.category_id,
      name: `Hist ${tag}`,
      price: 100,
    },
    admin,
    ["menu_item_id"]
  );

  const oldOrder = await mustCall(
    "place order at original price 100",
    201,
    "POST",
    "/api/food-orders",
    {
      booking_id: booking.booking_id,
      items: [
        {
          menu_item_id: historicalItem.menu_item_id,
          quantity: 1,
        },
      ],
    },
    admin,
    ["order_id"]
  );

  check(
    "original order total is 100",
    Number(oldOrder.total_amount) === 100 &&
    assertOrderLine(oldOrder).unit_price === "100.00",
    JSON.stringify(oldOrder)
  );

  const changedHistoricalItem = await mustCall(
    "management changes menu price to 150",
    200,
    "PUT",
    `/api/menu/items/${historicalItem.menu_item_id}`,
    {
      price: 150,
    },
    admin,
    ["menu_item_id"]
  );

  check(
    "menu item now costs 150.00",
    changedHistoricalItem.price === "150.00",
    changedHistoricalItem.price
  );

  // Re-fetch the original order from the API.
  const refetched = await mustCall(
    "fetch the old order again",
    200,
    "GET",
    `/api/food-orders/${oldOrder.order_id}`,
    undefined,
    admin,
    ["order_id"]
  );

  const oldLine = assertOrderLine(refetched);

  check(
    "OLD order still shows 100, not 150",
    Number(refetched.total_amount) === 100 &&
    oldLine.unit_price === "100.00",
    `total=${refetched.total_amount}, unit=${oldLine.unit_price}`
  );

  // A new order must use the new menu price.
  const newOrder = await mustCall(
    "place a NEW order at updated price",
    201,
    "POST",
    "/api/food-orders",
    {
      booking_id: booking.booking_id,
      items: [
        {
          menu_item_id: historicalItem.menu_item_id,
          quantity: 1,
        },
      ],
    },
    admin,
    ["order_id"]
  );

  const newLine = assertOrderLine(newOrder);

  check(
    "NEW order uses price 150",
    Number(newOrder.total_amount) === 150 &&
    newLine.unit_price === "150.00",
    JSON.stringify(newOrder)
  );

  check(
    "old and new orders coexist with their own prices",
    Number(refetched.total_amount) === 100 &&
    Number(newOrder.total_amount) === 150,
    `old=${refetched.total_amount}, new=${newOrder.total_amount}`
  );

  // =========================================================================
  console.log("\n--- 9. Final result ---");
  // =========================================================================

  console.log("=".repeat(46));
  console.log(`PASSED: ${passed}   FAILED: ${failed}`);
  console.log("=".repeat(46));

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("\nMenu test aborted:");
  console.error(err);
  process.exitCode = 1;
});
