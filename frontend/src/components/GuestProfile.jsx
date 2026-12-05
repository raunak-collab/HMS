/**
 * Guest profile (Guest 360) - shared by the Guests page, the Reservations
 * list, the Room Matrix and the booking panel, so a guest's history looks the
 * same wherever it is opened from.
 */
import { useState } from "react";
import { useResource } from "../hooks/useResource.js";
import { date, dateTime, money, today } from "../lib/format.js";
import Spinner from "./Spinner.jsx";
import ErrorBanner from "./ErrorBanner.jsx";
import { Badge, Button, Card, Detail, Modal, Table } from "./ui.jsx";

const STAY_GROUPS = [
  { key: "all", label: "All" },
  { key: "current", label: "Current" },
  { key: "upcoming", label: "Upcoming" },
  { key: "previous", label: "Previous" },
];

/**
 * Which bucket a stay belongs to. Status decides first - it is what actually
 * happened - and dates only settle a Confirmed booking: one whose departure
 * day has already passed was never used, so it is history, not upcoming.
 */
function stayGroup(b) {
  if (b.booking_status === "CheckedIn") return "current";
  if (b.booking_status === "Confirmed") {
    return String(b.check_out).slice(0, 10) > today() ? "upcoming" : "previous";
  }
  return "previous"; // CheckedOut, Cancelled
}

/**
 * The lines inside one invoice in Guest 360's invoice history: the room
 * charge, then each included food order with its dishes. Food is listed once
 * per order, straight from the server - the order total is shown next to its
 * items so a reader can see where the Subtotal came from.
 */
function InvoiceCharges({ invoice: i }) {
  const nights = Number(i.nights);
  return (
    <ul className="space-y-2 text-xs" data-testid={`invoice-${i.invoice_id}-charges`}>
      <li className="flex justify-between gap-3">
        <span className="text-slate-600">
          Room {i.room_number} · {nights} night{nights === 1 ? "" : "s"}
        </span>
        <span className="whitespace-nowrap font-medium text-slate-800">{money(i.room_charge)}</span>
      </li>

      {(i.food_orders ?? []).map((order) => (
        <li key={order.order_id} className="border-t border-slate-100 pt-2" data-testid="invoice-food-order">
          <div className="flex justify-between gap-3">
            <span className="font-medium text-slate-700">Room service · order #{order.order_id}</span>
            <span className="whitespace-nowrap font-medium text-slate-800">{money(order.total_amount)}</span>
          </div>
          <ul className="ml-3 mt-1 space-y-0.5 text-slate-500">
            {(order.items ?? []).map((item, index) => (
              <li key={index} data-testid="invoice-food-item">
                {Number(item.quantity)} × {item.food_name} @ {money(item.price)}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

/**
 * Guest 360 - one modal, one call.
 *
 * Everything here comes from GET /guests/:id/overview: details, the active
 * stay, and the full booking / payment / invoice / food-order history, all
 * scoped to this guest by the server. The page only formats what it is given -
 * every amount is a string the server calculated, never re-added here.
 */
export default function GuestProfile({ guest, onClose }) {
  const overview = useResource(`/guests/${guest.guest_id}/overview`);
  const d = overview.data;
  const [group, setGroup] = useState("all");

  const bookings = d?.bookings ?? [];
  const counts = { current: 0, upcoming: 0, previous: 0 };
  for (const b of bookings) counts[stayGroup(b)] += 1;
  const shownBookings =
    group === "all" ? bookings : bookings.filter((b) => stayGroup(b) === group);

  return (
    <Modal
      open
      title={guest.full_name}
      onClose={onClose}
      wide
      footer={<Button variant="secondary" onClick={onClose}>Close</Button>}
    >
      {overview.loading ? (
        <Spinner label="Loading guest profile..." />
      ) : !d ? (
        <ErrorBanner message={overview.error} onRetry={overview.reload} />
      ) : (
        <div className="space-y-5">
          {/* --- header: guest details --- */}
          <Card title="Guest details">
            <div className="grid gap-4 sm:grid-cols-2">
              <Detail label="Phone">{d.guest.phone}</Detail>
              <Detail label="Email">{d.guest.email || "—"}</Detail>
              <Detail label="ID">
                {d.guest.id_number ? `${d.guest.id_type ?? ""} ${d.guest.id_number}`.trim() : "—"}
              </Detail>
              <Detail label="Address">{d.guest.address || "—"}</Detail>
              <Detail label="On file since">{dateTime(d.guest.created_at)}</Detail>
            </div>
          </Card>

          {/* --- current stay: made prominent --- */}
          {d.current_stay ? (
            <div className="overflow-hidden rounded-xl border border-brand-200 bg-brand-50/60">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-brand-100 px-4 py-3">
                <div>
                  <p className="text-sm font-bold text-brand-900">Current stay</p>
                  <p className="mt-0.5 text-xs text-brand-700">Guest's active reservation</p>
                </div>
                <Badge status={d.current_stay.booking_status} />
              </div>

              <div className="grid grid-cols-2 gap-4 p-4 sm:grid-cols-4">
                <Detail label="Room" strong>{d.current_stay.room_number}</Detail>
                <Detail label="Check-in" strong>{date(d.current_stay.check_in)}</Detail>
                <Detail label="Check-out" strong>{date(d.current_stay.check_out)}</Detail>
                <Detail label="Booking">
                  BKG-{String(d.current_stay.display_booking_number).padStart(3, "0")}
                </Detail>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-4 text-sm text-slate-500">
              No active stay.
            </div>
          )}

          {/* --- booking history (with adults/children) --- */}
          <Card
            title="Booking history"
            actions={
              <div className="flex flex-wrap gap-1" role="group" aria-label="Filter stays">
                {STAY_GROUPS.map((g) => (
                  <button
                    key={g.key}
                    type="button"
                    onClick={() => setGroup(g.key)}
                    aria-pressed={group === g.key}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                      group === g.key
                        ? "bg-brand-600 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {g.label} ({g.key === "all" ? d.bookings.length : counts[g.key]})
                  </button>
                ))}
              </div>
            }
          >
            <Table
              columns={[
                {
                  key: "display_booking_number",
                  header: "Booking",
                  nowrap: true,
                  render: (b) =>
                    `BKG-${String(b.display_booking_number).padStart(3, "0")}`,
                },
                {
                  key: "room_number", header: "Room", nowrap: true,
                  render: (b) => (
                    <span>
                      <span className="font-semibold text-slate-900">{b.room_number}</span>
                      {b.room_type && <span className="block text-xs text-slate-500">{b.room_type}</span>}
                    </span>
                  )
                },
                { key: "check_in", header: "In", nowrap: true, render: (b) => date(b.check_in) },
                { key: "check_out", header: "Out", nowrap: true, render: (b) => date(b.check_out) },
                { key: "adults", header: "Adults", align: "right", render: (b) => Number(b.adults) },
                { key: "children", header: "Children", align: "right", render: (b) => Number(b.children) },
                {
                  key: "booking_status", header: "Status",
                  render: (b) => <Badge status={b.booking_status} />
                },
              ]}
              rows={shownBookings}
              keyOf={(b) => b.booking_id}
              empty={d.bookings.length ? "No stays in this group." : "This guest has not stayed yet."}
            />
          </Card>

          {/* --- payment history --- */}
          <Card title="Payment history">
            <Table
              columns={[
                {
                  key: "booking_id",
                  header: "Booking",
                  nowrap: true,
                  render: (b) =>
                    `BKG-${String(b.display_booking_number).padStart(3, "0")}`,
                },
                { key: "amount", header: "Amount", align: "right", render: (p) => money(p.amount) },
                { key: "payment_method", header: "Method", nowrap: true },
                { key: "payment_status", header: "Status", render: (p) => <Badge status={p.payment_status} /> },
                { key: "transaction_id", header: "Transaction", render: (p) => p.transaction_id || "—" },
                { key: "paid_at", header: "Date", nowrap: true, render: (p) => dateTime(p.paid_at) },
              ]}
              rows={d.payments}
              keyOf={(p) => p.payment_id}
              empty="No payments recorded."
            />
          </Card>

          {/* --- invoice history --- */}
          <Card title="Invoice history">
            <Table
              columns={[
                {
                  key: "invoice_id",
                  header: "Invoice",
                  nowrap: true,
                  render: (i) =>
                    `INV-${String(i.display_invoice_number).padStart(3, "0")}`,
                },
                {
                  key: "booking_id",
                  header: "Booking",
                  nowrap: true,
                  render: (i) =>
                    `BKG-${String(i.display_booking_number).padStart(3, "0")}`,
                },
                // What the bill was FOR. Every line is a value the server sent
                // (room charge + the food orders baked into this invoice) -
                // nothing is re-added here, so the totals columns stay the
                // invoice's own stamped figures.
                {
                  key: "charges", header: "Charges",
                  render: (i) => <InvoiceCharges invoice={i} />
                },
                { key: "subtotal", header: "Subtotal", align: "right", render: (i) => money(i.subtotal) },
                {
                  key: "gst", header: "GST", align: "right",
                  render: (i) => (
                    <span>
                      {money(i.gst)}
                      {i.gst_percent != null && <span className="block text-xs text-slate-500">{Number(i.gst_percent)}%</span>}
                    </span>
                  )
                },
                { key: "discount", header: "Discount", align: "right", render: (i) => money(i.discount) },
                {
                  key: "grand_total", header: "Grand total", align: "right",
                  render: (i) => <span className="font-semibold text-slate-900">{money(i.grand_total)}</span>
                },
                { key: "generated_at", header: "Date", nowrap: true, render: (i) => dateTime(i.generated_at) },
              ]}
              rows={d.invoices}
              keyOf={(i) => i.invoice_id}
              empty="No invoices raised."
            />
          </Card>

          {/* --- food order history --- */}
          <Card title="Food order history">
            <Table
              columns={[
                { key: "order_id", header: "Order", nowrap: true, render: (o) => `#${o.order_id}` },
                {
                  key: "booking_id",
                  header: "Booking",
                  nowrap: true,
                  render: (o) =>
                    `BKG-${String(o.display_booking_number).padStart(3, "0")}`,
                },
                { key: "room_number", header: "Room", nowrap: true },
                { key: "order_time", header: "Date", nowrap: true, render: (o) => dateTime(o.order_time) },
                { key: "status", header: "Status", render: (o) => <Badge status={o.status} /> },
                { key: "total_amount", header: "Total", align: "right", render: (o) => money(o.total_amount) },
              ]}
              rows={d.food_orders}
              keyOf={(o) => o.order_id}
              empty="No food orders."
            />
          </Card>
        </div>
      )}
    </Modal>
  );
}
