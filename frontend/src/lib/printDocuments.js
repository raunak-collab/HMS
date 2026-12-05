import { date, money } from "./format.js";

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

/**
 * Opens a print-ready reservation confirmation using booking data returned by
 * the API. The browser's Print dialog can save the document as a PDF.
 * Financial figures are displayed only; they are never calculated here.
 */
export function printReservationConfirmation(booking, branding = {}) {
  const printWindow = window.open("", "_blank", "width=900,height=760");
  if (!printWindow) {
    window.alert("Please allow pop-ups for this site to print the confirmation.");
    return;
  }

  const reference = `BKG-${String(booking.display_booking_number).padStart(3, "0")}`;
  const hotelName = escapeHtml(branding.hotel_name || "Hotel");
  const logo = branding.logo_url
    ? `<img class="logo" src="${escapeHtml(branding.logo_url)}" alt="${hotelName} logo" />`
    : `<div class="logo-fallback">${escapeHtml((branding.hotel_name || "H").charAt(0).toUpperCase())}</div>`;
  const guestCount = `${booking.adults || 0} adult${Number(booking.adults) === 1 ? "" : "s"}${Number(booking.children) ? `, ${booking.children} child${Number(booking.children) === 1 ? "" : "ren"}` : ""}`;
  const specialRequest = booking.special_request
    ? `<section class="note"><h3>Special requests</h3><p>${escapeHtml(booking.special_request).replace(/\n/g, "<br>")}</p></section>`
    : "";

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>Reservation Confirmation ${reference}</title>
<style>
  *{box-sizing:border-box}body{margin:0;background:#f3f5f7;color:#17212f;font:14px/1.55 Arial,Helvetica,sans-serif}
  .page{max-width:820px;margin:32px auto;padding:48px;background:#fff;box-shadow:0 8px 35px #17212f12}
  .top{display:flex;justify-content:space-between;align-items:center;gap:24px;padding-bottom:24px;border-bottom:2px solid #e8edf1}
  .identity{display:flex;align-items:center;gap:14px;min-width:0}.logo{width:58px;height:58px;object-fit:contain}.logo-fallback{width:58px;height:58px;display:grid;place-items:center;border-radius:14px;background:#eaf3f2;color:#247b78;font-size:25px;font-weight:700}
  h1{font-size:24px;margin:0 0 3px;letter-spacing:-.5px}.muted{color:#687586}.doc{text-align:right}.doc strong{display:block;font-size:13px;letter-spacing:.08em;color:#247b78}.doc span{font-size:12px;color:#687586}
  .intro{padding:30px 0 20px}.intro h2{font-size:21px;margin:0 0 7px}.intro p{margin:0;color:#526071}
  .reference{margin:12px 0 24px;padding:13px 16px;border:1px solid #dce9e7;border-radius:10px;background:#f5faf9;display:flex;justify-content:space-between;gap:12px}
  .reference span{color:#61716f;font-size:12px}.reference strong{color:#176b68}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}.item{padding:15px 16px;border:1px solid #e5eaf0;border-radius:10px}.item label{display:block;margin-bottom:5px;color:#758191;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.09em}.item strong{font-size:14px}
  .note{margin-top:20px;padding:16px;border-radius:10px;background:#f7f8fa}.note h3{margin:0 0 5px;font-size:12px}.note p{margin:0;color:#526071}
  .notice{margin-top:24px;padding-top:18px;border-top:1px solid #e8edf1;color:#687586;font-size:12px}
  footer{display:flex;justify-content:space-between;gap:16px;margin-top:40px;padding-top:15px;border-top:1px solid #e8edf1;color:#84909d;font-size:10px}
  @media(max-width:600px){.page{margin:0;padding:24px}.grid{grid-template-columns:1fr}.top{align-items:flex-start}.doc{max-width:120px}}
  @media print{body{background:#fff}.page{max-width:none;margin:0;padding:24px;box-shadow:none}@page{size:A4;margin:12mm}}
</style></head><body><main class="page">
  <header class="top"><div class="identity">${logo}<div><h1>${hotelName}</h1><div class="muted">Reservation confirmation</div></div></div><div class="doc"><strong>CONFIRMATION</strong><span>Booking document</span></div></header>
  <section class="intro"><h2>Your reservation is confirmed</h2><p>Dear ${escapeHtml(booking.guest_name)}, thank you for choosing ${hotelName}. Your reservation details are below.</p></section>
  <div class="reference"><span>Reservation reference</span><strong>${reference}</strong></div>
  <section class="grid">
    <div class="item"><label>Guest name</label><strong>${escapeHtml(booking.guest_name)}</strong></div>
    <div class="item"><label>Contact number</label><strong>${escapeHtml(booking.guest_phone || "Not provided")}</strong></div>
    <div class="item"><label>Room</label><strong>${escapeHtml(booking.room_number)} · ${escapeHtml(booking.room_type)}</strong></div>
    <div class="item"><label>Guests</label><strong>${escapeHtml(guestCount)}</strong></div>
    <div class="item"><label>Check-in</label><strong>${escapeHtml(date(booking.check_in))}</strong></div>
    <div class="item"><label>Check-out</label><strong>${escapeHtml(date(booking.check_out))}</strong></div>
    <div class="item"><label>Duration</label><strong>${escapeHtml(booking.nights)} night${Number(booking.nights) === 1 ? "" : "s"}</strong></div>
    <div class="item"><label>Reservation status</label><strong>${escapeHtml(booking.booking_status)}</strong></div>
  </section>
  ${specialRequest}
  <section class="notice"><strong>Important:</strong> Please present this confirmation at the front desk during check-in. Room charges shown in the hotel's booking records are subject to the final invoice and any additional services or applicable taxes.</section>
  <footer><span>${hotelName} · Reservation confirmation</span><span>Generated ${escapeHtml(new Date().toLocaleString("en-IN"))}</span></footer>
</main><script>window.addEventListener('load',()=>{window.focus();window.print();});</script></body></html>`;

  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
  printWindow.opener = null;
}
