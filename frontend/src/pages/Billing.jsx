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
import { useCallback, useEffect, useRef, useState } from "react";
import { useResource } from "../hooks/useResource.js";
import { api } from "../lib/api.js";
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


const BILLING_PAGE_SIZE = 50;

function usePagedBillingList(endpoint, search, enabled = true) {
  const [data, setData] = useState([]);
  const [meta, setMeta] = useState({
    page: 1,
    limit: BILLING_PAGE_SIZE,
    total: 0,
    pages: 0,
  });

  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const requestId = useRef(0);
  const hasLoaded = useRef(false);

  const normalizedSearch = search.trim();

  const queryKey = `${endpoint}::${normalizedSearch}::${refreshKey}`;

  const makeUrl = useCallback(
    (page) => {
      const params = new URLSearchParams();

      params.set("page", String(page));
      params.set("limit", String(BILLING_PAGE_SIZE));

      if (normalizedSearch) {
        params.set("search", normalizedSearch);
      }

      const separator = endpoint.includes("?") ? "&" : "?";

      return `${endpoint}${separator}${params.toString()}`;
    },
    [endpoint, normalizedSearch],
  );

  // First page: keep existing rows visible during search/filter changes.
  useEffect(() => {
    if (!enabled) return;

    const currentRequest = ++requestId.current;
    let cancelled = false;

    setError("");
    setLoading(!hasLoaded.current);
    setLoadingMore(false);
    setIsUpdating(true);

    const timer = setTimeout(
      async () => {
        try {
          const response = await api.get(makeUrl(1));

          if (cancelled || currentRequest !== requestId.current) return;

          const payload = response.data;

          const rows = Array.isArray(payload)
            ? payload
            : payload?.data ?? [];

          const responseMeta = Array.isArray(payload)
            ? {
                page: 1,
                limit: BILLING_PAGE_SIZE,
                total: rows.length,
                pages: rows.length ? 1 : 0,
              }
            : payload?.meta ?? {
                page: 1,
                limit: BILLING_PAGE_SIZE,
                total: rows.length,
                pages: rows.length ? 1 : 0,
              };

          setData(rows);
          setMeta(responseMeta);
          hasLoaded.current = true;
        } catch (err) {
          if (!cancelled && currentRequest === requestId.current) {
            setError(
              err?.response?.data?.message ||
                err?.response?.data?.error ||
                err?.message ||
                "Unable to load billing records.",
            );
          }
        } finally {
          if (!cancelled && currentRequest === requestId.current) {
            setLoading(false);
            setIsUpdating(false);
          }
        }
      },
      normalizedSearch ? 350 : 0,
    );

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [queryKey, enabled, makeUrl, normalizedSearch]);

  const loadMore = useCallback(async () => {
    if (
      loading ||
      loadingMore ||
      isUpdating ||
      meta.page >= meta.pages
    ) {
      return;
    }

    const currentRequest = requestId.current;
    const nextPage = meta.page + 1;

    setLoadingMore(true);
    setError("");

    try {
      const response = await api.get(makeUrl(nextPage));

      if (currentRequest !== requestId.current) return;

      const payload = response.data;

      const nextRows = Array.isArray(payload)
        ? payload
        : payload?.data ?? [];

      const nextMeta = Array.isArray(payload)
        ? {
            page: nextPage,
            limit: BILLING_PAGE_SIZE,
            total: meta.total,
            pages: meta.pages,
          }
        : payload?.meta ?? {
            ...meta,
            page: nextPage,
          };

      const idKey = endpoint.startsWith("/invoices")
        ? "invoice_id"
        : "payment_id";

      setData((previous) => {
        const existingIds = new Set(
          previous.map((item) => item[idKey]),
        );

        const uniqueRows = nextRows.filter(
          (item) => !existingIds.has(item[idKey]),
        );

        return [...previous, ...uniqueRows];
      });

      setMeta(nextMeta);
    } catch (err) {
      if (currentRequest === requestId.current) {
        setError(
          err?.response?.data?.message ||
            err?.response?.data?.error ||
            err?.message ||
            "Unable to load more records.",
        );
      }
    } finally {
      if (currentRequest === requestId.current) {
        setLoadingMore(false);
      }
    }
  }, [
    endpoint,
    loading,
    loadingMore,
    isUpdating,
    meta,
    makeUrl,
  ]);

  const reload = useCallback(() => {
    setRefreshKey((value) => value + 1);
  }, []);

  return {
    data,
    meta,
    loading,
    loadingMore,
    isUpdating,
    error,
    reload,
    loadMore,
    hasMore: meta.page < meta.pages,
  };
}

export default function Billing() {
  const [tab, setTab] = useState("invoices");

  const [invoiceSearch, setInvoiceSearch] = useState("");
  const [paymentSearch, setPaymentSearch] = useState("");
  const [paymentFilter, setPaymentFilter] = useState("");

  // Invoices and payments maintain independent pagination.
  // Payments are loaded only when their tab is first opened.
  const invoices = usePagedBillingList(
    "/invoices",
    invoiceSearch,
    true,
  );

  const paymentEndpoint = paymentFilter
    ? `/payments?payment_status=${encodeURIComponent(paymentFilter)}`
    : "/payments";

  const payments = usePagedBillingList(
    paymentEndpoint,
    paymentSearch,
    tab === "payments",
  );

  const [viewing, setViewing] = useState(null);
  const [openBooking, setOpenBooking] = useState(null);

  const active = tab === "invoices" ? invoices : payments;

  const invoiceColumns = [
    {
      key: "invoice_id",
      header: "Invoice",
      nowrap: true,
      render: (i) => (
        <span
          className="font-semibold"
          style={{ color: "var(--hotel-primary)" }}
        >
          INV-{String(i.display_invoice_number).padStart(3, "0")}
        </span>
      ),
    },
    {
      key: "guest_name",
      header: "Guest",
      nowrap: true,
    },
    {
      key: "room_number",
      header: "Room",
      nowrap: true,
    },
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
        <span className="font-semibold text-(--text-primary)">
          {money(i.grand_total)}
        </span>
      ),
    },
    {
      key: "paid",
      header: "Paid",
      align: "right",
      render: (i) => (
        <span className="text-(--text-secondary)">
          {money(i.paid)}
        </span>
      ),
    },
    {
      key: "balance",
      header: "Balance",
      align: "right",
      render: (i) => (
        <span
          className={
            Number(i.balance) > 0
              ? "font-semibold text-red-600"
              : "font-semibold text-emerald-600"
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
    {
      key: "guest_name",
      header: "Guest",
      nowrap: true,
    },
    {
      key: "room_number",
      header: "Room",
      nowrap: true,
    },
    {
      key: "amount",
      header: "Amount",
      align: "right",
      render: (p) => (
        <span className="font-semibold text-(--text-primary)">
          {money(p.amount)}
        </span>
      ),
    },
    {
      key: "payment_method",
      header: "Method",
    },
    {
      key: "payment_status",
      header: "Status",
      nowrap: true,
      render: (p) => (
        <span>
          <Badge status={p.payment_status} />
          {p.status_reason && (
            <span className="mt-1 block max-w-40 text-xs text-(--text-muted)">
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

  const inputClass =
    "h-11 w-full rounded-xl border border-(--border) bg-(--surface) pl-10 pr-3 text-sm text-(--text-primary) outline-none transition placeholder:text-(--text-muted) focus:border-(--hotel-primary) focus:ring-2 focus:ring-(--hotel-primary)/15";

  return (
    <div className="space-y-6">

      {/* Premium billing header */}
      <div
        className="relative isolate overflow-hidden rounded-2xl border px-5 py-6 shadow-sm sm:px-7"
        style={{
          background:
            "linear-gradient(115deg, color-mix(in srgb, var(--hotel-primary) 11%, var(--surface)), var(--surface) 65%, color-mix(in srgb, var(--hotel-accent) 12%, var(--surface)))",
          borderColor:
            "color-mix(in srgb, var(--hotel-primary) 22%, var(--border))",
        }}
      >
        <div
          className="pointer-events-none absolute -right-12 -top-20 h-64 w-64 rounded-full blur-3xl"
          style={{
            background: "var(--hotel-accent)",
            opacity: 0.15,
          }}
        />

        <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
          <div className="flex min-w-0 items-center gap-4">
            <div
              className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl border shadow-sm"
              style={{
                backgroundColor:
                  "color-mix(in srgb, var(--hotel-primary) 12%, var(--surface))",
                borderColor:
                  "color-mix(in srgb, var(--hotel-primary) 25%, var(--border))",
                color: "var(--hotel-primary)",
              }}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                className="h-7 w-7"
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
              <p
                className="mb-1 text-[10px] font-bold uppercase tracking-[0.2em]"
                style={{ color: "var(--hotel-primary)" }}
              >
                Finance management
              </p>

              <PageHeader
                title="Billing"
                subtitle="Manage invoices, track payments and monitor outstanding balances."
              />
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <div className="rounded-xl border border-(--border) bg-(--surface)/80 px-4 py-3 shadow-sm">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-(--text-muted)">
                Current section
              </p>
              <p className="mt-1 text-sm font-bold text-(--text-primary)">
                {tab === "invoices" ? "Invoice directory" : "Payment records"}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Tabs */}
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
              className={`relative flex flex-1 items-center justify-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--hotel-primary) sm:flex-none ${tab === key
                  ? "bg-(--surface) text-(--text-primary) shadow-sm ring-1 ring-(--border)"
                  : "text-(--text-secondary) hover:bg-(--surface) hover:text-(--text-primary)"
                }`}
              style={
                tab === key
                  ? {
                    boxShadow:
                      "inset 0 -2px 0 var(--hotel-primary), 0 1px 3px rgba(0,0,0,0.04)",
                  }
                  : undefined
              }
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{
                  backgroundColor:
                    tab === key ? "var(--hotel-primary)" : "var(--border)",
                }}
              />
              {label}
            </button>
          ))}
        </div>

        <p className="text-xs text-(--text-muted)">
          {tab === "invoices"
            ? "View generated invoices and outstanding balances"
            : "Review payment transactions and their status"}
        </p>
      </div>

      {/* Main directory */}
      <Card
        title={
          <div className="flex min-w-0 items-center gap-3">
            <div
              className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border"
              style={{
                backgroundColor:
                  "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
                borderColor:
                  "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
                color: "var(--hotel-primary)",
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
                  ? "Search and open generated invoices"
                  : "Search and review recorded transactions"}
              </p>
            </div>
          </div>
        }
        actions={
          tab === "payments" ? (
            <div className="w-full sm:w-40">
              <Select
                value={paymentFilter}
                onChange={(e) => setPaymentFilter(e.target.value)}
              >
                <option value="">Every status</option>
                <option value="Completed">Completed</option>
                <option value="Pending">Pending</option>
                <option value="Failed">Failed</option>
                <option value="Refunded">Refunded</option>
              </Select>
            </div>
          ) : null
        }
        className="hover:translate-y-0"
      >
        {/* Search bar */}
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-(--text-muted)"
            >
              <circle cx="10.8" cy="10.8" r="6.8" />
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="m16 16 4.5 4.5"
              />
            </svg>

            <input
              type="search"
              value={tab === "invoices" ? invoiceSearch : paymentSearch}
              onChange={(e) =>
                tab === "invoices"
                  ? setInvoiceSearch(e.target.value)
                  : setPaymentSearch(e.target.value)
              }
              placeholder={
                tab === "invoices"
                  ? "Search invoice number, guest, room or booking..."
                  : "Search guest, room, booking, transaction or method..."
              }
              className={inputClass}
            />
          </div>

          {(tab === "invoices" ? invoiceSearch : paymentSearch) && (
            <Button
              variant="secondary"
              onClick={() =>
                tab === "invoices"
                  ? setInvoiceSearch("")
                  : setPaymentSearch("")
              }
            >
              Clear search
            </Button>
          )}

          <Button
            variant="secondary"
            onClick={active.reload}
            disabled={active.isUpdating}
          >
            <span className="inline-flex items-center gap-2">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                className={`h-4 w-4 ${active.isUpdating ? "animate-spin" : ""}`}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M20 7v5h-5M4 17v-5h5"
                />
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M5.5 9A7 7 0 0 1 18 6l2 6M4 12l2 6a7 7 0 0 0 12.5-3"
                />
              </svg>
              Refresh
            </span>
          </Button>
        </div>

        {/* Results summary */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-(--text-secondary)">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: "var(--hotel-primary)" }}
            />
            <span>
              Showing{" "}
              <strong className="text-(--text-primary)">
                {active.data.length}
              </strong>{" "}
              of{" "}
              <strong className="text-(--text-primary)">
                {active.meta.total}
              </strong>{" "}
              {tab === "invoices" ? "invoices" : "payments"}
            </span>
          </div>

          {active.isUpdating && active.data.length > 0 && (
            <span className="text-xs text-(--text-muted)">
              Updating results...
            </span>
          )}
        </div>

        <ErrorBanner
          message={active.error}
          onRetry={active.reload}
        />

        {/* Table */}
        {active.loading && active.data.length === 0 ? (
          <div className="flex min-h-52 items-center justify-center">
            <Spinner label="Loading billing records..." />
          </div>
        ) : tab === "invoices" ? (
          <Table
            columns={invoiceColumns}
            rows={invoices.data}
            keyOf={(i) => i.invoice_id}
            onRowClick={(i) => setViewing(i.booking_id)}
            empty={
              invoiceSearch
                ? "No invoices match your search."
                : "No invoices have been raised yet."
            }
          />
        ) : (
          <Table
            columns={paymentColumns}
            rows={payments.data}
            keyOf={(p) => p.payment_id}
            onRowClick={(p) => setOpenBooking(p.booking_id)}
            empty={
              paymentSearch || paymentFilter
                ? "No payments match your search or filter."
                : "No payments recorded."
            }
          />
        )}

        {/* Load more */}
        {active.hasMore && (
          <div className="mt-5 flex flex-col items-center gap-2 border-t border-(--border) pt-5">
            <p className="text-xs text-(--text-muted)">
              {active.data.length} of {active.meta.total} records loaded
            </p>

            <Button
              variant="secondary"
              onClick={active.loadMore}
              disabled={active.loadingMore || active.isUpdating}
            >
              {active.loadingMore ? (
                <span className="inline-flex items-center gap-2">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                  Loading more...
                </span>
              ) : (
                `Load ${BILLING_PAGE_SIZE} more`
              )}
            </Button>
          </div>
        )}

        {!active.hasMore && active.data.length > 0 && (
          <p className="mt-5 border-t border-(--border) pt-4 text-center text-xs text-(--text-muted)">
            All {active.meta.total} records loaded
          </p>
        )}
      </Card>

      {/* Invoice detail */}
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

      {/* Booking detail */}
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
