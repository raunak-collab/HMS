
/**
 * §30  Billing.
 *
 * Every figure on this page is the server's. React does not add, multiply or
 * round a single amount - it formats strings the API sent, computed by
 * Postgres in exact decimal.
 *
 * That is not fussiness. The moment a component recomputes a total, there are
 * two implementations of the billing rules and they will diverge - usually on
 * the one invoice a guest disputes.
 */
import { useState } from "react";
import { useResource } from "../hooks/useResource.js";
import { date, dateTime, money } from "../lib/format.js";
import Spinner from "../components/Spinner.jsx";
import ErrorBanner from "../components/ErrorBanner.jsx";
import BookingDetail from "../components/BookingDetail.jsx";
import {
  Badge, Button, Card, Detail, Modal, PageHeader, Select, Table,
} from "../components/ui.jsx";

export default function Billing() {
  const [tab, setTab] = useState("invoices");
  const invoices = useResource("/invoices");
  const [paymentFilter, setPaymentFilter] = useState("");
  const payments = useResource(
    `/payments${paymentFilter ? `?payment_status=${paymentFilter}` : ""}`
  );

  const [viewing, setViewing] = useState(null);
  const [openBooking, setOpenBooking] = useState(null);

  const invoiceColumns = [
    {
      key: "invoice_id",
      header: "Invoice",
      nowrap: true,
      render: (i) => (
        <span className="font-semibold text-slate-900">
          #{i.invoice_id}
        </span>
      ),
    },
    { key: "guest_name", header: "Guest", nowrap: true },
    { key: "room_number", header: "Room", nowrap: true },
    {
      key: "generated_at",
      header: "Raised",
      nowrap: true,
      render: (i) => dateTime(i.generated_at),
    },
    {
      key: "grand_total",
      header: "Total",
      align: "right",
      render: (i) => (
        <span className="font-medium text-slate-700">
          {money(i.grand_total)}
        </span>
      ),
    },
    {
      key: "paid",
      header: "Paid",
      align: "right",
      render: (i) => money(i.paid),
    },
    {
      key: "balance",
      header: "Balance",
      align: "right",
      render: (i) => (
        <span
          className={
            Number(i.balance) > 0
              ? "font-semibold text-red-700"
              : "font-medium text-emerald-700"
          }
        >
          {money(i.balance)}
        </span>
      ),
    },
  ];

  const paymentColumns = [
    {
      key: "paid_at",
      header: "When",
      nowrap: true,
      render: (p) => dateTime(p.paid_at),
    },
    { key: "guest_name", header: "Guest", nowrap: true },
    { key: "room_number", header: "Room", nowrap: true },
    {
      key: "amount",
      header: "Amount",
      align: "right",
      render: (p) => (
        <span className="font-medium text-slate-700">
          {money(p.amount)}
        </span>
      ),
    },
    { key: "payment_method", header: "Method" },
    {
      key: "payment_status",
      header: "Status",
      nowrap: true,
      render: (p) => (
        <span>
          <Badge status={p.payment_status} />
          {p.status_reason && (
            <span className="mt-1 block max-w-40 text-xs text-slate-500">
              {p.status_reason}
            </span>
          )}
        </span>
      ),
    },
    {
      key: "recorded_by_name",
      header: "Taken by",
      render: (p) => p.recorded_by_name || "—",
    },
  ];

  const active = tab === "invoices" ? invoices : payments;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Billing"
        subtitle="Track invoices, payments received and outstanding balances."
      />

      {/* Billing section tabs */}
      <div className="inline-flex w-full gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 sm:w-auto">
        {[["invoices", "Invoices"], ["payments", "Payments"]].map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`
              flex-1 rounded-lg px-5 py-2 text-sm font-medium
              transition-all duration-200 sm:flex-none
              focus:outline-none focus:ring-2 focus:ring-brand-400
              ${
                tab === key
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-500 hover:text-slate-900"
              }
            `}
          >
            {label}
          </button>
        ))}
      </div>

      <Card
        title={tab === "invoices" ? "Invoices" : "Payments"}
        actions={
          tab === "payments" ? (
            <div className="w-40">
              <Select
                value={paymentFilter}
                onChange={(e) => setPaymentFilter(e.target.value)}
              >
                <option value="">Every status</option>
                <option>Completed</option>
                <option>Pending</option>
                <option>Failed</option>
                <option>Refunded</option>
              </Select>
            </div>
          ) : null
        }
      >
        <ErrorBanner message={active.error} onRetry={active.reload} />

        {active.loading ? (
          <div className="flex min-h-48 items-center justify-center">
            <Spinner label="Loading..." />
          </div>
        ) : tab === "invoices" ? (
          <Table
            columns={invoiceColumns}
            rows={invoices.data ?? []}
            keyOf={(i) => i.invoice_id}
            onRowClick={(i) => setViewing(i.booking_id)}
            empty="No invoices have been raised yet."
          />
        ) : (
          <Table
            columns={paymentColumns}
            rows={payments.data ?? []}
            keyOf={(p) => p.payment_id}
            onRowClick={(p) => setOpenBooking(p.booking_id)}
            empty="No payments recorded."
          />
        )}
      </Card>

      {viewing && (
        <InvoiceView
          bookingId={viewing}
          onClose={() => setViewing(null)}
          onOpenBooking={() => {
            setOpenBooking(viewing);
            setViewing(null);
          }}
        />
      )}

      {openBooking && (
        <BookingDetail
          bookingId={openBooking}
          onClose={() => setOpenBooking(null)}
          onChanged={() => {
            invoices.reload();
            payments.reload();
          }}
        />
      )}
    </div>
  );
}

/** A readable bill. Every line is a value the server sent. */
function InvoiceView({ bookingId, onClose, onOpenBooking }) {
  const invoice = useResource(`/invoices/${bookingId}`);
  const i = invoice.data;

  return (
    <Modal
      open
      wide
      title={i ? `Invoice #${i.invoice_id}` : "Invoice"}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onOpenBooking}>
            Open the booking
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      {invoice.loading ? (
        <div className="flex min-h-48 items-center justify-center">
          <Spinner label="Loading invoice..." />
        </div>
      ) : !i ? (
        <ErrorBanner
          message={invoice.error}
          onRetry={invoice.reload}
        />
      ) : (
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Card title="Billed to">
              <div className="space-y-3">
                <Detail label="Guest">{i.guest_name}</Detail>
                <Detail label="Phone">{i.guest_phone}</Detail>
                {i.guest_address && (
                  <Detail label="Address">{i.guest_address}</Detail>
                )}
              </div>
            </Card>

            <Card title="Stay">
              <div className="space-y-3">
                <Detail label="Room">
                  {i.room_number} · {i.room_type}
                </Detail>
                <Detail label="Check in">{date(i.check_in)}</Detail>
                <Detail label="Check out">{date(i.check_out)}</Detail>
                <Detail label="Nights">{i.nights}</Detail>
                <Detail label="Raised">{dateTime(i.generated_at)}</Detail>
                {i.generated_by_name && (
                  <Detail label="Raised by">{i.generated_by_name}</Detail>
                )}
              </div>
            </Card>
          </div>

          <Card title="Charges">
            <div className="space-y-3">
              <Detail
                label={`Room · ${i.nights} night${i.nights === 1 ? "" : "s"} × ${money(i.price_per_night)}`}
              >
                {money(i.room_charge)}
              </Detail>

              {i.food_orders?.map((order) => (
                <div
                  key={order.order_id}
                  className={`border-t pt-3 ${
                    order.included_in_total
                      ? "border-slate-100"
                      : "border-amber-200"
                  }`}
                >
                  <Detail
                    label={
                      order.included_in_total
                        ? `Room service · order #${order.order_id}`
                        : `Room service · order #${order.order_id} (placed after this invoice)`
                    }
                  >
                    {money(order.total_amount)}
                  </Detail>

                  <ul className="mb-1 ml-4 mt-2 space-y-1 text-xs text-slate-500">
                    {(order.items ?? []).filter(Boolean).map((item, index) => (
                      <li key={index}>
                        {item.quantity} × {item.food_name} @ {money(item.price)}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}

              <div className="border-t border-slate-200 pt-3">
                <div className="space-y-3">
                  <Detail label="Subtotal">{money(i.subtotal)}</Detail>
                  <Detail label={`GST at ${i.gst_percent}%`}>
                    {money(i.gst)}
                  </Detail>
                  {Number(i.discount) > 0 && (
                    <Detail label="Discount">
                      − {money(i.discount)}
                    </Detail>
                  )}
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 px-4 py-3">
                <Detail label="Grand total" strong>
                  {money(i.grand_total)}
                </Detail>
              </div>

              {i.invoice_stale && (
                <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-800">
                  The stay's charges have changed since this invoice was raised
                  (an order placed since, or the stay was shortened) - the
                  Subtotal, GST and Grand total above do not reflect that. Do
                  not collect this total; cancel and re-raise the invoice, or
                  ask an administrator.
                </p>
              )}

              <div className="border-t border-slate-200 pt-3">
                <div className="space-y-3">
                  <Detail label="Paid">{money(i.paid)}</Detail>
                  {Number(i.refunded) > 0 && (
                    <Detail label="Refunded">{money(i.refunded)}</Detail>
                  )}
                  <Detail label="Balance due" strong>
                    <span
                      className={
                        Number(i.balance) > 0
                          ? "font-semibold text-red-700"
                          : "font-semibold text-emerald-700"
                      }
                    >
                      {money(i.balance)}
                    </span>
                  </Detail>
                </div>
              </div>
            </div>
          </Card>
        </div>
      )}
    </Modal>
  );
}
