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
  Badge,
  Button,
  Card,
  Detail,
  Modal,
  PageHeader,
  Select,
  Table,
} from "../components/ui.jsx";

export default function Billing() {
  const [tab, setTab] = useState("invoices");
  const invoices = useResource("/invoices");
  const [paymentFilter, setPaymentFilter] = useState("");
  const payments = useResource(
    `/payments${paymentFilter ? `?payment_status=${paymentFilter}` : ""}`,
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
          INV-{String(i.display_invoice_number).padStart(3, "0")}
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
        <span className="font-medium text-slate-700">{money(p.amount)}</span>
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
      {/* Billing page header */}
      <div className="relative overflow-hidden rounded-2xl border border-(--border) bg-(--surface) px-5 py-5 shadow-[0_2px_12px_rgba(15,23,42,0.035)] sm:px-6 sm:py-6">
        {/* Decorative background */}
        <div
          className="pointer-events-none absolute -right-12 -top-16 h-48 w-48 rounded-full blur-3xl"
          style={{
            background: "var(--hotel-accent)",
            opacity: 0.16,
          }}
        />

        <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
          <div className="flex min-w-0 items-center gap-4">
            <div
              className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl ring-1"
              style={{
                backgroundColor: "color-mix(in srgb, var(--hotel-accent) 14%, var(--surface))",
                color: "var(--hotel-primary)",
                borderColor: "color-mix(in srgb, var(--hotel-accent) 28%, var(--border))",
              }}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                className="h-6 w-6"
              >
                <rect x="3" y="4" width="18" height="16" rx="2.5" />
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M7 9h10M7 13h4m-4 3h7"
                />
              </svg>
            </div>

            <div className="min-w-0">
              <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.18em] text-brand-600">
                Finance management
              </p>

              <PageHeader
                title="Billing"
                subtitle="Track invoices, payments received and outstanding balances."
              />
            </div>
          </div>

          <div className="hidden shrink-0 sm:block">
            <div className="rounded-xl border border-(--border) bg-(--surface-muted) px-4 py-3">
              <p className="text-xs font-medium text-(--text-secondary)">
                Billing overview
              </p>
              <p className="mt-1 text-sm font-semibold text-(--text-primary)">
                Invoices & Payments
              </p>
            </div>
          </div>
        </div>
      </div>


      {/* Billing section tabs */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex w-full gap-1.5 rounded-xl border border-(--border) bg-(--surface-muted) p-1.5 sm:w-auto">
          {[
            ["invoices", "Invoices"],
            ["payments", "Payments"],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`
          relative flex flex-1 items-center justify-center gap-2
          rounded-lg px-5 py-2.5 text-sm font-semibold
          transition-all duration-300
          focus-visible:outline-none focus-visible:ring-2
          focus-visible:ring-brand-400 focus-visible:ring-offset-2
          sm:flex-none
          ${tab === key
                  ? "bg-(--surface) text-accent-700 shadow-sm ring-1 ring-accent-200"
                  : "text-(--text-secondary) hover:bg-(--surface) hover:text-(--text-primary)"
                }
                  ? "bg-(--surface) text-brand-700 shadow-sm ring-1 ring-(--border)"
                  : "text-(--text-secondary) hover:bg-(--surface) hover:text-(--text-primary)"
                }
        `}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full transition-colors duration-300 ${tab === key ? "bg-brand-500" : "bg-transparent"
                  }`}
              />
              {label}
            </button>
          ))}
        </div>

        <p className="text-xs text-(--text-muted)">
          {tab === "invoices"
            ? "View and manage generated invoices"
            : "Review recorded payment transactions"}
        </p>
      </div>

      <Card
        title={
          <div className="flex min-w-0 items-center gap-3">
            <div
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl ring-1"
              style={{
                backgroundColor: "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
                color: "var(--hotel-primary)",
                borderColor: "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
              }}
            >
              {tab === "invoices" ? (
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  className="h-5 w-5"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M7 3.75h7l4 4v12.5H7a2 2 0 0 1-2-2v-12.5a2 2 0 0 1 2-2Z"
                  />
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M14 3.75v4h4M9 12h6m-6 3.5h6"
                  />
                </svg>
              ) : (
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  className="h-5 w-5"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M3.5 8h17m-15 0v10.5h13V8M7 12h3m-3 3h6"
                  />
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M5.5 4.5h13a2 2 0 0 1 2 2V8h-17V6.5a2 2 0 0 1 2-2Z"
                  />
                </svg>
              )}
            </div>

            <div className="min-w-0">
              <h2 className="text-sm font-bold tracking-tight text-(--text-primary)">
                {tab === "invoices" ? "Invoice directory" : "Payment records"}
              </h2>
              <p className="mt-0.5 text-xs font-normal text-(--text-secondary)">
                {tab === "invoices"
                  ? "Generated invoices and outstanding balances"
                  : "Payment history and transaction status"}
              </p>
            </div>
          </div>
        }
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
        className="hover:translate-y-0"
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
      title={
        i
          ? `Invoice INV-${String(i.display_invoice_number).padStart(3, "0")}`
          : "Invoice"
      }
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
        <ErrorBanner message={invoice.error} onRetry={invoice.reload} />
      ) : (
        <div className="space-y-5">
          <div className="grid gap-4 items-start sm:grid-cols-2">
            <Card
              title={
                <div className="flex items-center gap-3">
                  <div className="grid h-9 w-9 place-items-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      className="h-5 w-5"
                    >
                      <circle cx="12" cy="8" r="3.5" />
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M5 20v-1.5a7 7 0 0 1 14 0V20"
                      />
                    </svg>
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-(--text-primary)">
                      Billed to
                    </h3>
                    <p className="text-xs font-normal text-(--text-secondary)">
                      Guest information
                    </p>
                  </div>
                </div>
              }
              className="hover:translate-y-0"
            >
              <div className="space-y-3">
                <Detail label="Guest">{i.guest_name}</Detail>
                <Detail label="Phone">{i.guest_phone}</Detail>
                {i.guest_address && (
                  <Detail label="Address">{i.guest_address}</Detail>
                )}
              </div>
            </Card>

            <Card
              title={
                <div className="flex items-center gap-3">
                  <div className="grid h-9 w-9 place-items-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      className="h-5 w-5"
                    >
                      <rect x="3" y="5" width="18" height="16" rx="2" />
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M16 3v4M8 3v4M3 10h18"
                      />
                    </svg>
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-(--text-primary)">
                      Stay details
                    </h3>
                    <p className="text-xs font-normal text-(--text-secondary)">
                      Room and booking information
                    </p>
                  </div>
                </div>
              }
              className="hover:translate-y-0"
            >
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

          <Card
            title={
              <div className="flex items-center gap-3">
                <div className="grid h-9 w-9 place-items-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    className="h-5 w-5"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M7 3.75h10a2 2 0 0 1 2 2v14.5H5V5.75a2 2 0 0 1 2-2Z"
                    />
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M8.5 9h7m-7 3.5h7m-7 3.5h4"
                    />
                  </svg>
                </div>

                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-(--text-primary)">
                    Invoice breakdown
                  </h3>
                  <p className="text-xs font-normal text-(--text-secondary)">
                    Charges, taxes and payment summary
                  </p>
                </div>
              </div>
            }
            className="hover:translate-y-0"
          >
            <div className="space-y-3">
              <Detail
                label={`Room · ${i.nights} night${i.nights === 1 ? "" : "s"} × ${money(i.price_per_night)}`}
              >
                {money(i.room_charge)}
              </Detail>

              {i.food_orders?.map((order) => (
                <div
                  key={order.order_id}
                  className={`border-t pt-3 ${order.included_in_total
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
                    <Detail label="Discount">− {money(i.discount)}</Detail>
                  )}
                </div>
              </div>

              <div className="relative overflow-hidden rounded-xl border border-brand-200/70 bg-brand-50/60 px-4 py-4">
                <div className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-brand-500/10 blur-2xl" />

                <div
                  className="relative overflow-hidden rounded-xl border px-4 py-4"
                  style={{
                    borderColor: "color-mix(in srgb, var(--hotel-accent) 32%, var(--border))",
                    backgroundColor: "color-mix(in srgb, var(--hotel-accent) 9%, var(--surface))",
                  }}
                >
                  <div
                    className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full blur-2xl"
                    style={{
                      background: "var(--hotel-accent)",
                      opacity: 0.18,
                    }}
                  />

                  <div className="relative">
                    <Detail label="Grand total" strong>
                      <span className="text-lg font-bold tracking-tight text-brand-700">
                        {money(i.grand_total)}
                      </span>
                    </Detail>
                  </div>
                </div>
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
                          ? "text-base font-bold text-red-600"
                          : "text-base font-bold text-emerald-600"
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
