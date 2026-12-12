import { date, money } from "./format.js";

function escapeHtml(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character],
  );
}

function valueOrDash(value) {
  if (value === null || value === undefined || value === "") return "—";
  return String(value);
}

function firstValue(...values) {
  return values.find(
    (value) => value !== null && value !== undefined && value !== "",
  );
}

function formatMoney(value) {
  return value === null || value === undefined || value === ""
    ? "—"
    : money(value);
}



/**
 * Prints a professional A4 reservation confirmation.
 *
 * All financial values are read from the booking response.
 * This document does not calculate or modify financial amounts.
 */
export function printReservationConfirmation(booking, branding = {}) {
  if (!booking) {
    window.alert("Booking information is unavailable.");
    return;
  }

  const printWindow = window.open("", "_blank", "width=1000,height=800");

  if (!printWindow) {
    window.alert(
      "Please allow pop-ups for this site to print the confirmation.",
    );
    return;
  }

  const bookingNumber = booking.display_booking_number
    ? `BKG-${String(booking.display_booking_number).padStart(3, "0")}`
    : `BKG-${booking.booking_id || "—"}`;

  const hotelName = valueOrDash(branding.hotel_name || "Hotel");
  const guestName = valueOrDash(booking.guest_name);
  const hotelAddress = valueOrDash(branding.hotel_address);
  const hotelPhone = valueOrDash(branding.hotel_phone);
  const hotelState = valueOrDash(branding.state);
  const hotelGstin = valueOrDash(branding.gstin);

  const logo = branding.logo_url
    ? `<img class="hotel-logo" src="${escapeHtml(branding.logo_url)}" alt="Hotel logo" />`
    : `<div class="logo-fallback">${escapeHtml(
        (branding.hotel_name || "H").charAt(0).toUpperCase(),
      )}</div>`;

  const adults = Number(booking.adults || 0);
  const children = Number(booking.children || 0);

  const occupants = [
    `${adults} Adult${adults === 1 ? "" : "s"}`,
    `${children} Child${children === 1 ? "" : "ren"}`,
  ].join(" · ");

  const roomNumber = valueOrDash(booking.room_number);
  const roomType = valueOrDash(booking.room_type);

  const ratePlan = valueOrDash(
    firstValue(
      booking.rate_plan_name,
      booking.rate_plan_snapshot?.name,
      booking.rate_plan_snapshot?.rate_plan_name,
    ),
  );

  const reservationStatus = valueOrDash(booking.booking_status);
  const bookingSource = valueOrDash(
    firstValue(
      booking.source,
      booking.booking_source,
      booking.reservation_source,
    ),
  );

  const companyName = valueOrDash(booking.company_name);
  const guestGstin = valueOrDash(
    firstValue(booking.gstin, booking.guest_gstin, booking.company_gstin),
  );

  const nationality = valueOrDash(booking.nationality);
  const bookedBy = valueOrDash(
    firstValue(booking.booked_by_name, booking.created_by_name),
  );

  const arrival = date(booking.check_in);
  const departure = date(booking.check_out);

  const nights = valueOrDash(booking.nights);

  // Financial fields are displayed from the booking response only.
  const roomCharge = firstValue(
    booking.room_charge,
    booking.room_total,
    booking.room_amount,
  );

  const taxAmount = firstValue(
    booking.gst_amount,
    booking.tax_amount,
    booking.tax_total,
  );

  const additionalCharge = firstValue(
    booking.additional_charge,
    booking.additional_amount,
  );

  const totalAmount = firstValue(
    booking.payable,
    booking.grand_total,
    booking.total_amount,
    booking.final_amount,
  );

  const advanceAmount = firstValue(
    booking.paid,
    booking.advance_amount,
    booking.advance_paid,
  );

  const balanceAmount = firstValue(booking.balance, booking.balance_due);

  const paymentMode = valueOrDash(
    firstValue(
      booking.payment_mode,
      booking.advance_payment_mode,
      booking.last_payment_method,
    ),
  );

  const specialRequest = booking.special_request
    ? `
      <section class="special-request">
        <div class="section-heading">Special requests</div>
        <p>${escapeHtml(booking.special_request)}</p>
      </section>
    `
    : "";

  const generatedAt = new Date().toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Reservation Confirmation - ${escapeHtml(bookingNumber)}</title>

<style>
  * {
    box-sizing: border-box;
  }

  @page {
    size: A4 portrait;
    margin: 10mm;
  }

  body {
    margin: 0;
    background: #eef1f5;
    color: #1e293b;
    font-family: Arial, Helvetica, sans-serif;
    font-size: 10px;
    line-height: 1.4;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  .sheet {
    width: 190mm;
    min-height: 277mm;
    max-height: 277mm;
    overflow: hidden;
    margin: 20px auto;
    padding: 9mm;
    background: #fff;
    box-shadow: 0 8px 35px rgba(15, 23, 42, .10);
    position: relative;
  }

  .top-accent {
    height: 4px;
    background: #267f7b;
    margin: -9mm -9mm 7mm;
  }

  .header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 15px;
    padding-bottom: 15px;
    border-bottom: 1px solid #dce4eb;
  }

  .hotel-identity {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
    flex: 1;
  }

  .hotel-logo,
  .logo-fallback {
    width: 65px;
    height: 65px;
    flex-shrink: 0;
    object-fit: contain;
    border: 1px solid #e4e9ef;
    border-radius: 10px;
    padding: 5px;
    background: #fff;
  }

  .logo-fallback {
    display: grid;
    place-items: center;
    background: #edf6f5;
    color: #267f7b;
    font-size: 27px;
    font-weight: 700;
  }

  .hotel-name {
    margin: 0 0 4px;
    color: #172b3b;
    font-size: 19px;
    font-weight: 700;
    line-height: 1.2;
    overflow-wrap: anywhere;
  }

  .hotel-contact {
    color: #64748b;
    font-size: 9px;
    line-height: 1.55;
    overflow-wrap: anywhere;
  }

  .document-label {
    min-width: 120px;
    text-align: right;
  }

  .document-label strong {
    display: block;
    color: #267f7b;
    font-size: 10px;
    letter-spacing: 1.5px;
  }

  .document-label h2 {
    margin: 7px 0 3px;
    color: #172b3b;
    font-size: 17px;
    line-height: 1.2;
  }

  .document-label span {
    color: #64748b;
    font-size: 9px;
  }

  .intro {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 15px;
    padding: 19px 0 14px;
  }

  .intro h3 {
    margin: 0 0 5px;
    color: #172b3b;
    font-size: 15px;
  }

  .intro p {
    max-width: 430px;
    margin: 0;
    color: #64748b;
    font-size: 9.5px;
    line-height: 1.5;
  }

  .reference {
    min-width: 120px;
    padding: 9px 12px;
    border: 1px solid #d5e8e6;
    border-radius: 8px;
    background: #f1f8f7;
    text-align: right;
  }

  .reference span {
    display: block;
    color: #647b79;
    font-size: 8px;
    text-transform: uppercase;
    letter-spacing: .8px;
  }

  .reference strong {
    display: block;
    margin-top: 3px;
    color: #176b68;
    font-size: 13px;
  }

  .section-heading {
    margin-bottom: 8px;
    color: #267f7b;
    font-size: 9px;
    font-weight: 700;
    letter-spacing: 1px;
    text-transform: uppercase;
  }

  .details-section {
    margin-top: 11px;
  }

  .details-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }

  .detail-card {
    min-width: 0;
    padding: 10px 11px;
    border: 1px solid #e2e8ef;
    border-radius: 7px;
    background: #fff;
  }

  .detail-card .field {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    padding: 4px 0;
    border-bottom: 1px solid #f0f2f5;
  }

  .detail-card .field:last-child {
    border-bottom: 0;
  }

  .field-label {
    flex-shrink: 0;
    color: #718096;
    font-size: 8.5px;
  }

  .field-value {
    min-width: 0;
    color: #253448;
    font-size: 9px;
    font-weight: 600;
    text-align: right;
    overflow-wrap: anywhere;
  }

  .stay-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 7px;
  }

  .stay-item {
    min-width: 0;
    padding: 9px;
    border: 1px solid #e2e8ef;
    border-radius: 7px;
  }

  .stay-item label {
    display: block;
    margin-bottom: 4px;
    color: #718096;
    font-size: 8px;
    text-transform: uppercase;
    letter-spacing: .5px;
  }

  .stay-item strong {
    display: block;
    color: #253448;
    font-size: 9.5px;
    overflow-wrap: anywhere;
  }

  .room-table {
    width: 100%;
    margin-top: 11px;
    border-collapse: collapse;
    table-layout: fixed;
  }

  .room-table th {
    padding: 8px 5px;
    background: #edf5f4;
    color: #315b59;
    border: 1px solid #d9e6e5;
    font-size: 8px;
    font-weight: 700;
    text-align: left;
  }

  .room-table td {
    padding: 9px 5px;
    border: 1px solid #e2e8ef;
    color: #344256;
    font-size: 8.5px;
    overflow-wrap: anywhere;
    vertical-align: middle;
  }

  .room-table .numeric {
    text-align: right;
  }

  .room-table .center {
    text-align: center;
  }

  .amount-section {
    display: flex;
    justify-content: flex-end;
    margin-top: 12px;
  }

  .amount-card {
    width: 58%;
    padding: 11px 13px;
    border: 1px solid #e0e7ef;
    border-radius: 8px;
  }

  .amount-row {
    display: flex;
    justify-content: space-between;
    gap: 10px;
    padding: 5px 0;
    color: #64748b;
    font-size: 9px;
    border-bottom: 1px solid #edf0f3;
  }

  .amount-row strong {
    color: #263548;
    font-size: 9px;
  }

  .amount-row.grand-total {
    margin-top: 5px;
    padding: 9px 0;
    border-bottom: 0;
    color: #176b68;
    font-size: 11px;
    font-weight: 700;
  }

  .amount-row.grand-total strong {
    color: #176b68;
    font-size: 15px;
  }

  .payment-summary {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
    margin-top: 12px;
  }

  .payment-card {
    padding: 10px 11px;
    border: 1px solid #e2e8ef;
    border-radius: 7px;
  }

  .payment-card label {
    display: block;
    margin-bottom: 5px;
    color: #718096;
    font-size: 8px;
    text-transform: uppercase;
    letter-spacing: .5px;
  }

  .payment-card strong {
    color: #253448;
    font-size: 12px;
  }

  .payment-card.balance {
    border-color: #d5e8e6;
    background: #f1f8f7;
  }

  .payment-card.balance strong {
    color: #176b68;
  }

  .payment-mode {
    margin-top: 9px;
    padding: 9px 11px;
    border-radius: 6px;
    background: #f6f8fa;
    color: #64748b;
    font-size: 9px;
  }

  .payment-mode strong {
    color: #253448;
  }

  .special-request {
    margin-top: 12px;
    padding: 10px 12px;
    border: 1px solid #e2e8ef;
    border-radius: 7px;
    background: #fafbfc;
  }

  .special-request p {
    margin: 0;
    color: #475569;
    font-size: 9px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    max-height: 36px;
    overflow: hidden;
  }

  .notice {
    margin-top: 15px;
    padding: 10px 12px;
    border-left: 3px solid #267f7b;
    background: #f3f8f7;
    color: #64748b;
    font-size: 8.5px;
    line-height: 1.55;
  }

  .notice strong {
    color: #315b59;
  }

  .footer {
    position: absolute;
    right: 9mm;
    bottom: 7mm;
    left: 9mm;
    display: flex;
    justify-content: space-between;
    gap: 12px;
    padding-top: 9px;
    border-top: 1px solid #e2e8ef;
    color: #84909d;
    font-size: 8px;
  }

  .footer strong {
    color: #267f7b;
  }

  @media print {
    html,
    body {
      width: 190mm;
      height: 277mm;
      margin: 0;
      padding: 0;
      background: #fff;
    }

    .sheet {
      width: 190mm;
      height: 277mm;
      min-height: 277mm;
      max-height: 277mm;
      margin: 0;
      padding: 9mm;
      box-shadow: none;
      overflow: hidden;
      break-after: avoid;
      page-break-after: avoid;
    }

    .top-accent {
      margin-top: -9mm;
    }
  }
</style>
</head>

<body>
<main class="sheet">

  <div class="top-accent"></div>

  <header class="header">
    <div class="hotel-identity">
      ${logo}
      <div>
        <h1 class="hotel-name">${escapeHtml(hotelName)}</h1>
        <div class="hotel-contact">
          ${escapeHtml(hotelAddress)}<br/>
          ${branding.hotel_phone ? `Phone: ${escapeHtml(hotelPhone)}<br/>` : ""}
          ${branding.state ? `State: ${escapeHtml(hotelState)}<br/>` : ""}
          ${branding.gstin ? `GSTIN: ${escapeHtml(hotelGstin)}` : ""}
        </div>
      </div>
    </div>

    <div class="document-label">
      <strong>HOTEL DOCUMENT</strong>
      <h2>Reservation<br/>Confirmation</h2>
      <span>Official booking confirmation</span>
    </div>
  </header>

  <section class="intro">
    <div>
      <h3>Your stay is confirmed</h3>
      <p>
        Dear ${escapeHtml(guestName)}, thank you for choosing
        ${escapeHtml(hotelName)}. We are pleased to confirm your reservation.
        Please review the booking details below.
      </p>
    </div>

    <div class="reference">
      <span>Reservation reference</span>
      <strong>${escapeHtml(bookingNumber)}</strong>
    </div>
  </section>

  <section class="details-section">
    <div class="section-heading">Guest & reservation details</div>

    <div class="details-grid">
      <div class="detail-card">
        <div class="field">
          <span class="field-label">Guest name</span>
          <span class="field-value">${escapeHtml(guestName)}</span>
        </div>
        <div class="field">
          <span class="field-label">Contact number</span>
          <span class="field-value">${escapeHtml(valueOrDash(booking.guest_phone))}</span>
        </div>
        <div class="field">
          <span class="field-label">Company</span>
          <span class="field-value">${escapeHtml(companyName)}</span>
        </div>
        <div class="field">
          <span class="field-label">GST number</span>
          <span class="field-value">${escapeHtml(guestGstin)}</span>
        </div>
      </div>

      <div class="detail-card">
        <div class="field">
          <span class="field-label">Confirmation no.</span>
          <span class="field-value">${escapeHtml(bookingNumber)}</span>
        </div>
        <div class="field">
          <span class="field-label">Occupants</span>
          <span class="field-value">${escapeHtml(occupants)}</span>
        </div>
        <div class="field">
          <span class="field-label">Nationality</span>
          <span class="field-value">${escapeHtml(nationality)}</span>
        </div>
        <div class="field">
          <span class="field-label">Booking source</span>
          <span class="field-value">${escapeHtml(bookingSource)}</span>
        </div>
        <div class="field">
          <span class="field-label">Booked by</span>
          <span class="field-value">${escapeHtml(bookedBy)}</span>
        </div>
      </div>
    </div>
  </section>

  <section class="details-section">
    <div class="section-heading">Stay information</div>

    <div class="stay-grid">
      <div class="stay-item">
        <label>Check-in</label>
        <strong>${escapeHtml(arrival)}</strong>
      </div>
      <div class="stay-item">
        <label>Check-out</label>
        <strong>${escapeHtml(departure)}</strong>
      </div>
      <div class="stay-item">
        <label>Duration</label>
        <strong>${escapeHtml(nights)} night(s)</strong>
      </div>
      <div class="stay-item">
        <label>Status</label>
        <strong>${escapeHtml(reservationStatus)}</strong>
      </div>
    </div>
  </section>

  <section class="details-section">
    <div class="section-heading">Room & accommodation details</div>

    <table class="room-table">
      <colgroup>
        <col style="width:19%"/>
        <col style="width:12%"/>
        <col style="width:13%"/>
        <col style="width:22%"/>
        <col style="width:10%"/>
        <col style="width:12%"/>
        <col style="width:12%"/>
      </colgroup>
      <thead>
        <tr>
          <th>Room category</th>
          <th>Room no.</th>
          <th>Occupancy</th>
          <th>Rate plan</th>
          <th class="center">Rooms</th>
          <th class="center">Nights</th>
          <th class="numeric">Room tariff</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>${escapeHtml(roomType)}</td>
          <td>${escapeHtml(roomNumber)}</td>
          <td>${escapeHtml(occupants)}</td>
          <td>${escapeHtml(ratePlan)}</td>
          <td class="center">1</td>
          <td class="center">${escapeHtml(nights)}</td>
          <td class="numeric">${escapeHtml(formatMoney(roomCharge))}</td>
        </tr>
      </tbody>
    </table>
  </section>

  <section class="amount-section">
    <div class="amount-card">
      <div class="amount-row">
        <span>Room charges</span>
        <strong>${escapeHtml(formatMoney(roomCharge))}</strong>
      </div>
      <div class="amount-row">
        <span>Taxes</span>
        <strong>${escapeHtml(formatMoney(taxAmount))}</strong>
      </div>
      <div class="amount-row">
        <span>Additional services</span>
        <strong>${escapeHtml(formatMoney(additionalCharge))}</strong>
      </div>
      <div class="amount-row grand-total">
        <span>Booking total</span>
        <strong>${escapeHtml(formatMoney(totalAmount))}</strong>
      </div>
    </div>
  </section>

  <section class="details-section">
    <div class="section-heading">Payment summary</div>

    <div class="payment-summary">
      <div class="payment-card">
        <label>Advance / paid</label>
        <strong>${escapeHtml(formatMoney(advanceAmount))}</strong>
      </div>

      <div class="payment-card">
        <label>Payment status</label>
        <strong>${escapeHtml(valueOrDash(booking.payment_status))}</strong>
      </div>

      <div class="payment-card balance">
        <label>Balance due</label>
        <strong>${escapeHtml(formatMoney(balanceAmount))}</strong>
      </div>
    </div>

    <div class="payment-mode">
      <strong>Payment mode:</strong> ${escapeHtml(paymentMode)}
    </div>
  </section>

  ${specialRequest}

  <section class="notice">
    <strong>Important information:</strong>
    Please present this confirmation at the front desk during check-in.
    Standard check-in and check-out timings are subject to hotel policy.
    Any additional services, changes or applicable charges will be reflected
    in the final invoice.
  </section>

  <footer class="footer">
    <span><strong>${escapeHtml(hotelName)}</strong> · Reservation confirmation</span>
    <span>Generated ${escapeHtml(generatedAt)}</span>
  </footer>

</main>

<script>
  window.addEventListener("load", async () => {
    const images = Array.from(document.images);

    await Promise.all(
      images.map((image) => {
        if (image.complete) return Promise.resolve();

        return new Promise((resolve) => {
          image.onload = resolve;
          image.onerror = resolve;
        });
      })
    );

    window.focus();
    window.print();
  });
</script>
</body>
</html>`;

  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
  printWindow.opener = null;
}
