
import { BASE, signIn } from "./test-helpers.js";

let passed = 0;
let failed = 0;

async function raw(method, path, body, token) {
    const response = await fetch(`${BASE}${path}`, {
        method,
        headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

    const text = await response.text();

    let data = null;
    try {
        data = text ? JSON.parse(text) : null;
    } catch {
        data = text;
    }

    return {
        status: response.status,
        data,
    };
}

function check(name, condition, detail = "") {
    if (condition) {
        passed++;
        console.log(`PASS  ${name}`);
    } else {
        failed++;
        console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
    }
}

const tag = Date.now().toString().slice(-8);
const defaultUnits = [
    "pieces",
    "bottles",
    "kg",
    "g",
    "litre",
    "ml",
    "box",
    "pack",
    "roll",
    "set",
    "dozen",
    "pair",
];

async function run() {
    console.log(`\nTesting inventory module at ${BASE}\n`);

    // --------------------------------------------------
    // 1. Authentication
    // --------------------------------------------------

    const unauthenticated = await raw("GET", "/api/inventory");

    check(
        "Inventory list requires authentication",
        unauthenticated.status === 401
    );

    const admin = await signIn();

    const tokenA =
        typeof admin === "string"
            ? admin
            : admin?.token || admin?.accessToken;

    check("Original hotel Admin login", Boolean(tokenA));

    if (!tokenA) {
        throw new Error("Admin token not found in signIn() response.");
    }

    // --------------------------------------------------
    // 2. Register second hotel
    // --------------------------------------------------

    const hotelBEmail = `inventory-${tag}@example.com`;
    const hotelBPassword = "InventoryTest@123";

    const registerB = await raw("POST", "/api/auth/register", {
        hotel_name: `Inventory Test Hotel ${tag}`,
        full_name: "Inventory Test Admin",
        email: hotelBEmail,
        password: hotelBPassword,
    });

    check(
        "Second hotel registration",
        registerB.status === 201 || registerB.status === 200
    );

    const loginB = await raw("POST", "/api/auth/login", {
        email: hotelBEmail,
        password: hotelBPassword,
    });

    const tokenB = loginB.data?.token;

    check("Second hotel Admin login", Boolean(tokenB));

    if (!tokenB) {
        throw new Error("Second hotel login failed. Cannot continue tenant tests.");
    }

    // --------------------------------------------------
    // 3. Default inventory units
    // --------------------------------------------------

    const unitsA = await raw("GET", "/api/inventory/units", undefined, tokenA);
    const unitsB = await raw("GET", "/api/inventory/units", undefined, tokenB);

    console.log("\nDEBUG unitsA:", JSON.stringify(unitsA.data, null, 2));
    console.log("\nDEBUG unitsB:", JSON.stringify(unitsB.data, null, 2));

    const namesA = (Array.isArray(unitsA.data) ? unitsA.data : [])
        .map((unit) => unit.unit_name)
        .sort();

    const namesB = (Array.isArray(unitsB.data) ? unitsB.data : [])
        .map((unit) => unit.unit_name)
        .sort();

    check(
        "Original hotel has all 12 default units",
        defaultUnits.every((unit) => namesA.includes(unit))
    );

    check(
        "New hotel has all 12 default units",
        defaultUnits.every((unit) => namesB.includes(unit))
    );

    check(
        "Default units are marked as predefined",
        (unitsA.data || [])
            .filter((unit) => defaultUnits.includes(unit.unit_name))
            .every((unit) => unit.is_custom === false)
    );

    // --------------------------------------------------
    // 4. Custom inventory units
    // --------------------------------------------------

    const customUnit = `unit${tag.slice(-5)}`;

    const createUnit = await raw(
        "POST",
        "/api/inventory/units",
        { unit_name: customUnit },
        tokenA
    );

    check("Admin can create custom inventory unit", createUnit.status === 201);

    const duplicateUnit = await raw(
        "POST",
        "/api/inventory/units",
        { unit_name: customUnit },
        tokenA
    );

    check(
        "Duplicate custom unit is rejected",
        duplicateUnit.status === 409
    );

    const unitsBAfter = await raw(
        "GET",
        "/api/inventory/units",
        undefined,
        tokenB
    );

    check(
        "Custom unit is not visible to another hotel",
        !(unitsBAfter.data || []).some(
            (unit) => unit.unit_name === customUnit
        )
    );


    // --------------------------------------------------
    // 5. Create inventory items
    // --------------------------------------------------

    const itemAName = `Inventory Item A ${tag}`;
    const itemBName = `Inventory Item B ${tag}`;

    const createA = await raw(
        "POST",
        "/api/inventory",
        {
            item_name: itemAName,
            unit: "pieces",
            quantity: 10,
            minimum_stock: 5,
            supplier: "Test Supplier",
            hotel_id: 999999,
        },
        tokenA
    );

    const itemA = createA.data?.item || createA.data;
    const itemAId = itemA?.item_id;

    check(
        "Inventory item creation succeeds",
        createA.status === 201 && Boolean(itemAId)
    );

    check(
        "Client cannot spoof inventory hotel_id",
        itemA?.hotel_id !== 999999
    );

    check(
        "Opening stock is saved on item creation",
        Number(itemA?.quantity) === 10
    );

    const createB = await raw(
        "POST",
        "/api/inventory",
        {
            item_name: itemBName,
            unit: "pieces",
            quantity: 3,
            minimum_stock: 5,
        },
        tokenB
    );


    console.log("\nDEBUG createA:", JSON.stringify(createA, null, 2));
    console.log("\nDEBUG createB:", JSON.stringify(createB, null, 2));

    const itemB = createB.data?.item || createB.data;
    const itemBId = itemB?.item_id;

    check(
        "Second hotel can create its own inventory item",
        createB.status === 201 && Boolean(itemBId)
    );

    // --------------------------------------------------
    // 6. Unit validation
    // --------------------------------------------------

    const invalidUnit = await raw(
        "POST",
        "/api/inventory",
        {
            item_name: `Invalid Unit Item ${tag}`,
            unit: "unknown-unit",
            quantity: 1,
            minimum_stock: 0,
        },
        tokenA
    );

    check(
        "Unknown inventory unit is rejected",
        invalidUnit.status >= 400 && invalidUnit.status < 500
    );

    const foreignUnit = await raw(
        "POST",
        "/api/inventory",
        {
            item_name: `Foreign Unit Item ${tag}`,
            unit: customUnit,
            quantity: 1,
            minimum_stock: 0,
        },
        tokenB
    );

    // Then: Hotel B can independently create the same unit name
    check(
        "Unit belonging to another hotel cannot be used",
        foreignUnit.status >= 400 && foreignUnit.status < 500
    );

       const sameUnitInB = await raw(
        "POST",
        "/api/inventory/units",
        { unit_name: customUnit },
        tokenB
    );

    check(
        "Another hotel can independently create the same unit name",
        sameUnitInB.status === 201
    );

    // --------------------------------------------------
    // 7. Inventory list and low stock
    // --------------------------------------------------

    const listA = await raw("GET", "/api/inventory", undefined, tokenA);
    const listB = await raw("GET", "/api/inventory", undefined, tokenB);

    check(
        "Original hotel can list its inventory",
        listA.status === 200 &&
        (listA.data || []).some((item) => item.item_id === itemAId)
    );

    check(
        "Second hotel cannot see original hotel's item",
        !(listB.data || []).some((item) => item.item_id === itemAId)
    );

    const lowStockB = await raw(
        "GET",
        "/api/inventory/low-stock",
        undefined,
        tokenB
    );

    check(
        "Low-stock list is available",
        lowStockB.status === 200 && Array.isArray(lowStockB.data)
    );

    check(
        "Low-stock list includes second hotel's low-stock item",
        (lowStockB.data || []).some((item) => item.item_id === itemBId)
    );

    // --------------------------------------------------
    // 8. Get and update item
    // --------------------------------------------------

    const getA = await raw(
        "GET",
        `/api/inventory/${itemAId}`,
        undefined,
        tokenA
    );

    check(
        "Hotel can retrieve its own inventory item",
        getA.status === 200
    );

    const updateA = await raw(
        "PUT",
        `/api/inventory/${itemAId}`,
        {
            item_name: `Updated Inventory Item ${tag}`,
            minimum_stock: 8,
            supplier: "Updated Supplier",
        },
        tokenA
    );

    check("Inventory item can be updated", updateA.status === 200);

    const quantityUpdate = await raw(
        "PUT",
        `/api/inventory/${itemAId}`,
        { quantity: 999 },
        tokenA
    );

    check(
        "Quantity cannot be changed through normal update",
        quantityUpdate.status >= 400 && quantityUpdate.status < 500
    );

    // --------------------------------------------------
    // 9. Opening stock movement history
    // --------------------------------------------------

    const historyA = await raw(
        "GET",
        `/api/inventory/${itemAId}/movements`,
        undefined,
        tokenA
    );

    check(
        "Inventory movement history is available",
        historyA.status === 200 && Array.isArray(historyA.data)
    );

    check(
        "Opening stock movement is recorded",
        (historyA.data || []).length >= 1
    );

    // --------------------------------------------------
    // 10. Stock adjustments
    // --------------------------------------------------

    const addStock = await raw(
        "PATCH",
        `/api/inventory/${itemAId}/adjust`,
        {
            change: 5,
            reason: "Test stock delivery",
        },
        tokenA
    );

    const adjustedItem = addStock.data?.item || addStock.data;

    check(
        "Positive stock adjustment succeeds",
        addStock.status === 200 &&
        Number(adjustedItem?.quantity) === 15
    );

    const removeStock = await raw(
        "PATCH",
        `/api/inventory/${itemAId}/adjust`,
        {
            change: -2,
            reason: "Test stock usage",
        },
        tokenA
    );

    const reducedItem = removeStock.data?.item || removeStock.data;

    check(
        "Negative adjustment reduces stock",
        removeStock.status === 200 &&
        Number(reducedItem?.quantity) === 13
    );

    const negativeStock = await raw(
        "PATCH",
        `/api/inventory/${itemAId}/adjust`,
        {
            change: -100,
            reason: "Should fail",
        },
        tokenA
    );

    check(
        "Adjustment cannot make stock negative",
        negativeStock.status >= 400 && negativeStock.status < 500
    );

    const zeroAdjustment = await raw(
        "PATCH",
        `/api/inventory/${itemAId}/adjust`,
        {
            change: 0,
            reason: "Zero adjustment",
        },
        tokenA
    );

    check(
        "Zero stock adjustment is rejected",
        zeroAdjustment.status >= 400 && zeroAdjustment.status < 500
    );

    const missingReason = await raw(
        "PATCH",
        `/api/inventory/${itemAId}/adjust`,
        { change: 1 },
        tokenA
    );

    check(
        "Adjustment without reason is rejected",
        missingReason.status >= 400 && missingReason.status < 500
    );

    // --------------------------------------------------
    // 11. Verify updated stock and movement count
    // --------------------------------------------------

    const finalItem = await raw(
        "GET",
        `/api/inventory/${itemAId}`,
        undefined,
        tokenA
    );

    const finalData = finalItem.data?.item || finalItem.data;

    check(
        "Stock remains correct after valid and invalid adjustments",
        Number(finalData?.quantity) === 13
    );

    const finalHistory = await raw(
        "GET",
        `/api/inventory/${itemAId}/movements`,
        undefined,
        tokenA
    );

    check(
        "Successful adjustments are recorded in movement history",
        (finalHistory.data || []).length >= 3
    );

    // --------------------------------------------------
    // 12. Cross-tenant access protection
    // --------------------------------------------------

    const crossGet = await raw(
        "GET",
        `/api/inventory/${itemAId}`,
        undefined,
        tokenB
    );

    check("Other hotel cannot retrieve item", crossGet.status === 404);

    const crossHistory = await raw(
        "GET",
        `/api/inventory/${itemAId}/movements`,
        undefined,
        tokenB
    );

    check(
        "Other hotel cannot retrieve movement history",
        crossHistory.status === 404
    );

    const crossUpdate = await raw(
        "PUT",
        `/api/inventory/${itemAId}`,
        { item_name: "Cross Tenant Update" },
        tokenB
    );

    check("Other hotel cannot update item", crossUpdate.status === 404);

    const crossAdjust = await raw(
        "PATCH",
        `/api/inventory/${itemAId}/adjust`,
        { change: 5, reason: "Cross tenant attempt" },
        tokenB
    );

    check("Other hotel cannot adjust item", crossAdjust.status === 404);

    const crossDelete = await raw(
        "DELETE",
        `/api/inventory/${itemAId}`,
        undefined,
        tokenB
    );

    check("Other hotel cannot delete item", crossDelete.status === 404);

    // --------------------------------------------------
    // 13. Delete protection
    // --------------------------------------------------

    const deleteWithHistory = await raw(
        "DELETE",
        `/api/inventory/${itemAId}`,
        undefined,
        tokenA
    );

    check(
        "Item with movement history cannot be deleted",
        deleteWithHistory.status >= 400 && deleteWithHistory.status < 500
    );

    const stillExists = await raw(
        "GET",
        `/api/inventory/${itemAId}`,
        undefined,
        tokenA
    );

    check(
        "Item remains available after protected delete",
        stillExists.status === 200
    );

    // Create an item without opening stock movements.
    const zeroItemResponse = await raw(
        "POST",
        "/api/inventory",
        {
            item_name: `Zero Stock Delete Item ${tag}`,
            unit: "pieces",
            quantity: 0,
            minimum_stock: 0,
        },
        tokenA
    );

    const zeroItem = zeroItemResponse.data?.item || zeroItemResponse.data;

    check(
        "Zero-stock item can be created",
        zeroItemResponse.status === 201 && Boolean(zeroItem?.item_id)
    );

    if (zeroItem?.item_id) {
        const deleteZero = await raw(
            "DELETE",
            `/api/inventory/${zeroItem.item_id}`,
            undefined,
            tokenA
        );

        check(
            "Item without movement history can be deleted",
            deleteZero.status === 204
        );
    }

    // --------------------------------------------------
    // 14. Final result
    // --------------------------------------------------

    console.log("\n----------------------------------------");
    console.log(`FINAL: ${passed} passed, ${failed} failed`);
    console.log("----------------------------------------\n");

    if (failed > 0) {
        process.exitCode = 1;
    }
}

run().catch((error) => {
    console.error("\nInventory test crashed:", error);
    process.exitCode = 1;
});
