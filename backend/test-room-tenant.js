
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
  let data;

  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  return { status: response.status, body: data };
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

function requireRecord(record, label, idField) {
  if (!record || !record[idField]) {
    throw new Error(`${label} failed: ${JSON.stringify(record)}`);
  }

  return record[idField];
}

function day(offset) {
  const date = new Date();
  date.setDate(date.getDate() + offset);

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const dateNumber = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${dateNumber}`;
}

function roomPayload(roomNumber, extra = {}) {
  return {
    room_number: roomNumber,
    floor: 2,
    room_type: "Deluxe",
    price_per_night: 2500,
    capacity: 2,
    ...extra,
  };
}

function sameStats(a, b) {
  return (
    a?.Available === b?.Available &&
    a?.Reserved === b?.Reserved &&
    a?.Occupied === b?.Occupied &&
    a?.Cleaning === b?.Cleaning &&
    a?.Maintenance === b?.Maintenance &&
    a?.total === b?.total
  );
}

async function main() {
  console.log(`Testing room tenant isolation at ${BASE}\n`);

  const adminToken = await signIn();
  console.log("Signed in as original hotel Admin\n");

  const tag = Date.now().toString().slice(-6);

  // Register a second hotel.
  const registration = await raw(
    "POST",
    "/api/auth/register",
    {
      hotel_name: `Room Tenant ${tag}`,
      full_name: "Room Tenant Owner",
      email: `tenant-room-${tag}@hotel.test`,
      password: "TestPassword@123",
    }
  );

  let otherToken;

  if (registration.status === 201) {
    const login = await raw("POST", "/api/auth/login", {
      email: `tenant-room-${tag}@hotel.test`,
      password: "TestPassword@123",
    });

    otherToken = login.body?.token;
  }

  check(
    "Second hotel registered and logged in",
    registration.status === 201 && Boolean(otherToken)
  );

  if (!otherToken) {
    throw new Error(
      `Second hotel login failed: ${JSON.stringify(registration.body)}`
    );
  }

  // Create a room in the original hotel.
  // Try to spoof hotel_id and status in the request.
  const originalRoomResponse = await raw(
    "POST",
    "/api/rooms",
    roomPayload(`A${tag}`, {
      hotel_id: 999999,
      status: "Occupied",
    }),
    adminToken
  );

  const originalRoomId = requireRecord(
    originalRoomResponse.body,
    "Original hotel room creation",
    "room_id"
  );

  check(
    "Original hotel room is created successfully",
    originalRoomResponse.status === 201
  );

  check(
    "Client cannot choose another hotel_id or initial room status",
    originalRoomResponse.body?.status === "Available"
  );

  // Original hotel can retrieve its room.
  const originalGet = await raw(
    "GET",
    `/api/rooms/${originalRoomId}`,
    undefined,
    adminToken
  );

  check(
    "Original hotel can GET its own room",
    originalGet.status === 200 &&
      Number(originalGet.body?.room_id) === Number(originalRoomId)
  );

  // Capture original hotel's stats before creating the second hotel's room.
  const originalStatsBefore = await raw(
    "GET",
    "/api/rooms/stats",
    undefined,
    adminToken
  );

  check(
    "Original hotel can access its room statistics",
    originalStatsBefore.status === 200 &&
      Number(originalStatsBefore.body?.total) >= 1
  );

  // Create a room in the second hotel.
  const otherRoomResponse = await raw(
    "POST",
    "/api/rooms",
    roomPayload(`B${tag}`),
    otherToken
  );

  const otherRoomId = requireRecord(
    otherRoomResponse.body,
    "Second hotel room creation",
    "room_id"
  );

  check(
    "Second hotel can create its own room",
    otherRoomResponse.status === 201
  );

  // Hotel A statistics must not change when Hotel B creates a room.
  const originalStatsAfter = await raw(
    "GET",
    "/api/rooms/stats",
    undefined,
    adminToken
  );

  check(
    "Other hotel's room does not affect original hotel statistics",
    originalStatsAfter.status === 200 &&
      sameStats(originalStatsBefore.body, originalStatsAfter.body)
  );

  // Both hotels can list their own rooms.
  const originalList = await raw(
    "GET",
    "/api/rooms",
    undefined,
    adminToken
  );

  const otherList = await raw(
    "GET",
    "/api/rooms",
    undefined,
    otherToken
  );

  const originalRooms = Array.isArray(originalList.body)
    ? originalList.body
    : [];

  const otherRooms = Array.isArray(otherList.body)
    ? otherList.body
    : [];

  check(
    "Original hotel room list does not expose second hotel's room",
    originalList.status === 200 &&
      originalRooms.some(
        (room) => Number(room.room_id) === Number(originalRoomId)
      ) &&
      !originalRooms.some(
        (room) => Number(room.room_id) === Number(otherRoomId)
      )
  );

  check(
    "Second hotel room list does not expose original hotel's room",
    otherList.status === 200 &&
      otherRooms.some(
        (room) => Number(room.room_id) === Number(otherRoomId)
      ) &&
      !otherRooms.some(
        (room) => Number(room.room_id) === Number(originalRoomId)
      )
  );

  // Cross-tenant GET.
  const crossGetA = await raw(
    "GET",
    `/api/rooms/${originalRoomId}`,
    undefined,
    otherToken
  );

  const crossGetB = await raw(
    "GET",
    `/api/rooms/${otherRoomId}`,
    undefined,
    adminToken
  );

  check(
    "Other hotel cannot GET original hotel's room",
    crossGetA.status === 404
  );

  check(
    "Original hotel cannot GET second hotel's room",
    crossGetB.status === 404
  );

  // Cross-tenant UPDATE.
  const crossUpdate = await raw(
    "PUT",
    `/api/rooms/${originalRoomId}`,
    { price_per_night: 9999 },
    otherToken
  );

  check(
    "Other hotel cannot update original hotel's room",
    crossUpdate.status === 404
  );

  const verifyPrice = await raw(
    "GET",
    `/api/rooms/${originalRoomId}`,
    undefined,
    adminToken
  );

  check(
    "Cross-tenant update does not change original room price",
    verifyPrice.status === 200 &&
      Number(verifyPrice.body?.price_per_night) === 2500
  );

  // Cross-tenant status change.
  const crossStatus = await raw(
    "PATCH",
    `/api/rooms/${originalRoomId}/status`,
    { status: "Maintenance" },
    otherToken
  );

  check(
    "Other hotel cannot change original hotel's room status",
    crossStatus.status === 404
  );

  const verifyStatus = await raw(
    "GET",
    `/api/rooms/${originalRoomId}`,
    undefined,
    adminToken
  );

  check(
    "Cross-tenant status change does not affect original room",
    verifyStatus.status === 200 &&
      verifyStatus.body?.status === "Available"
  );

  // Cross-tenant DELETE.
  const crossDelete = await raw(
    "DELETE",
    `/api/rooms/${originalRoomId}`,
    undefined,
    otherToken
  );

  check(
    "Other hotel cannot delete original hotel's room",
    crossDelete.status === 404
  );

  const verifyAfterDelete = await raw(
    "GET",
    `/api/rooms/${originalRoomId}`,
    undefined,
    adminToken
  );

  check(
    "Original room remains intact after cross-tenant delete attempt",
    verifyAfterDelete.status === 200
  );

  // Date-based availability isolation.
  const checkIn = day(10);
  const checkOut = day(12);

  const originalAvailable = await raw(
    "GET",
    `/api/rooms/available?check_in=${checkIn}&check_out=${checkOut}`,
    undefined,
    adminToken
  );

  const otherAvailable = await raw(
    "GET",
    `/api/rooms/available?check_in=${checkIn}&check_out=${checkOut}`,
    undefined,
    otherToken
  );

  const originalAvailableRooms = Array.isArray(originalAvailable.body)
    ? originalAvailable.body
    : [];

  const otherAvailableRooms = Array.isArray(otherAvailable.body)
    ? otherAvailable.body
    : [];

  check(
    "Original hotel's available-room search excludes second hotel's room",
    originalAvailable.status === 200 &&
      originalAvailableRooms.some(
        (room) => Number(room.room_id) === Number(originalRoomId)
      ) &&
      !originalAvailableRooms.some(
        (room) => Number(room.room_id) === Number(otherRoomId)
      )
  );

  check(
    "Second hotel's available-room search excludes original hotel's room",
    otherAvailable.status === 200 &&
      otherAvailableRooms.some(
        (room) => Number(room.room_id) === Number(otherRoomId)
      ) &&
      !otherAvailableRooms.some(
        (room) => Number(room.room_id) === Number(originalRoomId)
      )
  );

  // A hotel can delete its own room when it has no references.
  const ownDelete = await raw(
    "DELETE",
    `/api/rooms/${otherRoomId}`,
    undefined,
    otherToken
  );

  check(
    "Hotel can delete its own unreferenced room",
    ownDelete.status === 204
  );

  const deletedGet = await raw(
    "GET",
    `/api/rooms/${otherRoomId}`,
    undefined,
    otherToken
  );

  check(
    "Deleted room is no longer accessible",
    deletedGet.status === 404
  );

  console.log("\n==========================================");
  console.log(`PASSED: ${passed}   FAILED: ${failed}`);
  console.log(`FINAL: ${passed} passed, ${failed} failed`);

  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error("\nTEST ERROR:", error);
  process.exitCode = 1;
});
