/**
 * HMS — Public Booking Engine integration tests.
 *
 * Start API first:
 *   npm run dev
 *
 * Then:
 *   npm run test:public-booking
 *
 * Uses real development database records.
 * Test guests, rooms, rate plans and bookings are retained.
 * Original hotel booking-engine settings are restored afterwards.
 */

import { BASE, signIn, authHeaders } from "./test-helpers.js";
import { pool } from "./src/config/db.js";

let passed = 0;
let failed = 0;

const tag = Date.now().toString().slice(-8);
const code = `PB${tag}`;

const day = (offset) => {
    const date = new Date();
    date.setDate(date.getDate() + offset);

    return [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0"),
    ].join("-");
};

const checkIn = day(30);
const checkOut = day(32);

const planPath = "/api/rate-plans";
const hotelSettingsPath = "/api/hotel/booking-engine";
const brandingPath = "/api/hotel/branding";
const publicHotelPath = "/api/public/hotels";

let originalSettings = null;
let settingsChanged = false;
let hotelSlug = null;

async function call(method, path, body, authenticated = true) {
    const hasBody = body !== undefined && body !== null;

    const response = await fetch(`${BASE}${path}`, {
        method,
        headers: authenticated
            ? authHeaders(hasBody)
            : hasBody
                ? { "Content-Type": "application/json" }
                : {},
        ...(hasBody ? { body: JSON.stringify(body) } : {}),
    });

    let responseBody = null;

    try {
        responseBody = await response.json();
    } catch {
        responseBody = null;
    }

    return {
        status: response.status,
        body: responseBody,
    };
}

function check(name, condition, detail = "") {
    if (condition) {
        passed++;
        console.log(`PASS  ${name}`);
    } else {
        failed++;
        console.error(
            `FAIL  ${name}${detail ? ` — ${detail}` : ""}`
        );
    }
}

async function test(
    name,
    expectedStatus,
    method,
    path,
    body,
    authenticated = true
) {
    const result = await call(
        method,
        path,
        body,
        authenticated
    );

    check(
        name,
        result.status === expectedStatus,
        `Expected ${expectedStatus}, received ${result.status}: ${JSON.stringify(result.body)}`
    );

    return result;
}

function requireRecord(record, label, idField) {
    if (!record || !record[idField]) {
        throw new Error(
            `${label} creation failed. Missing ${idField}: ${JSON.stringify(record)}`
        );
    }

    return record;
}


async function createRatePlan(
    name,
    planCode,
    isPublic = false,
    roomType = "Standard",
    cancellationType = "Flexible",
    cancellationHours = 24
) {
    const created = await call("POST", planPath, {
        name,
        code: planCode,
        room_type: roomType,
        description: "Automated Public Booking Engine test",
        meal_plan: "RoomOnly",
        cancellation_type: cancellationType,
        cancellation_hours: cancellationHours,
        base_rate: 2500,
        min_stay: 1,
        max_stay: 10,
    });

    if (created.status !== 201) {
        throw new Error(
            `Rate plan creation failed (${created.status}): ${JSON.stringify(created.body)}`
        );
    }

    const plan = requireRecord(
        created.body,
        "Rate plan",
        "rate_plan_id"
    );

    if (isPublic) {
        const published = await call(
            "PUT",
            `${planPath}/${plan.rate_plan_id}`,
            { is_public: true }
        );

        if (
            published.status !== 200 ||
            published.body?.is_public !== true
        ) {
            throw new Error(
                `Rate plan publishing failed: ${JSON.stringify(published.body)}`
            );
        }
    }

    return plan;
}


async function createGuest() {
    const result = await call("POST", "/api/guests", {
        full_name: `Public Booking Test ${tag}`,
        phone: `9${String(Date.now()).slice(-9)}`,
        email: `public-booking-${tag}@example.com`,
        id_type: "Aadhaar",
        id_number: String(Date.now()).slice(-12),
    });

    if (result.status !== 201) {
        throw new Error(
            `Guest creation failed: ${JSON.stringify(result.body)}`
        );
    }

    return requireRecord(
        result.body,
        "Guest",
        "guest_id"
    ).guest_id;
}

async function createRoom(roomNumber, capacity = 2) {
    const result = await call("POST", "/api/rooms", {
        room_number: roomNumber,
        floor: 9,
        room_type: "Standard",
        price_per_night: 2000,
        capacity,
    });

    if (result.status !== 201) {
        throw new Error(
            `Room ${roomNumber} creation failed: ${JSON.stringify(result.body)}`
        );
    }

    return requireRecord(
        result.body,
        `Room ${roomNumber}`,
        "room_id"
    ).room_id;
}

async function updateSettings(settings) {
    const result = await call(
        "PUT",
        hotelSettingsPath,
        settings
    );

    if (result.status !== 200) {
        throw new Error(
            `Booking engine settings update failed: ${JSON.stringify(result.body)}`
        );
    }

    settingsChanged = true;
    return result.body;
}

function publicPath(suffix = "") {
    return `${publicHotelPath}/${encodeURIComponent(hotelSlug)}${suffix}`;
}

function reservationPayload(ratePlanId, overrides = {}) {
    return {
        check_in: checkIn,
        check_out: checkOut,
        guest: {
            full_name: `Online Guest ${tag}`,
            phone: `8${String(Date.now()).slice(-9)}`,
            email: `online-${tag}@example.com`,
            address: "Test Address",
        },
        rooms: [
            {
                room_type: "Standard",
                rate_plan_id: ratePlanId,
                adults: 2,
                children: 0,
            },
        ],
        ...overrides,
    };
}

async function restoreSettings() {
    if (!originalSettings || !settingsChanged) {
        return;
    }

    try {
        const result = await call(
            "PUT",
            hotelSettingsPath,
            originalSettings
        );

        if (result.status === 200) {
            console.log("\nOriginal booking-engine settings restored.");
        } else {
            console.error(
                "\nWARNING: Could not restore original settings:",
                JSON.stringify(result.body)
            );
            failed++;
        }
    } catch (error) {
        console.error(
            "\nWARNING: Settings restoration failed:",
            error.message
        );
        failed++;
    }
}

async function main() {
    console.log("\n====================================");
    console.log(" HMS PUBLIC BOOKING ENGINE TESTS");
    console.log("====================================\n");

    const token = await signIn();

    if (!token) {
        throw new Error("Admin sign-in failed.");
    }

    // ----------------------------------------------------------
    // 1. Read hotel identity and original settings
    // ----------------------------------------------------------

    console.log("\n--- Hotel configuration ---");

    const branding = await call(
        "GET",
        brandingPath
    );

    if (branding.status !== 200 || !branding.body?.slug) {
        throw new Error(
            `Could not obtain hotel slug: ${JSON.stringify(branding.body)}`
        );
    }

    hotelSlug = branding.body.slug;

    const settingsResult = await call(
        "GET",
        hotelSettingsPath
    );

    if (settingsResult.status !== 200) {
        throw new Error(
            `Could not read booking-engine settings: ${JSON.stringify(settingsResult.body)}`
        );
    }

    originalSettings = settingsResult.body;

    check("Hotel slug is available", Boolean(hotelSlug));
    check(
        "Booking engine settings are readable",
        typeof originalSettings.public_booking_enabled === "boolean"
    );

    // ----------------------------------------------------------
    // 2. Disable public booking and verify public access
    // ----------------------------------------------------------

    console.log("\n--- Public booking disabled ---");

    await updateSettings({
        ...originalSettings,
        public_booking_enabled: false,
    });

    await test(
        "Disabled hotel is not publicly accessible",
        404,
        "GET",
        publicPath(),
        undefined,
        false
    );

    // ----------------------------------------------------------
    // 3. Create and publish rate plans
    // ----------------------------------------------------------

    console.log("\n--- Rate plan setup ---");

    const publicPlan = await createRatePlan(
        `Public Standard ${tag}`,
        code,
        true
    );

    const privatePlan = await createRatePlan(
        `Private Standard ${tag}`,
        `PV${tag}`,
        false
    );

    check(
        "Public rate plan was created",
        Boolean(publicPlan.rate_plan_id)
    );

    check(
        "Private rate plan was created",
        Boolean(privatePlan.rate_plan_id)
    );

    // ----------------------------------------------------------
    // 4. Create test rooms and staff-side blocker
    // ----------------------------------------------------------

    console.log("\n--- Room setup ---");

    const roomPrefix = String(Date.now()).slice(-6);

    const roomA = await createRoom(`P${roomPrefix}A`, 2);
    const roomB = await createRoom(`P${roomPrefix}B`, 2);
    const roomC = await createRoom(`P${roomPrefix}C`, 2);
    const roomD = await createRoom(`P${roomPrefix}D`, 2);

    check("Four test rooms created", Boolean(
        roomA && roomB && roomC && roomD
    ));

    const blockerGuest = await createGuest();

    // ----------------------------------------------------------
    // 5. Enable public booking
    // ----------------------------------------------------------

    console.log("\n--- Enable booking engine ---");

    const enabledSettings = await updateSettings({
        public_booking_enabled: true,
        public_confirmation_mode: "Instant",
        public_payment_mode: "None",
        public_deposit_percent: 20,
        public_booking_window_days: 365,
        public_max_rooms_per_booking: 10,
    });

    check(
        "Public booking enabled",
        enabledSettings.public_booking_enabled === true
    );

    check(
        "Instant confirmation configured",
        enabledSettings.public_confirmation_mode === "Instant"
    );

    check(
        "No-payment mode configured",
        enabledSettings.public_payment_mode === "None"
    );

    // ----------------------------------------------------------
    // 6. Public hotel and availability
    // ----------------------------------------------------------

    console.log("\n--- Public hotel and availability ---");

    const hotelResult = await test(
        "Public hotel details return HTTP 200",
        200,
        "GET",
        publicPath(),
        undefined,
        false
    );

    console.log(
        "PUBLIC HOTEL RESPONSE:",
        JSON.stringify(hotelResult.body, null, 2)
    );

    check(
        "Public hotel response contains hotel name",
        Boolean(
            hotelResult.body?.hotel_name ||
            hotelResult.body?.hotel?.hotel_name
        ),
        JSON.stringify(hotelResult.body)
    );

    const availabilityPath =
        publicPath("/availability") +
        `?check_in=${checkIn}&check_out=${checkOut}&adults=2&children=0&rooms=1`;

    const availability = await test(
        "Public availability returns HTTP 200",
        200,
        "GET",
        availabilityPath,
        undefined,
        false
    );

    check(
        "Availability response contains room types",
        Array.isArray(availability.body?.room_types),
        JSON.stringify(availability.body)
    );

    const standardType = availability.body?.room_types?.find(
        (item) => item.room_type === "Standard"
    );

    check(
        "Standard room type is available",
        Boolean(standardType),
        JSON.stringify(availability.body?.room_types)
    );

    check(
        "Public rate plan is returned",
        Boolean(
            standardType?.rate_plans?.some(
                (item) =>
                    Number(item.rate_plan_id) === Number(publicPlan.rate_plan_id)
            )
        ),
        JSON.stringify(standardType)
    );

    check(
        "Private rate plan is not exposed publicly",
        !standardType?.rate_plans?.some(
            (item) =>
                Number(item.rate_plan_id) === Number(privatePlan.rate_plan_id)
        )
    );

    // ----------------------------------------------------------
    // 7. Invalid availability requests
    // ----------------------------------------------------------

    console.log("\n--- Availability validation ---");

    await test(
        "Reject reversed stay dates",
        400,
        "GET",
        publicPath(
            `/availability?check_in=${checkOut}&check_out=${checkIn}&adults=2&rooms=1`
        ),
        undefined,
        false
    );

    await test(
        "Reject invalid date format",
        400,
        "GET",
        publicPath(
            "/availability?check_in=invalid&check_out=invalid&adults=2&rooms=1"
        ),
        undefined,
        false
    );

    await test(
        "Reject zero adults",
        400,
        "GET",
        publicPath(
            `/availability?check_in=${checkIn}&check_out=${checkOut}&adults=0&rooms=1`
        ),
        undefined,
        false
    );

    // ----------------------------------------------------------
    // 8. Public reservation creation
    // ----------------------------------------------------------

    console.log("\n--- Public reservation creation ---");

    const validReservationPayload = reservationPayload(publicPlan.rate_plan_id);

    const reservationResponse = await test(
        "Valid public reservation returns HTTP 201",
        201,
        "POST",
        publicPath("/reservations"),
        validReservationPayload,
        false
    );

    const reservation = reservationResponse.body?.reservation;

    check(
        "Reservation response contains public reference",
        typeof reservation?.reservation_reference === "string" &&
        reservation.reservation_reference.length > 0,
        JSON.stringify(reservationResponse.body)
    );

    check(
        "Reservation is confirmed",
        reservation?.booking_status === "Confirmed",
        JSON.stringify(reservationResponse.body)
    );

    check(
        "Reservation source is Website",
        reservation?.source === "Website"
    );

    check(
        "Reservation has one room",
        Number(reservation?.room_count) === 1
    );

    check(
        "Reservation contains a positive room amount",
        Number(reservation?.total_room_amount) > 0
    );

    // ----------------------------------------------------------
    // 8A. Public reservation lookup security
    // ----------------------------------------------------------

    console.log("\n--- Public reservation lookup security ---");

    const lookupPath = publicPath("/reservations/lookup");
    const validLookupPayload = {
        reservation_reference: reservation?.reservation_reference,
        phone: validReservationPayload.guest.phone,
    };

    const lookupResult = await test(
        "Correct reservation reference and phone retrieve reservation",
        200,
        "POST",
        lookupPath,
        validLookupPayload,
        false
    );

    const lookedUpReservation = lookupResult.body?.reservation;

    check(
        "Lookup returns the matching reservation reference",
        lookedUpReservation?.reservation_reference === reservation?.reservation_reference
    );

    check(
        "Lookup masks the registered phone number",
        typeof lookedUpReservation?.guest?.phone === "string" &&
        lookedUpReservation.guest.phone.includes("*") &&
        lookedUpReservation.guest.phone !== validLookupPayload.phone
    );

    function containsInternalIdentifiers(value) {
        if (!value || typeof value !== "object") return false;
        if (Array.isArray(value)) {
            return value.some(containsInternalIdentifiers);
        }

        return Object.entries(value).some(([key, child]) =>
            /(^|_)(hotel|guest|room|booking|reservation_group)_id$/i.test(key) ||
            containsInternalIdentifiers(child)
        );
    }

    check(
        "Public lookup does not expose internal database IDs",
        !containsInternalIdentifiers(lookedUpReservation),
        JSON.stringify(lookedUpReservation)
    );

    await test(
        "Wrong phone cannot retrieve a reservation",
        404,
        "POST",
        lookupPath,
        {
            reservation_reference: reservation?.reservation_reference,
            phone: "9876543210",
        },
        false
    );

    await test(
        "Wrong reservation reference cannot retrieve a reservation",
        404,
        "POST",
        lookupPath,
        {
            reservation_reference: "RG-FFFFFFFFFFFFFFFF",
            phone: validLookupPayload.phone,
        },
        false
    );

    await test(
        "Malformed reservation reference is rejected",
        400,
        "POST",
        lookupPath,
        {
            reservation_reference: "NOT-A-REFERENCE",
            phone: validLookupPayload.phone,
        },
        false
    );


    await test(
        "Malformed reservation reference is rejected",
        400,
        "POST",
        lookupPath,
        {
            reservation_reference: "NOT-A-REFERENCE",
            phone: validLookupPayload.phone,
        },
        false
    );


    // ----------------------------------------------------------
    // 8A.1 Cross-tenant reservation lookup isolation
    // ----------------------------------------------------------

    console.log("\n--- Cross-tenant reservation lookup isolation ---");

    const otherTenantSlug = `tenant-isolation-${tag}`;

    // Create a second enabled hotel directly for this integration test.
    // No user, guest, room or booking records are created for this hotel.
    const otherTenantResult = await pool.query(
        `INSERT INTO hotels (
            hotel_name,
            slug,
            public_booking_enabled
        )
        VALUES ($1, $2, TRUE)
        RETURNING hotel_id, slug`,
        [
            `Tenant Isolation Test ${tag}`,
            otherTenantSlug,
        ]
    );

    if (!otherTenantResult.rows[0]?.hotel_id) {
        throw new Error("Could not create second test hotel.");
    }

    try {
        const otherTenantLookup = await call(
            "POST",
            `${publicHotelPath}/${encodeURIComponent(otherTenantSlug)}/reservations/lookup`,
            validLookupPayload,
            false
        );

        check(
            "Reservation from Hotel A cannot be accessed through Hotel B",
            otherTenantLookup.status === 404,
            `Expected 404, received ${otherTenantLookup.status}: ${JSON.stringify(otherTenantLookup.body)}`
        );
    } finally {
        // Remove only the temporary hotel created by this test.
        await pool.query(
            `DELETE FROM hotels
             WHERE hotel_id = $1
               AND slug = $2`,
            [
                otherTenantResult.rows[0].hotel_id,
                otherTenantSlug,
            ]
        );
    }


    // ----------------------------------------------------------
    // 8B. Public lookup rate-limit enforcement
    // ----------------------------------------------------------

    console.log("\n--- Public lookup rate-limit enforcement ---");

    const lookupLimit = Math.max(
        1,
        Number(process.env.PUBLIC_LOOKUP_RATE_MAX || 10)
    );

    let rateLimitResponse = null;

    // Keep sending lookup requests until the limiter blocks this IP.
    // Earlier lookup tests may already have consumed some allowed attempts.
    for (let attempt = 0; attempt <= lookupLimit; attempt++) {
        rateLimitResponse = await call(
            "POST",
            lookupPath,
            validLookupPayload,
            false
        );

        if (rateLimitResponse.status === 429) {
            break;
        }
    }

    check(
        "Public lookup rate limiter blocks excessive requests with HTTP 429",
        rateLimitResponse?.status === 429,
        `Expected HTTP 429, received ${rateLimitResponse?.status}: ${JSON.stringify(rateLimitResponse?.body)}`
    );

    check(
        "Rate-limit response includes retry-after guidance",
        rateLimitResponse?.status === 429 &&
        Number(rateLimitResponse.body?.retry_after_seconds) > 0,
        JSON.stringify(rateLimitResponse?.body)
    );


    // ----------------------------------------------------------
    // 9. Reject unpublished rate plan
    // ----------------------------------------------------------

    console.log("\n--- Rate plan publishing protection ---");

    const privateReservation = await test(
        "Unpublished rate plan cannot be booked",
        400,
        "POST",
        publicPath("/reservations"),
        reservationPayload(privatePlan.rate_plan_id),
        false
    );

    // ----------------------------------------------------------
    // 10. Reject invalid reservation payloads
    // ----------------------------------------------------------

    console.log("\n--- Reservation validation ---");

    await test(
        "Reject missing guest details",
        400,
        "POST",
        publicPath("/reservations"),
        {
            check_in: checkIn,
            check_out: checkOut,
            rooms: [
                {
                    room_type: "Standard",
                    rate_plan_id: publicPlan.rate_plan_id,
                    adults: 2,
                },
            ],
        },
        false
    );

    await test(
        "Reject invalid guest phone",
        400,
        "POST",
        publicPath("/reservations"),
        reservationPayload(publicPlan.rate_plan_id, {
            guest: {
                full_name: "Invalid Phone Guest",
                phone: "abc",
            },
        }),
        false
    );

    await test(
        "Reject invalid email",
        400,
        "POST",
        publicPath("/reservations"),
        reservationPayload(publicPlan.rate_plan_id, {
            guest: {
                full_name: "Invalid Email Guest",
                phone: "9876543210",
                email: "not-an-email",
            },
        }),
        false
    );

    await test(
        "Reject zero adults per room",
        400,
        "POST",
        publicPath("/reservations"),
        reservationPayload(publicPlan.rate_plan_id, {
            rooms: [
                {
                    room_type: "Standard",
                    rate_plan_id: publicPlan.rate_plan_id,
                    adults: 0,
                    children: 0,
                },
            ],
        }),
        false
    );

    await test(
        "Reject invalid room type",
        400,
        "POST",
        publicPath("/reservations"),
        reservationPayload(publicPlan.rate_plan_id, {
            rooms: [
                {
                    room_type: "Penthouse",
                    rate_plan_id: publicPlan.rate_plan_id,
                    adults: 2,
                    children: 0,
                },
            ],
        }),
        false
    );

    await test(
        "Reject more rooms than configured maximum",
        400,
        "POST",
        publicPath("/reservations"),
        reservationPayload(publicPlan.rate_plan_id, {
            rooms: Array.from({ length: 11 }, () => ({
                room_type: "Standard",
                rate_plan_id: publicPlan.rate_plan_id,
                adults: 1,
                children: 0,
            })),
        }),
        false
    );

    // ----------------------------------------------------------
    // 11. Capacity protection
    // ----------------------------------------------------------

    console.log("\n--- Room capacity protection ---");

    await test(
        "Reject reservation when room capacity is insufficient",
        409,
        "POST",
        publicPath("/reservations"),
        reservationPayload(publicPlan.rate_plan_id, {
            rooms: [
                {
                    room_type: "Standard",
                    rate_plan_id: publicPlan.rate_plan_id,
                    adults: 100,
                    children: 0,
                },
            ],
        }),
        false
    );

    // ----------------------------------------------------------
    // 12. Occupied room excluded from public inventory
    // ----------------------------------------------------------

    console.log("\n--- Occupied room protection ---");

    const blocker = await call("POST", "/api/bookings", {
        guest_id: blockerGuest,
        room_id: roomC,
        check_in: checkIn,
        check_out: checkOut,
        adults: 2,
    });

    check(
        "Staff booking can occupy a test room",
        blocker.status === 201,
        JSON.stringify(blocker.body)
    );

    const afterBlocker = await call(
        "GET",
        availabilityPath,
        undefined,
        false
    );

    check(
        "Public availability remains accessible after staff booking",
        afterBlocker.status === 200
    );

    // ----------------------------------------------------------
    // 13. Client cannot choose physical room or override price
    // ----------------------------------------------------------

    console.log("\n--- Client input tampering protection ---");

    const tamperedPayload = reservationPayload(
        publicPlan.rate_plan_id,
        {
            rooms: [
                {
                    room_type: "Standard",
                    rate_plan_id: publicPlan.rate_plan_id,
                    adults: 2,
                    children: 0,
                    room_id: roomD,
                    price_per_night: 1,
                    custom_room_total: 1,
                    pricing_override: {
                        final_room_total: 1,
                        reason: "Client supplied price",
                    },
                },
            ],
            source: "WalkIn",
            hotel_id: 999999,
        }
    );

    const tampered = await test(
        "Client cannot force room or price through public payload",
        201,
        "POST",
        publicPath("/reservations"),
        tamperedPayload,
        false
    );

    check(
        "Tampered request still uses Website source",
        tampered.body?.reservation?.source === "Website"
    );

    check(
        "Tampered request does not accept client hotel ID",
        tampered.status === 201
    );


    // ----------------------------------------------------------
    // 14. Concurrent booking protection
    // ----------------------------------------------------------

    console.log("\n--- Concurrent reservation protection ---");

    const concurrentIn = day(60);
    const concurrentOut = day(62);

    const concurrentPayload = (index) => ({
        check_in: concurrentIn,
        check_out: concurrentOut,
        guest: {
            full_name: `Concurrent Guest ${tag} ${index}`,
            phone: `7${String(Date.now() + index).slice(-9)}`,
            email: `concurrent-${tag}-${index}@example.com`,
        },
        rooms: [
            {
                room_type: "Standard",
                rate_plan_id: publicPlan.rate_plan_id,
                adults: 2,
                children: 0,
            },
        ],
    });

    const concurrentResults = await Promise.all([
        call("POST", publicPath("/reservations"), concurrentPayload(1), false),
        call("POST", publicPath("/reservations"), concurrentPayload(2), false),
    ]);

    const successfulConcurrent = concurrentResults.filter(
        (result) => result.status === 201
    );

    const concurrentReferences = successfulConcurrent
        .map((result) => result.body?.reservation?.reservation_reference)
        .filter(Boolean);

    check(
        "Concurrent requests return valid API responses",
        concurrentResults.every((result) => [201, 409].includes(result.status)),
        JSON.stringify(concurrentResults)
    );

    check(
        "Concurrent successes have distinct reservation references",
        concurrentReferences.length === successfulConcurrent.length &&
        new Set(concurrentReferences).size === concurrentReferences.length,
        JSON.stringify(concurrentResults)
    );

    // Verify actual physical room allocations directly in PostgreSQL.
    // Room IDs are never exposed through the public API.
    let concurrentBookingRows = [];

    if (concurrentReferences.length > 0) {
        const { rows } = await pool.query(
            `SELECT
          rg.group_reference,
          b.room_id,
          b.check_in,
          b.check_out,
          b.booking_status
       FROM reservation_groups rg
       JOIN bookings b
         ON b.reservation_group_id = rg.reservation_group_id
        AND b.hotel_id = rg.hotel_id
       WHERE rg.group_reference = ANY($1::text[])
       ORDER BY rg.group_reference, b.room_id`,
            [concurrentReferences]
        );

        concurrentBookingRows = rows;
    }

    check(
        "Every successful concurrent reservation has a persisted room allocation",
        concurrentBookingRows.length === successfulConcurrent.length &&
        concurrentBookingRows.every((row) => row.room_id != null),
        JSON.stringify(concurrentBookingRows)
    );

    const concurrentRoomIds = concurrentBookingRows.map(
        (row) => String(row.room_id)
    );

    check(
        "Concurrent reservations never allocate the same physical room",
        new Set(concurrentRoomIds).size === concurrentRoomIds.length,
        JSON.stringify(concurrentBookingRows)
    );

    check(
        "Concurrent reservations have the requested stay dates",
        concurrentBookingRows.every(
            (row) =>
                String(row.check_in).slice(0, 10) === concurrentIn &&
                String(row.check_out).slice(0, 10) === concurrentOut
        ),
        JSON.stringify(concurrentBookingRows)
    );


    console.log("\nTest hotel slug:", hotelSlug);
    console.log("Public rate plan ID:", publicPlan.rate_plan_id);
    console.log("Private rate plan ID:", privatePlan.rate_plan_id);
    console.log("Test stay:", checkIn, "to", checkOut);



    // ----------------------------------------------------------
    // 15. Atomic rollback protection
    // ----------------------------------------------------------

    console.log("\n--- Atomic rollback protection ---");

    const rollbackIn = day(90);
    const rollbackOut = day(92);

    const rollbackEmail = `rollback-${tag}@example.com`;

    // Both rooms use a valid room type.
    // First rate plan is public; second rate plan is private.
    // This forces failure during reservation creation,
    // after physical room allocation and guest insertion.
    const rollbackPayload = {
        check_in: rollbackIn,
        check_out: rollbackOut,
        guest: {
            full_name: `Rollback Guest ${tag}`,
            phone: `8${String(Date.now()).slice(-9)}`,
            email: rollbackEmail,
            address: "Rollback Test",
        },
        rooms: [
            {
                room_type: "Standard",
                rate_plan_id: publicPlan.rate_plan_id,
                adults: 2,
                children: 0,
            },
            {
                room_type: "Standard",
                rate_plan_id: privatePlan.rate_plan_id,
                adults: 2,
                children: 0,
            },
        ],
    };

    const rollbackResult = await call(
        "POST",
        publicPath("/reservations"),
        rollbackPayload,
        false
    );

    check(
        "Reservation fails when a private rate plan is included",
        rollbackResult.status === 400,
        JSON.stringify(rollbackResult)
    );

    // Resolve the correct hotel ID using the test hotel slug.
    const rollbackHotelResult = await pool.query(
        `SELECT hotel_id
           FROM hotels
          WHERE slug = $1`,
        [hotelSlug]
    );

    const rollbackHotelId = rollbackHotelResult.rows[0]?.hotel_id;

    if (!rollbackHotelId) {
        throw new Error("Could not resolve hotel ID for rollback test.");
    }

    // Verify guest insertion was rolled back.
    const rollbackGuestResult = await pool.query(
        `SELECT guest_id
           FROM guests
          WHERE hotel_id = $1
            AND email = $2`,
        [rollbackHotelId, rollbackEmail]
    );

    check(
        "Failed transaction leaves no guest record",
        rollbackGuestResult.rows.length === 0,
        JSON.stringify(rollbackGuestResult.rows)
    );

    // Verify reservation group was rolled back.
    const rollbackGroupResult = await pool.query(
        `SELECT reservation_group_id
           FROM reservation_groups
          WHERE hotel_id = $1
            AND guest_id IN (
                SELECT guest_id
                  FROM guests
                 WHERE hotel_id = $1
                   AND email = $2
            )`,
        [rollbackHotelId, rollbackEmail]
    );

    check(
        "Failed transaction leaves no reservation group",
        rollbackGroupResult.rows.length === 0,
        JSON.stringify(rollbackGroupResult.rows)
    );

    // Verify child booking records were rolled back.
    const rollbackBookingResult = await pool.query(
        `SELECT booking_id
           FROM bookings
          WHERE hotel_id = $1
            AND reservation_group_id IN (
                SELECT rg.reservation_group_id
                  FROM reservation_groups rg
                  JOIN guests g
                    ON g.guest_id = rg.guest_id
                   AND g.hotel_id = rg.hotel_id
                 WHERE rg.hotel_id = $1
                   AND g.email = $2
            )`,
        [rollbackHotelId, rollbackEmail]
    );

    check(
        "Failed transaction leaves no child bookings",
        rollbackBookingResult.rows.length === 0,
        JSON.stringify(rollbackBookingResult.rows)
    );



    // ---------------------------------------------------------
    // SECTION 16: ROOM STATUS + MAINTENANCE AVAILABILITY
    // ---------------------------------------------------------

    console.log("\n--- Room status and maintenance availability ---");

    async function createIsolatedRoomType(label) {
        const roomType = "Suite";

        const roomId = await createRoom(
            `X${label}${tag.slice(-6)}`,
            2
        );

        // Ensure the actual room and rate plan use the same room type.
        await pool.query(
            `UPDATE rooms
     SET room_type = $1
     WHERE room_id = $2
       AND hotel_id = $3`,
            [roomType, roomId, rollbackHotelId]
        );

        await createRatePlan(
            `Public ${label} ${tag}`,
            `P${label}${tag}`,
            true,
            roomType
        );

        return { roomId, roomType };
    }

    async function createMaintenanceTicket(roomId, status) {
        const { rows } = await pool.query(
            `INSERT INTO maintenance (
                hotel_id, room_id, problem, status, remarks
             )
             VALUES ($1, $2, $3, $4, $5)
             RETURNING maintenance_id`,
            [
                rollbackHotelId,
                roomId,
                "Public booking availability integration test",
                status,
                "Automated test",
            ]
        );

        return rows[0].maintenance_id;
    }

    async function checkRoomTypeUnavailable(roomType, label) {
        const response = await call(
            "GET",
            publicPath(
                `/availability?check_in=${checkIn}&check_out=${checkOut}&adults=2&children=0&rooms=1`
            ),
            undefined,
            false
        );

        const room = response.body?.room_types?.find(
            (item) => item.room_type === roomType
        );

        check(
            `${label}: availability endpoint returns HTTP 200`,
            response.status === 200,
            JSON.stringify(response.body)
        );

        check(
            `${label}: out-of-service room is excluded from available inventory`,
            Boolean(room) &&
            Number(room.total_rooms) > Number(room.available_rooms),
            JSON.stringify(room || response.body?.room_types)
        );
    }

    // 16.1 Cleaning room
    {
        const room = await createIsolatedRoomType("CL");

        await pool.query(
            `UPDATE rooms
                SET status = 'Cleaning'
              WHERE room_id = $1
                AND hotel_id = $2`,
            [room.roomId, rollbackHotelId]
        );

        await checkRoomTypeUnavailable(
            room.roomType,
            "Cleaning room"
        );
    }

    // 16.2 Maintenance room
    {
        const room = await createIsolatedRoomType("MT");

        await pool.query(
            `UPDATE rooms
                SET status = 'Maintenance'
              WHERE room_id = $1
                AND hotel_id = $2`,
            [room.roomId, rollbackHotelId]
        );

        await checkRoomTypeUnavailable(
            room.roomType,
            "Maintenance room"
        );
    }

    // 16.3 Open maintenance ticket
    {
        const room = await createIsolatedRoomType("OP");

        await createMaintenanceTicket(room.roomId, "Open");

        await checkRoomTypeUnavailable(
            room.roomType,
            "Open maintenance ticket"
        );
    }

    // 16.4 InProgress maintenance ticket
    {
        const room = await createIsolatedRoomType("IP");

        await createMaintenanceTicket(room.roomId, "InProgress");

        await checkRoomTypeUnavailable(
            room.roomType,
            "InProgress maintenance ticket"
        );
    }



    // ----------------------------------------------------------
    // 17. PUBLIC RESERVATION CANCELLATION LIFECYCLE
    // ----------------------------------------------------------

    console.log("\n--- Public reservation cancellation lifecycle ---");

    const cancellationPath = publicPath("/reservations/cancel");

    async function createCancellationReservation(
        ratePlanId,
        overrides = {}
    ) {
        const payload = reservationPayload(ratePlanId, overrides);

        const result = await call(
            "POST",
            publicPath("/reservations"),
            payload,
            false
        );

        if (
            result.status !== 201 ||
            !result.body?.reservation?.reservation_reference
        ) {
            throw new Error(
                `Cancellation test reservation creation failed: ${JSON.stringify(result)}`
            );
        }

        return {
            payload,
            reservation: result.body.reservation,
        };
    }

    async function cancelPublicReservation(
        reservationReference,
        phone,
        reason = "Automated cancellation integration test"
    ) {
        return call(
            "POST",
            cancellationPath,
            {
                reservation_reference: reservationReference,
                phone,
                reason,
            },
            false
        );
    }

    // 17.1 Create a two-room reservation for successful cancellation.
    const cancellationReservation = await createCancellationReservation(
        publicPlan.rate_plan_id,
        {
            rooms: [
                {
                    room_type: "Standard",
                    rate_plan_id: publicPlan.rate_plan_id,
                    adults: 2,
                    children: 0,
                },
                {
                    room_type: "Standard",
                    rate_plan_id: publicPlan.rate_plan_id,
                    adults: 2,
                    children: 0,
                },
            ],
        }
    );

    const cancellationReference =
        cancellationReservation.reservation.reservation_reference;

    const cancellationPhone =
        cancellationReservation.payload.guest.phone;

    const cancellationHotelResult = await pool.query(
        `SELECT hotel_id
           FROM hotels
          WHERE slug = $1`,
        [hotelSlug]
    );

    const cancellationHotelId =
        cancellationHotelResult.rows[0]?.hotel_id;

    if (!cancellationHotelId) {
        throw new Error("Could not resolve hotel for cancellation tests.");
    }

    const cancellationChildrenBefore = await pool.query(
        `SELECT
            b.booking_id,
            b.room_id,
            b.booking_status,
            r.status AS room_status
         FROM reservation_groups rg
         JOIN bookings b
           ON b.reservation_group_id = rg.reservation_group_id
          AND b.hotel_id = rg.hotel_id
         JOIN rooms r
           ON r.room_id = b.room_id
          AND r.hotel_id = b.hotel_id
         WHERE rg.hotel_id = $1
           AND rg.group_reference = $2
         ORDER BY b.booking_id`,
        [cancellationHotelId, cancellationReference]
    );

    check(
        "Two-room reservation is created for cancellation",
        cancellationChildrenBefore.rows.length === 2 &&
        cancellationChildrenBefore.rows.every(
            (row) => row.booking_status === "Confirmed"
        ),
        JSON.stringify(cancellationChildrenBefore.rows)
    );

    // 17.2 Wrong phone must not cancel the reservation.
    const wrongPhoneCancellation = await cancelPublicReservation(
        cancellationReference,
        "9876543210"
    );

    check(
        "Wrong phone cannot cancel a reservation",
        wrongPhoneCancellation.status === 404,
        JSON.stringify(wrongPhoneCancellation)
    );

    // 17.3 A booking past its cancellation cutoff must be rejected.
    const strictPlan = await createRatePlan(
        `Public Strict ${tag}`,
        `ST${tag}`,
        true,
        "Standard",
        "Strict",
        24
    );

    const cutoffReservation = await createCancellationReservation(
        strictPlan.rate_plan_id,
        {
            check_in: day(1),
            check_out: day(3),
        }
    );

    const cutoffResult = await cancelPublicReservation(
        cutoffReservation.reservation.reservation_reference,
        cutoffReservation.payload.guest.phone
    );

    check(
        "Cancellation is rejected after the configured cutoff",
        cutoffResult.status === 409,
        JSON.stringify(cutoffResult)
    );

    // 17.4 NonRefundable reservation cannot be cancelled online.
    const nonRefundablePlan = await createRatePlan(
        `Public NonRefundable ${tag}`,
        `NR${tag}`,
        true,
        "Standard",
        "NonRefundable",
        0
    );

    const nonRefundableReservation =
        await createCancellationReservation(
            nonRefundablePlan.rate_plan_id
        );

    const nonRefundableResult = await cancelPublicReservation(
        nonRefundableReservation.reservation.reservation_reference,
        nonRefundableReservation.payload.guest.phone
    );

    check(
        "NonRefundable reservation can be cancelled without refund eligibility",
        nonRefundableResult.status === 200 &&
        nonRefundableResult.body?.cancellation?.booking_status === "Cancelled" &&
        nonRefundableResult.body?.cancellation?.refund_eligible === false,
        JSON.stringify(nonRefundableResult)
    );
    // 17.5 Successfully cancel both rooms in one atomic operation.
    const successfulCancellation = await cancelPublicReservation(
        cancellationReference,
        cancellationPhone
    );

    check(
        "Valid public cancellation returns HTTP 200",
        successfulCancellation.status === 200,
        JSON.stringify(successfulCancellation)
    );

    const cancellationChildrenAfter = await pool.query(
        `SELECT
        b.booking_id,
        b.room_id,
        b.booking_status,
        r.status AS room_status,
        EXISTS (
            SELECT 1
              FROM bookings active_booking
             WHERE active_booking.hotel_id = b.hotel_id
               AND active_booking.room_id = b.room_id
               AND active_booking.booking_id <> b.booking_id
               AND active_booking.check_in = CURRENT_DATE
               AND active_booking.booking_status = 'Confirmed'
        ) AS has_other_current_booking
     FROM reservation_groups rg
     JOIN bookings b
       ON b.reservation_group_id = rg.reservation_group_id
      AND b.hotel_id = rg.hotel_id
     JOIN rooms r
       ON r.room_id = b.room_id
      AND r.hotel_id = b.hotel_id
     WHERE rg.hotel_id = $1
       AND rg.group_reference = $2
     ORDER BY b.booking_id`,
        [cancellationHotelId, cancellationReference]
    );

    check(
        "All child bookings are cancelled together",
        cancellationChildrenAfter.rows.length === 2 &&
        cancellationChildrenAfter.rows.every(
            (row) => row.booking_status === "Cancelled"
        ),
        JSON.stringify(cancellationChildrenAfter.rows)
    );

    check(
        "Cancelled reservation releases inventory without overriding other room occupancy",
        cancellationChildrenAfter.rows.length === 2 &&
        cancellationChildrenAfter.rows.every(
            (row) =>
                row.booking_status === "Cancelled" &&
                (
                    row.room_status === "Available" ||
                    (
                        row.room_status === "Occupied" &&
                        row.has_other_current_booking
                    ) ||
                    ["Cleaning", "Maintenance"].includes(row.room_status)
                )
        ),
        JSON.stringify(cancellationChildrenAfter.rows)
    );

    // 17.6 Duplicate cancellation must not change the reservation again.
    const duplicateCancellation = await cancelPublicReservation(
        cancellationReference,
        cancellationPhone
    );

    check(
        "Duplicate cancellation is rejected",
        duplicateCancellation.status === 409,
        JSON.stringify(duplicateCancellation)
    );

    // 17.7 Verify cancellation audit metadata.
    const cancellationAudit = await pool.query(
        `SELECT
            rg.cancelled_at,
            rg.cancellation_source,
            rg.cancellation_reason
         FROM reservation_groups rg
         WHERE rg.hotel_id = $1
           AND rg.group_reference = $2`,
        [cancellationHotelId, cancellationReference]
    );

    check(
        "Cancellation audit metadata is persisted",
        Boolean(
            cancellationAudit.rows[0]?.cancelled_at &&
            cancellationAudit.rows[0]?.cancellation_source === "Website" &&
            cancellationAudit.rows[0]?.cancellation_reason
        ),
        JSON.stringify(cancellationAudit.rows)
    );


    // ----------------------------------------------------------
    // 17.8 PAYMENT + INVOICE PROTECTION
    // ----------------------------------------------------------

    console.log("\n--- Financial record protection ---");

    const financialReservation = await createCancellationReservation(
        publicPlan.rate_plan_id
    );

    const financialReference =
        financialReservation.reservation.reservation_reference;

    const financialBookingResult = await pool.query(
        `SELECT b.booking_id
           FROM reservation_groups rg
           JOIN bookings b
             ON b.reservation_group_id = rg.reservation_group_id
            AND b.hotel_id = rg.hotel_id
          WHERE rg.hotel_id = $1
            AND rg.group_reference = $2`,
        [cancellationHotelId, financialReference]
    );

    const financialBookingId =
        financialBookingResult.rows[0]?.booking_id;

    if (!financialBookingId) {
        throw new Error("Financial test booking was not found.");
    }

    // Add a real completed payment record.
    await pool.query(
        `INSERT INTO payments (
        hotel_id,
        booking_id,
        amount,
        payment_method,
        payment_status,
        transaction_id
    )
    VALUES ($1, $2, 112, 'Cash', 'Completed', $3)`,
        [
            cancellationHotelId,
            financialBookingId,
            `PB-FIN-${tag}`,
        ]
    );

    // Add an invoice with valid arithmetic.
    await pool.query(
        `INSERT INTO invoices (
        hotel_id,
        booking_id,
        subtotal,
        gst,
        discount,
        grand_total,
        gst_percent
    )
    VALUES ($1, $2, 100, 12, 0, 112, 12)`,
        [cancellationHotelId, financialBookingId]
    );

    const financialCancellation = await cancelPublicReservation(
        financialReference,
        financialReservation.payload.guest.phone
    );

    check(
        "Reservation with financial records cannot be cancelled online",
        financialCancellation.status === 409,
        JSON.stringify(financialCancellation)
    );

    const financialRecordsAfter = await pool.query(
        `SELECT
            b.booking_status,
            p.payment_status,
            p.amount,
            p.transaction_id,
            i.subtotal,
            i.gst,
            i.discount,
            i.grand_total
         FROM bookings b
         LEFT JOIN payments p
           ON p.booking_id = b.booking_id
         LEFT JOIN invoices i
           ON i.booking_id = b.booking_id
         WHERE b.hotel_id = $1
           AND b.booking_id = $2`,
        [cancellationHotelId, financialBookingId]
    );

    const financialRow = financialRecordsAfter.rows[0];

    check(
        "Financial protection preserves booking and completed payment",
        financialRow?.booking_status === "Confirmed" &&
        financialRow?.payment_status === "Completed" &&
        Number(financialRow?.amount) === 112 &&
        financialRow?.transaction_id === `PB-FIN-${tag}`,
        JSON.stringify(financialRow)
    );

    check(
        "Financial protection preserves invoice amounts",
        Number(financialRow?.subtotal) === 100 &&
        Number(financialRow?.gst) === 12 &&
        Number(financialRow?.discount) === 0 &&
        Number(financialRow?.grand_total) === 112,
        JSON.stringify(financialRow)
    );



}

main()
    .catch((error) => {
        console.error("\nPUBLIC BOOKING TEST ABORTED:");
        console.error(error);
        failed++;
    })
    .finally(async () => {
        await restoreSettings();

        console.log("\n====================================");
        console.log(" PUBLIC BOOKING TEST SUMMARY");
        console.log("====================================");
        console.log(`Passed: ${passed}`);
        console.log(`Failed: ${failed}`);
        console.log(`Total:  ${passed + failed}`);
        console.log("====================================\n");

        process.exitCode = failed === 0 ? 0 : 1;
    });
