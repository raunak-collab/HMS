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
    throw new Error(
      `${label} failed: ${JSON.stringify(record)}`
    );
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

async function main() {
  console.log(`Testing invoice tenant isolation at ${BASE}\n`);

  const adminToken = await signIn();
  console.log("Signed in as original hotel Admin\n");

  const tag = Date.now().toString().slice(-6);

  // Create second hotel.
  const registration = await raw(
    "POST",
    "/api/auth/register",
    {
      hotel_name: `Invoice Tenant ${tag}`,
      full_name: "Invoice Tenant Owner",
      email: `tenant-invoice-${tag}@hotel.test`,
      password: "TestPassword@123",
    }
  );

  let otherToken;

  if (registration.status === 201) {
    const login = await raw("POST", "/api/auth/login", {
      email: `tenant-invoice-${tag}@hotel.test`,
      password: "TestPassword@123",
    });

    otherToken = login.body?.token;
  }

  check(
    "Second hotel registered and logged in",
    registration.status === 201 && Boolean(otherToken)
  );

  // Create original hotel's guest.
  const guestResponse = await raw(
    "POST",
    "/api/guests",
    {
      full_name: `Invoice Guest ${tag}`,
      phone: `9${tag.padStart(9, "0")}`,
      email: `invoice-guest-${tag}@hotel.test`,
      id_type: "Aadhaar",
      id_number: `123456${tag}`,
    },
    adminToken
  );

  const guestId = requireRecord(
    guestResponse.body,
    "Guest creation",
    "guest_id"
  );

  // Create original hotel's room.
  const roomResponse = await raw(
    "POST",
    "/api/rooms",
    {
      room_number: `I${tag}`,
      floor: 8,
      room_type: "Deluxe",
      price_per_night: 2000,
      capacity: 2,
    },
    adminToken
  );

  const roomId = requireRecord(
    roomResponse.body,
    "Room creation",
    "room_id"
  );

  // Create original hotel's booking.
  const bookingResponse = await raw(
    "POST",
    "/api/bookings",
    {
      guest_id: guestId,
      room_id: roomId,
      check_in: day(0),
      check_out: day(2),
      adults: 2,
    },
    adminToken
  );

  const bookingId = requireRecord(
    bookingResponse.body,
    "Booking creation",
    "booking_id"
  );

  check(
    "Original hotel guest, room and booking created",
    Boolean(guestId && roomId && bookingId)
  );

  // Preview invoice before generating.
  const preview = await raw(
    "GET",
    `/api/invoices/preview/${bookingId}`,
    undefined,
    adminToken
  );

  check(
    "Original hotel can preview its booking invoice",
    preview.status === 200 &&
    Number(preview.body?.grand_total) >= 0
  );

  // Other hotel cannot preview original booking.
  const otherPreview = await raw(
    "GET",
    `/api/invoices/preview/${bookingId}`,
    undefined,
    otherToken
  );

  check(
    "Other hotel cannot preview original booking",
    otherPreview.status === 404
  );

  // Generate invoice for original booking.
  const generated = await raw(
    "POST",
    `/api/invoices/${bookingId}`,
    {},
    adminToken
  );

  const invoiceId = generated.body?.invoice_id;

  check(
    "Original hotel can generate invoice",
    generated.status === 201 && Boolean(invoiceId)
  );

  if (!invoiceId) {
    throw new Error(
      `Invoice generation failed: ${JSON.stringify(generated.body)}`
    );
  }

  const snapshot = generated.body;

  // Other hotel cannot list original invoice.
  const otherList = await raw(
    "GET",
    "/api/invoices",
    undefined,
    otherToken
  );

  const otherInvoices = Array.isArray(otherList.body)
    ? otherList.body
    : [];

  check(
    "Other hotel cannot see original invoice in list",
    otherList.status === 200 &&
    !otherInvoices.some(
      (invoice) => Number(invoice.invoice_id) === Number(invoiceId)
    )
  );

  // Other hotel cannot get original invoice.
  const otherGet = await raw(
    "GET",
    `/api/invoices/${bookingId}`,
    undefined,
    otherToken
  );

  check(
    "Other hotel cannot GET original invoice",
    otherGet.status === 404
  );

  // Other hotel cannot generate invoice for original booking.
  const otherGenerate = await raw(
    "POST",
    `/api/invoices/${bookingId}`,
    {},
    otherToken
  );

  check(
    "Other hotel cannot generate invoice for original booking",
    otherGenerate.status === 404
  );

  // Original hotel can still access its invoice.
  const originalGet = await raw(
    "GET",
    `/api/invoices/${bookingId}`,
    undefined,
    adminToken
  );

  check(
    "Original hotel can still access its invoice",
    originalGet.status === 200 &&
    Number(originalGet.body?.invoice_id) === Number(invoiceId)
  );

  const current = originalGet.body;

  check(
    "Invoice booking reference remains unchanged",
    Number(current?.booking_id) === Number(snapshot.booking_id)
  );

  check(
    "Invoice subtotal remains unchanged",
    Number(current?.subtotal) === Number(snapshot.subtotal)
  );

  check(
    "Invoice GST and GST percentage remain unchanged",
    Number(current?.gst) === Number(snapshot.gst) &&
    Number(current?.gst_percent) === Number(snapshot.gst_percent)
  );

  check(
    "Invoice discount and grand total remain unchanged",
    Number(current?.discount) === Number(snapshot.discount) &&
    Number(current?.grand_total) === Number(snapshot.grand_total)
  );

  check(
    "Invoice generated timestamp remains unchanged",
    new Date(current?.generated_at).getTime() ===
    new Date(snapshot.generated_at).getTime()
  );

  // Duplicate generation should be rejected.
  const duplicate = await raw(
    "POST",
    `/api/invoices/${bookingId}`,
    {},
    adminToken
  );

  check(
    "Duplicate invoice generation is rejected",
    duplicate.status === 409
  );

  // Original invoice should remain accessible after duplicate attempt.
  const afterDuplicate = await raw(
    "GET",
    `/api/invoices/${bookingId}`,
    undefined,
    adminToken
  );

  check(
    "Original invoice remains intact after duplicate attempt",
    afterDuplicate.status === 200 &&
    Number(afterDuplicate.body?.invoice_id) === Number(invoiceId)
  );

  console.log("\n==========================================");
  console.log(`PASSED: ${passed}   FAILED: ${failed}`);
  console.log(`FINAL: ${passed} passed, ${failed} failed`);

  console.log("--- END DEBUG ---\n");


  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error("\nTEST ERROR:", error);
  process.exitCode = 1;
});

