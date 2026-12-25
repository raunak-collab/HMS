/**
 * Management Reports — Phase 1: the period summary.
 *
 * A read-only KPI board for a chosen date range, every figure straight from
 * GET /api/reports/summary (the server does all the arithmetic in NUMERIC; this
 * page only formats). The window is half-open `[from, to)` — `to` is the
 * exclusive end, so a full month is 1 Sep → 1 Oct.
 *
 * This is the analytical sibling of the operational Dashboard, which is left
 * exactly as it was.
 */
import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "../lib/api.js";
import { useResource } from "../hooks/useResource.js";
import { date, money, today } from "../lib/format.js";
import Spinner from "../components/Spinner.jsx";
import ErrorBanner from "../components/ErrorBanner.jsx";
import { Card, Field, Input, PageHeader, Select, Table } from "../components/ui.jsx";
import {
  ArrowUpRight, BedDouble, Calculator, Calendar1, ChartArea, ChartLine, ChartLineIcon, ChartNoAxesCombined, ForkKnife, IndianRupee, Info, Percent, Tag, Activity,
  CalendarPlus,
  LogIn,
  LogOut,
  CalendarX,
  BarChart,
  ChartColumn,
  ChartBarBig,
  ChartBar,
  ChartBarIcon,
  Theater,
  Gauge,
  UtensilsIcon,
  Utensils,
  Currency,
  CurrencyIcon,
  ClipboardList,
   WalletCards,
  ArrowDownToLine,
  Undo2,
  Scale,
   BookOpenText,
  ReceiptText,
  CalendarCheck,
  CircleDollarSign,
  HandCoins,
} from "lucide-react";


/**
 * Chart palette — validated for colour-vision deficiency against the light
 * chart surface (adjacent-pair ΔE 24.7 protan / 33.6 normal, both well above
 * the floor). Identity is never colour-alone: a legend is always present and
 * every value is reachable from the tooltip.
 */
const SERIES = [
  { key: "room_revenue", label: "Room", fill: "#2a78d6" },
  { key: "food_revenue", label: "Food", fill: "#eb6834" },
];

/** Compact axis money, en-IN style. Full precision stays in the tooltip. */
function compactMoney(value) {
  const n = Number(value) || 0;
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(1)}Cr`;
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  if (n >= 1000) return `₹${Math.round(n / 1000)}k`;
  return `₹${Math.round(n)}`;
}

/** A bar with only its top corners rounded, anchored to the baseline. */
function barPath(x, y, w, h, r) {
  const rr = Math.min(r, h, w / 2);
  if (h <= 0) return "";
  return `M${x},${y + h} L${x},${y + rr} Q${x},${y} ${x + rr},${y} L${x + w - rr},${y} Q${x + w},${y} ${x + w},${y + rr} L${x + w},${y + h} Z`;
}

/** "2026-09-18" -> "18"; month granularity -> "Sep". */
function bucketLabel(period, granularity) {
  const [y, m, d] = String(period).slice(0, 10).split("-").map(Number);
  if (granularity === "month") {
    return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" });
  }
  return String(d);
}

/** First day of the current month, as YYYY-MM-DD (local parts, no TZ shift). */
function monthStart() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
}

function usePagedReport(path, limit = 20) {
  const [data, setData] = useState([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");

  const requestId = useRef(0);
  const loadingMoreRef = useRef(false);

  const fetchPage = async (nextPage, append = false) => {
    const id = requestId.current;

    if (append) {
      if (loadingMoreRef.current) return;
      loadingMoreRef.current = true;
      setLoadingMore(true);
    } else {
      setLoading(true);
      setError("");
    }

    try {
      const response = await api.get(path, {
        params: { page: nextPage, limit },
      });

      // Ignore a response belonging to an older date range/path.
      if (id !== requestId.current) return;

      const rows = response.data?.data ?? [];
      const meta = response.data?.meta ?? {};

      setData((current) => append ? [...current, ...rows] : rows);
      setPage(Number(meta.page ?? nextPage));
      setTotal(Number(meta.total ?? rows.length));
      setHasMore(Boolean(meta.has_more));
      setError("");
    } catch (err) {
      if (id === requestId.current) {
        setError(errorMessage(err));
      }
    } finally {
      if (id === requestId.current) {
        setLoading(false);
        setLoadingMore(false);
      }
      if (append) loadingMoreRef.current = false;
    }
  };

  useEffect(() => {
    requestId.current += 1;
    const id = requestId.current;

    loadingMoreRef.current = false;
    setData([]);
    setPage(1);
    setTotal(0);
    setHasMore(false);
    setError("");

    if (!path) {
      setLoading(false);
      setLoadingMore(false);
      return;
    }

    setLoading(true);

    api.get(path, { params: { page: 1, limit } })
      .then((response) => {
        if (id !== requestId.current) return;

        const rows = response.data?.data ?? [];
        const meta = response.data?.meta ?? {};

        setData(rows);
        setPage(Number(meta.page ?? 1));
        setTotal(Number(meta.total ?? rows.length));
        setHasMore(Boolean(meta.has_more));
      })
      .catch((err) => {
        if (id === requestId.current) {
          setError(errorMessage(err));
        }
      })
      .finally(() => {
        if (id === requestId.current) setLoading(false);
      });

    return () => {
      // Invalidates any in-flight request when path/date changes.
      requestId.current += 1;
    };
  }, [path, limit]);

  const loadMore = () => {
    if (!path || loading || loadingMore || !hasMore) return;
    fetchPage(page + 1, true);
  };

  const reload = () => {
    if (!path) return;

    requestId.current += 1;
    const id = requestId.current;

    loadingMoreRef.current = false;
    setLoading(true);
    setLoadingMore(false);
    setError("");

    api.get(path, { params: { page: 1, limit } })
      .then((response) => {
        if (id !== requestId.current) return;

        const rows = response.data?.data ?? [];
        const meta = response.data?.meta ?? {};

        setData(rows);
        setPage(Number(meta.page ?? 1));
        setTotal(Number(meta.total ?? rows.length));
        setHasMore(Boolean(meta.has_more));
      })
      .catch((err) => {
        if (id === requestId.current) setError(errorMessage(err));
      })
      .finally(() => {
        if (id === requestId.current) setLoading(false);
      });
  };

  return {
    data,
    page,
    total,
    hasMore,
    loading,
    loadingMore,
    error,
    loadMore,
    reload,
  };
}

export default function Reports() {
  // Default: this month so far — from the 1st, up to (but not including)
  // tomorrow, so today's activity is counted.
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(today(1));
  const [granularity, setGranularity] = useState("day");

  const valid = from && to && from < to;
  const report = useResource(
    valid ? `/reports/summary?from=${from}&to=${to}` : null,
    { enabled: valid, cache: true }
  );
  // Phase 2: the trend and the room-performance breakdown, each loading and
  // failing independently of the KPI cards above.
  const series = useResource(
    valid ? `/reports/revenue?from=${from}&to=${to}&granularity=${granularity}` : null,
    { enabled: valid }
  );

  const roomTypes = usePagedReport(
    valid ? `/reports/rooms/types?from=${from}&to=${to}` : null
  );

  const roomList = usePagedReport(
    valid ? `/reports/rooms/list?from=${from}&to=${to}` : null
  );

  const restaurantCategories = usePagedReport(
    valid ? `/reports/restaurant/categories?from=${from}&to=${to}` : null
  );

  const restaurantItems = usePagedReport(
    valid ? `/reports/restaurant/items?from=${from}&to=${to}` : null
  );

  // Only summary figures; no unbounded category/item arrays.
  const restaurant = useResource(
    valid ? `/reports/restaurant/summary?from=${from}&to=${to}` : null,
    { enabled: valid }
  );

  const payments = useResource(
    valid ? `/reports/payments?from=${from}&to=${to}` : null,
    { enabled: valid }
  );
  const d = report.data;

  return (
    <div className="reports-page space-y-6 pb-8">
      {/* Reports page header */}
      <div className="reports-hero rounded-2xl border p-5 sm:p-6">
        <div
          className="pointer-events-none absolute -right-12 -top-16 h-48 w-48 rounded-full blur-3xl"
          style={{
            background: "var(--hotel-accent)",
            opacity: 0.16,
          }}
        />

        <div className="relative flex flex-col gap-5 sm:gap-6 lg:flex-row lg:items-center lg:justify-between">
          {/* Left content */}
          <div className="flex min-w-0 items-start gap-3 sm:items-center sm:gap-4">
            <div
              className="grid h-11 w-11 shrink-0 place-items-center rounded-xl ring-1 sm:h-14 sm:w-14 sm:rounded-2xl"
              style={{
                backgroundColor:
                  "color-mix(in srgb, var(--hotel-accent) 14%, var(--surface))",
                color: "var(--hotel-primary)",
                borderColor:
                  "color-mix(in srgb, var(--hotel-accent) 28%, var(--border))",
              }}
            >
              <ChartNoAxesCombined
                size={29}
                weight="duotone"
                className="h-5 w-5 sm:h-9 sm:w-9"
              />
            </div>

            <div className="min-w-0 flex-1">
              <p className="mb-1 font-bold uppercase tracking-[0.16em] reports-brand-text text-[10px] sm:tracking-[0.18em]">
                Business intelligence
              </p>

              <PageHeader
                title="Reports & Analytics"
                subtitle="Revenue, occupancy and activity for a selected period."
              />
            </div>
          </div>

          {/* Right content */}
          <div className="w-full sm:w-auto lg:shrink-0">
            <div className="flex items-center justify-between gap-3 rounded-xl border border-(--border) bg-(--surface-muted) px-3 py-2.5 sm:min-w-55 sm:px-4 sm:py-3">
              <div className="min-w-0">
                <p className="font-medium text-(--text-secondary) text-xs">
                  Analytics dashboard
                </p>

                <p className="mt-1 truncate font-semibold text-(--text-primary) text-sm">
                  Performance overview
                </p>
              </div>

              <div
                className="grid h-8 w-8 shrink-0 place-items-center rounded-lg sm:h-9 sm:w-9"
                style={{
                  backgroundColor:
                    "color-mix(in srgb, var(--hotel-primary) 10%, var(--surface))",
                  color: "var(--hotel-primary)",
                }}
              >
                <ChartLineIcon size={23} weight="duotone" />
              </div>
            </div>
          </div>
        </div>
      </div>
      {/* --- period filter ------------------------------------------------ */}

      <Card
        title={
          <div className="flex items-center gap-3">
            <div
              className="grid h-10 w-10 shrink-0 place-items-center rounded-xl ring-1"
              style={{
                backgroundColor:
                  "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
                color: "var(--hotel-primary)",
                borderColor:
                  "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
              }}
            >
              <Calendar1
                size={24}
                weight="duotone"
              />
            </div>

            <div>
              <p className="text-[15px] font-semibold text-(--text-primary)">
                Reporting period
              </p>
              <p className="mt-1 text-[13px] font-normal text-(--text-secondary)">
                Select the date range for your reports
              </p>
            </div>
          </div>
        }
        className="hover:translate-y-0"
      >
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="From" hint="Included.">
              <Input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </Field>

            <Field
              label="To"
              hint="Excluded — e.g. 1 Oct for all of September."
              error={
                from && to && from >= to
                  ? "`To` must be after `From`."
                  : undefined
              }
            >
              <Input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </Field>
          </div>

          {valid && d && (
            <div
              className="flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3"
              style={{
                borderColor: "color-mix(in srgb, var(--hotel-accent) 28%, var(--border))",
                backgroundColor: "color-mix(in srgb, var(--hotel-accent) 8%, var(--surface))",
              }}
            >
              <span
                className="inline-flex h-7 items-center rounded-lg border bg-(--surface) px-2.5 text-xs font-semibold"
                style={{
                  borderColor: "color-mix(in srgb, var(--hotel-accent) 30%, var(--border))",
                  color: "var(--hotel-primary)",
                }}
              >
                Selected period
              </span>

              <p className="text-xs font-medium text-(--text-secondary)">
                {date(from)} up to {date(to)} · {d.window_days} day{d.window_days === 1 ? "" : "s"}.
              </p>
            </div>
          )}
        </div>
      </Card>

      {!valid ? (
        <Card>
          <div className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
              <span className="text-lg">!</span>
            </span>
            <div>
              <p className="text-sm font-semibold text-amber-900">Invalid date range</p>
              <p className="mt-0.5 text-xs text-amber-700">
                Choose a valid date range. The end date must be after the start date.
              </p>
            </div>
          </div>
        </Card>
      ) : report.loading ? (
        <Spinner label="Building the report..." />
      ) : !d ? (
        <ErrorBanner message={report.error} onRetry={report.reload} />
      ) : (
        <>
          {/* --- revenue ---------------------------------------------------- */}

          <Card
            title={
              <div className="flex min-w-0 items-center gap-3">
                <div
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-xl ring-1"
                  style={{
                    backgroundColor:
                      "color-mix(in srgb, var(--hotel-accent) 14%, var(--surface))",
                    color: "var(--hotel-primary)",
                    borderColor:
                      "color-mix(in srgb, var(--hotel-accent) 28%, var(--border))",
                  }}
                >
                  <ChartLine size={24} weight="duotone" />
                </div>

                <div className="min-w-0">
                  <p className="text-sm font-bold tracking-tight text-(--text-primary) sm:text-[17px]">
                    Revenue overview
                  </p>
                  <p className="mt-0.5 text-sm font-normal leading-relaxed text-(--text-secondary)">
                    Billed revenue breakdown for the selected period
                  </p>
                </div>
              </div>
            }
            actions={
              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-(--border) bg-(--surface-muted) px-3 py-2 text-xs font-semibold text-(--text-secondary)">
                  <span className="h-1.5 w-1.5 rounded-full reports-brand-dot" />
                  Invoices raised
                </span>

                <button
                  type="button"
                  onClick={report.reload}
                  disabled={report.loading}
                  className="reports-load-more text-sm!"
                  title="Fetch the latest revenue overview from the server"
                >
                  {report.loading ? "Refreshing..." : "Refresh report"}
                </button>
              </div>
            }
            className="hover:translate-y-0"
          >
            <div className="space-y-4">

              {/* Featured total revenue */}
              <div
                className="relative isolate overflow-hidden rounded-2xl border p-5 sm:p-6"
                style={{
                  borderColor:
                    "color-mix(in srgb, var(--hotel-accent) 35%, var(--border))",
                  background:
                    "linear-gradient(115deg, color-mix(in srgb, var(--hotel-primary) 12%, var(--surface)), var(--surface) 68%, color-mix(in srgb, var(--hotel-accent) 15%, var(--surface)))",
                }}
              >
                <div
                  className="pointer-events-none absolute -right-12 -top-16 h-48 w-48 rounded-full blur-3xl"
                  style={{
                    background: "var(--hotel-accent)",
                    opacity: 0.2,
                  }}
                />

                <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="grid h-9 w-9 place-items-center rounded-xl border"
                        style={{
                          color: "var(--hotel-primary)",
                          backgroundColor:
                            "color-mix(in srgb, var(--hotel-primary) 12%, var(--surface))",
                          borderColor:
                            "color-mix(in srgb, var(--hotel-primary) 24%, var(--border))",
                        }}
                      >
                        <IndianRupee size={21} weight="duotone" />
                      </span>

                      <p className="text-xs font-bold uppercase tracking-[0.15em] reports-brand-text">
                        Total revenue
                      </p>
                    </div>

                    <p className="mt-4 break-words text-2xl font-extrabold tracking-tight reports-brand-text sm:text-3xl lg:text-4xl">
                      {money(d.total_revenue)}
                    </p>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-lg border bg-(--surface)/70 px-2.5 py-1.5 text-[11px] font-semibold reports-brand-text"
                        style={{
                          borderColor:
                            "color-mix(in srgb, var(--hotel-accent) 30%, var(--border))",
                        }}
                      >
                        <Calculator size={17} weight="duotone" />
                        Overall billed amount
                      </span>
                    </div>
                  </div>

                  <div
                    className="hidden h-24 w-24 shrink-0 place-items-center rounded-2xl border shadow-sm sm:grid"
                    style={{
                      backgroundColor:
                        "color-mix(in srgb, var(--hotel-primary) 9%, var(--surface))",
                      borderColor:
                        "color-mix(in srgb, var(--hotel-primary) 20%, var(--border))",
                      color: "var(--hotel-primary)",
                    }}
                  >
                    <ChartArea size={52} weight="duotone" />
                  </div>
                </div>
              </div>

              {/* Individual revenue cards */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">

                {/* Room revenue */}
                <div className="group rounded-xl border border-(--border) bg-(--surface) p-4 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div
                        className="grid h-11 w-11 shrink-0 place-items-center rounded-xl"
                        style={{
                          backgroundColor:
                            "color-mix(in srgb, var(--hotel-primary) 10%, var(--surface))",
                          color: "var(--hotel-primary)",
                        }}
                      >
                        <BedDouble size={25} weight="duotone" />
                      </div>
                      <p className="text-sm font-semibold text-(--text-secondary)">
                        Room revenue
                      </p>
                    </div>
                    <ArrowUpRight
                      size={20}
                      className="shrink-0 text-(--text-muted)"
                    />
                  </div>

                  <p className="mt-5 break-words text-xl font-bold tracking-tight text-(--text-primary)">
                    {money(d.room_revenue)}
                  </p>
                  <p className="mt-1 text-xs text-(--text-muted)">
                    Accommodation earnings
                  </p>
                </div>

                {/* Food revenue */}
                <div className="group rounded-xl border border-(--border) bg-(--surface) p-4 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div
                        className="grid h-10 w-10 shrink-0 place-items-center rounded-xl"
                        style={{
                          backgroundColor:
                            "color-mix(in srgb, var(--hotel-primary) 10%, var(--surface))",
                          color: "var(--hotel-primary)",
                        }}
                      >
                        <ForkKnife size={23} weight="duotone" />
                      </div>
                      <p className="text-sm font-semibold text-(--text-secondary)">
                        Food revenue
                      </p>
                    </div>
                    <ArrowUpRight
                      size={20}
                      className="shrink-0 text-(--text-muted)"
                    />
                  </div>

                  <p className="mt-5 break-words text-xl font-bold tracking-tight text-(--text-primary)">
                    {money(d.food_revenue)}
                  </p>
                  <p className="mt-1 text-xs text-(--text-muted)">
                    Restaurant &amp; food services
                  </p>
                </div>

                {/* Tax */}
                <div className="group rounded-xl border border-(--border) bg-(--surface) p-4 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div
                        className="grid h-10 w-10 shrink-0 place-items-center rounded-xl"
                        style={{
                          backgroundColor:
                            "color-mix(in srgb, var(--hotel-primary) 10%, var(--surface))",
                          color: "var(--hotel-primary)",
                        }}
                      >
                        <Percent size={23} weight="duotone" />
                      </div>
                      <p className="text-sm font-semibold text-(--text-secondary)">
                        Tax (GST)
                      </p>
                    </div>
                    <ArrowUpRight
                      size={20}
                      className="shrink-0 text-(--text-muted)"
                    />
                  </div>

                  <p className="mt-5 break-words text-xl font-bold tracking-tight text-(--text-primary)">
                    {money(d.tax)}
                  </p>
                  <p className="mt-1 text-xs text-(--text-muted)">
                    Tax included in billing
                  </p>
                </div>

                {/* Discounts */}
                <div className="group rounded-xl border border-(--border) bg-(--surface) p-4 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div
                        className="grid h-10 w-10 shrink-0 place-items-center rounded-xl"
                        style={{
                          backgroundColor:
                            "color-mix(in srgb, var(--hotel-primary) 10%, var(--surface))",
                          color: "var(--hotel-primary)",
                        }}
                      >
                        <Tag size={23} weight="duotone" />
                      </div>
                      <p className="text-sm font-semibold text-(--text-secondary)">
                        Discounts
                      </p>
                    </div>
                    <ArrowUpRight
                      size={20}
                      className="shrink-0 text-(--text-muted)"
                    />
                  </div>

                  <p className="mt-5 break-words text-xl font-bold tracking-tight text-(--text-primary)">
                    {money(d.discounts)}
                  </p>
                  <p className="mt-1 text-xs text-(--text-muted)">
                    Discounts applied to invoices
                  </p>
                </div>

              </div>

              {/* Revenue calculation information */}
              <div
                className="flex items-start gap-3 rounded-xl border p-3.5 sm:p-4"
                style={{
                  borderColor:
                    "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
                  backgroundColor:
                    "color-mix(in srgb, var(--hotel-accent) 6%, var(--surface))",
                }}
              >
                <span
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-xl"
                  style={{
                    backgroundColor:
                      "color-mix(in srgb, var(--hotel-primary) 11%, var(--surface))",
                    color: "var(--hotel-primary)",
                  }}
                >
                  <Info size={23} weight="duotone" />
                </span>

                <div className="min-w-0">
                  <p className="text-sm font-bold text-(--text-primary)">
                    Revenue calculation
                  </p>
                  <p className="mt-1 text-[13px] leading-relaxed text-(--text-secondary)">
                    Total = room + food + tax − discounts. Food is counted once,
                    inside the invoiced subtotal — never added twice.
                  </p>
                </div>
              </div>

            </div>
          </Card>


          {/* --- cash & occupancy ------------------------------------------- */}

          <div className="grid items-start gap-4 lg:grid-cols-2">
            {/* Cash & Receivables */}
            <Card
              title={
                <div className="flex items-center gap-3">
                  <div
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-xl ring-1"
                    style={{
                      backgroundColor: "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
                      color: "var(--hotel-primary)",
                      borderColor: "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
                    }}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-7 w-7">
                      <rect x="3" y="5" width="18" height="14" rx="2" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18m-13 5h4" />
                    </svg>
                  </div>
                  <div>
                    <p className="text-base font-semibold text-(--text-primary)">Cash & receivables</p>
                    <p className="mt-0.5 text-[13px] font-normal text-(--text-secondary)">Collection and pending payments</p>
                  </div>
                </div>
              }
              className="hover:translate-y-0"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div
                  className="reports-metric-panel reports-metric-panel-primary"
                >
                  <p className="text-sm font-semibold reports-brand-text">Payments collected</p>
                  <p className="mt-3 wrap-break-word text-xl font-bold tracking-tight reports-brand-text">
                    {money(d.payments_collected)}
                  </p>
                  <div className="mt-3 flex items-center gap-2">
                    <span className="h-1.5 w-1.5 rounded-full reports-brand-dot" />
                    <p className="text-xs text-(--text-secondary)">Completed payments in the period</p>
                  </div>
                </div>

                <div className="reports-metric-panel">
                  <p className="text-sm font-semibold text-(--text-secondary)">Outstanding</p>
                  <p className="mt-3 wrap-break-word text-xl font-bold tracking-tight text-(--text-primary)">
                    {money(d.outstanding)}
                  </p>
                  <div className="mt-3 flex items-center gap-2">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                    <p className="text-xs text-(--text-secondary)">Owed as of now (all stays)</p>
                  </div>
                </div>
              </div>
            </Card>

            {/* Occupancy */}
            <Card
              title={
                <div className="flex items-center gap-3">
                  <div
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-xl ring-1"
                    style={{
                      backgroundColor: "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
                      color: "var(--hotel-primary)",
                      borderColor: "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
                    }}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-7 w-7">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 20V8l9-5 9 5v12M3 12h18M7 20v-4h10v4" />
                    </svg>
                  </div>
                  <div>
                    <p className="text-base font-semibold text-(--text-primary)">Occupancy</p>
                    <p className="mt-0.5 text-[13px] font-normal text-(--text-secondary)">Room utilization and revenue performance</p>
                  </div>
                </div>
              }
              className="hover:translate-y-0"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="reports-metric-panel reports-metric-panel-primary sm:col-span-3">
                  <p className="text-sm font-semibold reports-brand-text">Occupancy rate</p>
                  <p className="mt-2 text-2xl font-bold tracking-tight reports-brand-text">
                    {`${Number(d.occupancy_percent)}%`}
                  </p>
                  <div className="mt-3 h-1.5 overflow-hidden rounded-full reports-brand-bg-strong">
                    <div
                      className="h-full rounded-full reports-brand-dot transition-all duration-500"
                      style={{
                        width: `${Math.min(100, Math.max(0, Number(d.occupancy_percent)))}%`,
                      }}
                    />
                  </div>
                </div>

                <div className="reports-kpi">
                  <p className="text-sm font-medium text-(--text-secondary)">ADR</p>
                  <p className="mt-3 break-words text-lg font-bold tracking-tight text-(--text-primary)">
                    {money(d.ADR)}
                  </p>
                  <p className="mt-1 text-xs text-(--text-muted)">Avg daily rate</p>
                </div>

                <div className="reports-kpi">
                  <p className="text-sm font-medium text-(--text-secondary)">RevPAR</p>
                  <p className="mt-3 break-words text-lg font-bold tracking-tight text-(--text-primary)">
                    {money(d.RevPAR)}
                  </p>
                  <p className="mt-1 text-xs text-(--text-muted)">Revenue per available room</p>
                </div>
              </div>
            </Card>
          </div>


          {/* --- activity --------------------------------------------------- */}


          <Card
            title={
              <div className="flex min-w-0 items-center gap-3">
                <div
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-xl ring-1"
                  style={{
                    backgroundColor:
                      "color-mix(in srgb, var(--hotel-accent) 13%, var(--surface))",
                    color: "var(--hotel-primary)",
                    borderColor:
                      "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
                  }}
                >
                  <Activity size={21} strokeWidth={1.8} />
                </div>

                <div className="min-w-0">
                  <p className="font-bold tracking-tight text-(--text-primary) text-base">
                    Activity overview
                  </p>
                  <p className="mt-0.5 text-[13px] font-normal leading-relaxed text-(--text-secondary)">
                    Booking and stay activity for the selected period
                  </p>
                </div>
              </div>
            }
            className="hover:translate-y-0"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">

              {/* Bookings created */}
              <div className="group relative overflow-hidden rounded-xl border border-(--border) bg-(--surface-muted) p-4 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
                <div className="flex items-center justify-between gap-2">
                  <div
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-xl"
                    style={{
                      backgroundColor:
                        "color-mix(in srgb, var(--hotel-primary) 11%, var(--surface))",
                      color: "var(--hotel-primary)",
                    }}
                  >
                    <CalendarPlus size={28} strokeWidth={1.8} />
                  </div>
                  <ArrowUpRight
                    size={22}
                    className="text-(--text-muted) transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                  />
                </div>

                <p className="mt-4 text-sm font-semibold text-(--text-secondary)">
                  Bookings created
                </p>
                <p className="mt-1 break-words text-2xl font-bold tracking-tight text-(--text-primary)">
                  {d.bookings_created}
                </p>
                <p className="mt-1 text-xs text-(--text-muted)">
                  New reservations
                </p>
              </div>

              {/* Arrivals */}
              <div className="group relative overflow-hidden rounded-xl border border-(--border) bg-(--surface-muted) p-4 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
                <div className="flex items-center justify-between gap-2">
                  <div
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-xl"
                    style={{
                      backgroundColor:
                        "color-mix(in srgb, var(--hotel-primary) 11%, var(--surface))",
                      color: "var(--hotel-primary)",
                    }}
                  >
                    <LogIn size={28} strokeWidth={1.8} />
                  </div>
                  <ArrowUpRight
                    size={22}
                    className="text-(--text-muted) transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                  />
                </div>

                <p className="mt-4 text-sm font-semibold text-(--text-secondary)">
                  Arrivals
                </p>
                <p className="mt-1 break-words text-2xl font-bold tracking-tight text-(--text-primary)">
                  {d.arrivals}
                </p>
                <p className="mt-1 text-xs text-(--text-muted)">
                  Guest check-ins
                </p>
              </div>

              {/* Departures */}
              <div className="group relative overflow-hidden rounded-xl border border-(--border) bg-(--surface-muted) p-4 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
                <div className="flex items-center justify-between gap-2">
                  <div
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-xl"
                    style={{
                      backgroundColor:
                        "color-mix(in srgb, var(--hotel-primary) 11%, var(--surface))",
                      color: "var(--hotel-primary)",
                    }}
                  >
                    <LogOut size={28} strokeWidth={1.8} />
                  </div>
                  <ArrowUpRight
                    size={22}
                    className="text-(--text-muted) transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                  />
                </div>

                <p className="mt-4 text-sm font-semibold text-(--text-secondary)">
                  Departures
                </p>
                <p className="mt-1 break-words text-2xl font-bold tracking-tight text-(--text-primary)">
                  {d.departures}
                </p>
                <p className="mt-1 text-xs text-(--text-muted)">
                  Guest check-outs
                </p>
              </div>

              {/* Cancellations */}
              <div className="group relative overflow-hidden rounded-xl border border-(--border) bg-(--surface-muted) p-4 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
                <div className="flex items-center justify-between gap-2">
                  <div
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-xl"
                    style={{
                      backgroundColor:
                        "color-mix(in srgb, var(--hotel-primary) 11%, var(--surface))",
                      color: "var(--hotel-primary)",
                    }}
                  >
                    <CalendarX size={28} strokeWidth={1.8} />
                  </div>
                  <ArrowUpRight
                    size={22}
                    className="text-(--text-muted) transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                  />
                </div>

                <p className="mt-4 text-sm font-semibold text-(--text-secondary)">
                  Cancellations
                </p>
                <p className="mt-1 break-words text-2xl font-bold tracking-tight text-(--text-primary)">
                  {d.cancellations}
                </p>
                <p className="mt-1 text-xs text-(--text-muted)">
                  Cancelled reservations
                </p>
              </div>

            </div>
          </Card>
        </>
      )}

      {/* --- PHASE 2: revenue trend ---------------------------------------- */}
      {valid && (

        <Card
          title={
            <div className="flex items-center gap-3">
              <div
                className="grid h-10 w-10.5 shrink-0 place-items-center rounded-xl ring-1"
                style={{
                  backgroundColor: "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
                  color: "var(--hotel-primary)",
                  borderColor: "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
                }}
              >
                <ChartColumn size={30} />
              </div>
              <div>
                <p className="text-base font-semibold text-(--text-primary)">Revenue trend</p>
                <p className="mt-0.5 text-sm font-normal text-(--text-secondary)">
                  Track room and food revenue over time
                </p>
              </div>
            </div>
          }
          actions={
            <div className="w-36">
              <Select value={granularity} onChange={(e) => setGranularity(e.target.value)}>
                <option value="day">By day</option>
                <option value="month">By month</option>
              </Select>
            </div>
          }
          className="hover:translate-y-0"
        >
          <div className="reports-chart-surface">
            {series.loading ? (
              <Spinner label="Loading the trend..." />
            ) : series.error ? (
              <ErrorBanner message={series.error} onRetry={series.reload} />
            ) : (
              <RevenueChart
                buckets={series.data?.buckets ?? []}
                granularity={granularity}
              />
            )}
          </div>
        </Card>

      )}

      {/* --- PHASE 2: room performance -------------------------------------- */}
      {valid && (

        <Card
          title={
            <div className="flex items-center gap-3">
              <div
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border"
                style={{
                  backgroundColor: "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
                  borderColor: "color-mix(in srgb, var(--hotel-primary) 14%, transparent)",
                  color: "var(--hotel-primary)",
                }}
              >
                <Gauge size={27} strokeWidth={1.8} />
              </div>
              <div>
                <h3 className="text-base font-semibold text-(--text-primary)">
                  Room performance
                </h3>
                <p className="mt-0.5 text-[13px] font-normal text-(--text-secondary)">
                  Occupancy and revenue breakdown
                </p>
              </div>
            </div>
          }
          actions={
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-(--border) bg-(--surface-muted) px-3 py-1.5 text-xs font-medium text-(--text-secondary)">
              <span className="h-1.5 w-1.5 rounded-full reports-brand-dot" />
              Room-nights in the period
            </span>
          }
        >
          <div className="space-y-7">
            {/* By room type */}
            <div>
              <div className="mb-3 flex items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-semibold text-(--text-primary)">
                    By room type
                  </h4>
                  <p className="mt-0.5 text-[13px] text-(--text-secondary)">
                    Performance grouped by accommodation category
                  </p>
                </div>
                <span
                  className="rounded-md px-2 py-1 text-[10px] sm:text-xs font-semibold uppercase tracking-wide"
                  style={{
                    backgroundColor: "color-mix(in srgb, var(--hotel-accent) 10%, var(--surface))",
                    color: "var(--hotel-primary)",
                  }}
                >
                  Room types
                </span>
              </div>

              <div className="reports-table-wrap overflow-x-auto">
                <Table
                  columns={[
                    {
                      key: "room_type",
                      header: "Type",
                      nowrap: true,
                      render: (r) => (
                        <span className="font-semibold text-(--text-primary)">
                          {r.room_type}
                        </span>
                      ),
                    },
                    { key: "room_count", header: "Rooms", align: "right" },
                    { key: "nights_available", header: "Nights avail.", align: "right" },
                    { key: "nights_sold", header: "Nights sold", align: "right" },
                    {
                      key: "occupancy_percent",
                      header: "Occupancy",
                      align: "right",
                      render: (r) => `${Number(r.occupancy_percent)}%`,
                    },
                    {
                      key: "room_revenue",
                      header: "Room revenue",
                      align: "right",
                      render: (r) => money(r.room_revenue),
                    },
                    {
                      key: "adr",
                      header: "ADR",
                      align: "right",
                      render: (r) => money(r.adr),
                    },
                    {
                      key: "revpar",
                      header: "RevPAR",
                      align: "right",
                      render: (r) => money(r.revpar),
                    },
                  ]}
                  rows={roomTypes.data}
                  keyOf={(r) => r.room_type}
                  empty="No rooms to report on."
                />
              </div>
              {roomTypes.loading && roomTypes.data.length === 0 && (
                <p className="py-3 text-center text-xs text-(--text-secondary)">
                  Loading room types...
                </p>
              )}

              {roomTypes.error && (
                <ErrorBanner message={roomTypes.error} onRetry={roomTypes.reload} />
              )}

              {roomTypes.hasMore && (
                <div className="mt-3 flex justify-center">
                  <button
                    type="button"
                    onClick={roomTypes.loadMore}
                    disabled={roomTypes.loadingMore}
                    className="reports-load-more"
                  >
                    {roomTypes.loadingMore ? "Loading..." : "Load more room types"}
                  </button>
                </div>
              )}

              {!roomTypes.loading && !roomTypes.error && roomTypes.data.length > 0 && (
                <p className="mt-2 text-center text-xs text-(--text-secondary)">
                  Showing {roomTypes.data.length} of {roomTypes.total} room types
                </p>
              )}
            </div>

            {/* By room */}
            <div>
              <div className="mb-3 flex items-center justify-between gap-3">
                <div>
                  <h4 className="text-[15px] font-semibold text-(--text-primary)">
                    By room
                  </h4>
                  <p className="mt-0.5 text-[13px] text-(--text-secondary)">
                    Individual room-level performance
                  </p>
                </div>
                <span
                  className="rounded-md px-2 py-1 text-[10px] sm:text-xs font-semibold uppercase tracking-wide"
                  style={{
                    backgroundColor: "color-mix(in srgb, var(--hotel-accent) 10%, var(--surface))",
                    color: "var(--hotel-primary)",
                  }}
                >
                  Individual rooms
                </span>
              </div>

              <div className="reports-table-wrap overflow-x-auto">
                <Table
                  columns={[
                    {
                      key: "room_number",
                      header: "Room",
                      nowrap: true,
                      render: (r) => (
                        <span>
                          <span className="font-semibold text-(--text-primary)">
                            {r.room_number}
                          </span>
                          <span className="mt-0.5 block text-xs text-(--text-secondary)">
                            {r.room_type}
                          </span>
                        </span>
                      ),
                    },
                    { key: "nights_available", header: "Nights avail.", align: "right" },
                    { key: "nights_sold", header: "Nights sold", align: "right" },
                    {
                      key: "occupancy_percent",
                      header: "Occupancy",
                      align: "right",
                      render: (r) => `${Number(r.occupancy_percent)}%`,
                    },
                    {
                      key: "room_revenue",
                      header: "Room revenue",
                      align: "right",
                      render: (r) => money(r.room_revenue),
                    },
                    {
                      key: "adr",
                      header: "ADR",
                      align: "right",
                      render: (r) => money(r.adr),
                    },
                    {
                      key: "revpar",
                      header: "RevPAR",
                      align: "right",
                      render: (r) => money(r.revpar),
                    },
                  ]}
                  rows={roomList.data}
                  keyOf={(r) => r.room_id}
                  empty="No rooms to report on."
                />
              </div>
              {roomList.loading && roomList.data.length === 0 && (
                <p className="py-3 text-center text-xs text-(--text-secondary)">
                  Loading rooms...
                </p>
              )}

              {roomList.error && (
                <ErrorBanner message={roomList.error} onRetry={roomList.reload} />
              )}

              {roomList.hasMore && (
                <div className="mt-3 flex justify-center">
                  <button
                    type="button"
                    onClick={roomList.loadMore}
                    disabled={roomList.loadingMore}
                    className="reports-load-more"
                  >
                    {roomList.loadingMore ? "Loading..." : "Load more rooms"}
                  </button>
                </div>
              )}

              {!roomList.loading && !roomList.error && roomList.data.length > 0 && (
                <p className="mt-2 text-center text-xs text-(--text-secondary)">
                  Showing {roomList.data.length} of {roomList.total} rooms
                </p>
              )}
            </div>

            {/* Revenue basis information */}
            <div
              className="reports-note"
              style={{
                borderColor: "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
                backgroundColor: "color-mix(in srgb, var(--hotel-accent) 7%, var(--surface))",
              }}
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg reports-brand-bg-strong reports-brand-text">
                <Info size={26} />
              </div>
              <div>
                <p className="text-sm font-semibold reports-brand-text">
                  Understanding room revenue
                </p>
                <p className="mt-1 text-xs leading-relaxed text-(--text-secondary)">
                  Room revenue here is the <em>stay</em> basis — nights sold in the
                  period × the room's rate — which is what ADR and RevPAR are defined
                  on. It is a different basis from the billed revenue in the cards
                  above.
                </p>
              </div>
            </div>
          </div>
        </Card>

      )}

      {/* --- PHASE 3A: restaurant sales ----------------------------------- */}
      {valid && (

        <Card
          title={
            <div className="flex items-center gap-3">
              <div
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
                style={{
                  backgroundColor: "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
                  borderColor: "color-mix(in srgb, var(--hotel-primary) 14%, transparent)",
                  color: "var(--hotel-primary)",
                }}
              >
                <Utensils size={23} strokeWidth={1.8} />
              </div>
              <div>
                <h3 className="text-base font-semibold text-(--text-primary)">
                  Restaurant sales
                </h3>
                <p className="mt-0.5 text-[13px] font-normal text-(--text-secondary)">
                  Food and beverage sales overview
                </p>
              </div>
            </div>
          }
          actions={
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-(--border) bg-(--surface-muted) px-3 py-1.5 text-xs font-medium text-(--text-secondary)">
              <span className="h-1.5 w-1.5 rounded-full reports-brand-dot" />
              Orders placed in the period
            </span>
          }
        >
          {restaurant.loading ? (
            <Spinner label="Loading restaurant sales..." />
          ) : restaurant.error ? (
            <ErrorBanner message={restaurant.error} onRetry={restaurant.reload} />
          ) : (
            <div className="space-y-6">
              {/* Summary */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:max-w-xl">
                <div className="relative overflow-hidden rounded-xl border reports-brand-border reports-brand-bg-soft p-4">
                  <div className="absolute -right-5 -top-5 h-20 w-20 rounded-full reports-brand-bg-soft blur-2xl" />
                  <div className="relative">
                    <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg reports-brand-bg-strong reports-brand-text">
                      <IndianRupee />
                    </div>
                    <p className="text-sm font-medium text-(--text-secondary)">
                      Total sales
                    </p>
                    <p className="mt-1 text-2xl font-bold tracking-tight reports-brand-text">
                      {money(restaurant.data?.total_sales)}
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-(--border) bg-(--surface) p-4">
                  <div
                    className="mb-3 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border"
                    style={{
                      backgroundColor: "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
                      borderColor: "color-mix(in srgb, var(--hotel-primary) 14%, transparent)",
                      color: "var(--hotel-primary)",
                    }}
                  >
                    <ClipboardList size={23} strokeWidth={1.8} />
                  </div>
                  <p className="text-[13px] font-medium text-(--text-secondary)">
                    Orders
                  </p>
                  <p className="mt-1 text-2xl font-bold tracking-tight text-(--text-primary)">
                    {restaurant.data?.order_count ?? 0}
                  </p>
                  <p className="mt-1 text-xs text-(--text-secondary)">
                    Non-cancelled orders
                  </p>
                </div>
              </div>

              {/* Tables */}
              <div className="grid gap-6 lg:grid-cols-2">
                <div className="min-w-0">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <div>
                      <h4 className="text-[15px] font-semibold text-(--text-primary)">
                        By category
                      </h4>
                      <p className="mt-0.5 text-[13px] text-(--text-secondary)">
                        Sales grouped by food category
                      </p>
                    </div>
                    <span className="rounded-md reports-brand-bg px-2 py-1 text-[11px] font-semibold uppercase tracking-wide reports-brand-text">
                      Categories
                    </span>
                  </div>

                  <div className="reports-table-wrap overflow-x-auto">
                    <Table
                      columns={[
                        {
                          key: "category",
                          header: "Category",
                          nowrap: true,
                          render: (r) => (
                            <span className="font-semibold text-(--text-primary)">
                              {r.category}
                            </span>
                          ),
                        },
                        { key: "quantity", header: "Qty", align: "right" },
                        {
                          key: "sales",
                          header: "Sales",
                          align: "right",
                          render: (r) => money(r.sales),
                        },
                      ]}
                      rows={restaurantCategories.data}
                      keyOf={(r) => r.category}
                      empty="No food orders in this period."
                    />
                  </div>
                  {restaurantCategories.loading && restaurantCategories.data.length === 0 && (
                    <p className="py-3 text-center text-xs text-(--text-secondary)">
                      Loading categories...
                    </p>
                  )}

                  {restaurantCategories.error && (
                    <ErrorBanner
                      message={restaurantCategories.error}
                      onRetry={restaurantCategories.reload}
                    />
                  )}

                  {restaurantCategories.hasMore && (
                    <div className="mt-3 flex justify-center">
                      <button
                        type="button"
                        onClick={restaurantCategories.loadMore}
                        disabled={restaurantCategories.loadingMore}
                        className="reports-load-more"
                      >
                        {restaurantCategories.loadingMore ? "Loading..." : "Load more categories"}
                      </button>
                    </div>
                  )}

                  {!restaurantCategories.loading && !restaurantCategories.error && restaurantCategories.data.length > 0 && (
                    <p className="mt-2 text-center text-xs text-(--text-secondary)">
                      Showing {restaurantCategories.data.length} of {restaurantCategories.total} categories
                    </p>
                  )}
                </div>

                <div className="min-w-0">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <div>
                      <h4 className="text-[15px] font-semibold text-(--text-primary)">
                        Top items
                      </h4>
                      <p className="mt-0.5 text-[13px] text-(--text-secondary)">
                        Best-performing menu items
                      </p>
                    </div>
                    <span className="rounded-md reports-brand-bg px-2 py-1 text-[11px] font-semibold uppercase tracking-wide reports-brand-text">
                      Menu items
                    </span>
                  </div>

                  <div className="reports-table-wrap overflow-x-auto">
                    <Table
                      columns={[
                        {
                          key: "name",
                          header: "Item",
                          nowrap: true,
                          render: (r) => (
                            <span>
                              <span className="font-semibold text-(--text-primary)">
                                {r.name}
                              </span>
                              <span className="mt-0.5 block text-[13px] text-(--text-secondary)">
                                {r.category}
                              </span>
                            </span>
                          ),
                        },
                        { key: "quantity", header: "Qty", align: "right" },
                        {
                          key: "sales",
                          header: "Sales",
                          align: "right",
                          render: (r) => money(r.sales),
                        },
                      ]}
                      rows={restaurantItems.data}
                      keyOf={(r) => `${r.menu_item_id ?? "x"}-${r.name}`}
                      empty="No food orders in this period."
                    />
                  </div>
                  {restaurantItems.loading && restaurantItems.data.length === 0 && (
                    <p className="py-3 text-center text-xs text-(--text-secondary)">
                      Loading menu items...
                    </p>
                  )}

                  {restaurantItems.error && (
                    <ErrorBanner
                      message={restaurantItems.error}
                      onRetry={restaurantItems.reload}
                    />
                  )}

                  {restaurantItems.hasMore && (
                    <div className="mt-3 flex justify-center">
                      <button
                        type="button"
                        onClick={restaurantItems.loadMore}
                        disabled={restaurantItems.loadingMore}
                        className="reports-load-more"
                      >
                        {restaurantItems.loadingMore ? "Loading..." : "Load more items"}
                      </button>
                    </div>
                  )}

                  {!restaurantItems.loading && !restaurantItems.error && restaurantItems.data.length > 0 && (
                    <p className="mt-2 text-center text-xs text-(--text-secondary)">
                      Showing {restaurantItems.data.length} of {restaurantItems.total} menu items
                    </p>
                  )}
                </div>
              </div>

              {/* Sales calculation note */}
              <div className="flex items-start gap-3 rounded-xl border border-amber-200/70 bg-amber-50/50 px-4 py-4">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
                  <Info size={19} strokeWidth={2} />
                </div>

                <div className="min-w-0">
                  <p className="text-sm font-semibold text-amber-800">
                    Understanding restaurant sales
                  </p>

                  <p className="mt-1 text-[13px] leading-relaxed text-(--text-secondary)">
                    Sales are counted by when the order was <em>placed</em>{" "}
                    (<code>order_time</code>), excluding cancelled orders, at the price
                    charged on each line. Lines with no linked menu item show as{" "}
                    <em>Unattributed</em>. This is a different basis from the billed food
                    revenue in the cards above, so the two need not match.
                  </p>
                </div>
              </div>
            </div>
          )}
        </Card>

      )}

      {/* --- PHASE 3A: payment summary ------------------------------------ */}
      {valid && (

       
<Card
  title={
    <div className="flex items-center gap-3">
      <div
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
        style={{
          backgroundColor: "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
          borderColor: "color-mix(in srgb, var(--hotel-primary) 14%, transparent)",
          color: "var(--hotel-primary)",
        }}
      >
        <WalletCards size={22} strokeWidth={1.8} />
      </div>

      <div>
        <h3 className="text-base font-semibold text-(--text-primary)">
          Payment summary
        </h3>
        <p className="mt-0.5 text-[13px] font-normal text-(--text-secondary)">
          Collection and refund breakdown
        </p>
      </div>
    </div>
  }
  actions={
    <span className="inline-flex items-center gap-1.5 rounded-lg border border-(--border) bg-(--surface-muted) px-3 py-1.5 text-xs font-medium text-(--text-secondary)">
      <span className="h-1.5 w-1.5 rounded-full reports-brand-dot" />
      By payment date
    </span>
  }
>
  {payments.loading ? (
    <Spinner label="Loading payment summary..." />
  ) : payments.error ? (
    <ErrorBanner message={payments.error} onRetry={payments.reload} />
  ) : (
    <div className="space-y-6">

      {/* Payment KPIs */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">

        {/* Collected */}
        <div className="relative overflow-hidden rounded-xl border reports-brand-border reports-brand-bg-soft p-4">
          <div className="absolute -right-5 -top-5 h-20 w-20 rounded-full reports-brand-bg-soft blur-2xl" />

          <div className="relative">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg reports-brand-bg-strong reports-brand-text">
              <HandCoins size={25} strokeWidth={1.9} />
            </div>

            <p className="text-sm font-medium text-(--text-secondary)">
              Collected
            </p>

            <p className="mt-1 text-2xl font-bold tracking-tight reports-brand-text">
              {money(payments.data?.collected_total)}
            </p>

            <p className="mt-1 text-xs text-(--text-secondary)">
              Completed payments
            </p>
          </div>
        </div>

        {/* Refunds */}
        <div className="rounded-xl border border-(--border) bg-(--surface) p-4">
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-amber-200/70 bg-amber-50 text-amber-700">
            <Undo2 size={24} strokeWidth={1.9} />
          </div>

          <p className="text-sm font-medium text-(--text-secondary)">
            Refunds
          </p>

          <p className="mt-1 text-2xl font-bold tracking-tight text-(--text-primary)">
            {money(payments.data?.refunds_total)}
          </p>

          <p className="mt-1 text-xs text-(--text-secondary)">
            Refunded payment amounts
          </p>
        </div>

        {/* Net collected */}
        <div className="rounded-xl border border-(--border) bg-(--surface) p-4 sm:col-span-2 lg:col-span-1">
          <div
            className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border"
            style={{
              backgroundColor: "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
              borderColor: "color-mix(in srgb, var(--hotel-primary) 14%, transparent)",
              color: "var(--hotel-primary)",
            }}
          >
            <Scale size={24} strokeWidth={1.9} />
          </div>

          <p className="text-sm font-medium text-(--text-secondary)">
            Net collected
          </p>

          <p className="mt-1 text-2xl font-bold tracking-tight text-(--text-primary)">
            {money(payments.data?.net_collected)}
          </p>

          <p className="mt-1 text-xs text-(--text-secondary)">
            Collected − refunds
          </p>
        </div>
      </div>

      {/* Payment method table */}
      <div>
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h4 className="text-[15px] font-semibold text-(--text-primary)">
              By method
            </h4>
            <p className="mt-0.5 text-[13px] text-(--text-secondary)">
              Payment distribution by collection method
            </p>
          </div>

          <span className="rounded-md reports-brand-bg px-2 py-1 text-[11px] font-semibold uppercase tracking-wide reports-brand-text">
            Breakdown
          </span>
        </div>

        <div className="reports-table-wrap overflow-x-auto">
          <Table
            columns={[
              {
                key: "method",
                header: "Method",
                nowrap: true,
                render: (r) => (
                  <span className="font-semibold text-(--text-primary)">
                    {r.method}
                  </span>
                ),
              },
              { key: "count", header: "Payments", align: "right" },
              {
                key: "amount",
                header: "Amount",
                align: "right",
                render: (r) => money(r.amount),
              },
            ]}
            rows={payments.data?.by_method ?? []}
            keyOf={(r) => r.method}
            empty="No payments collected in this period."
          />
        </div>
      </div>

      {/* Payment calculation note */}
      <div className="flex items-start gap-3 rounded-xl border border-amber-200/70 bg-amber-50/50 px-4 py-4">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
          <Info size={19} strokeWidth={2} />
        </div>

        <div className="min-w-0">
          <p className="text-sm font-semibold text-amber-800">
            Understanding payment figures
          </p>

          <p className="mt-1 text-[13px] leading-relaxed text-(--text-secondary)">
            Collected and refunds are summed by each payment's{" "}
            <code>paid_at</code> date. A refunded payment is counted as a refund
            on its original payment date (the schema keeps no separate refund
            date), so net = collected − refunds. Only <em>Completed</em> payments
            count as collected; the by-method amounts sum to Collected.
          </p>
        </div>
      </div>
    </div>
  )}
</Card>

      )}

      {/* --- how the figures are calculated (documentation) --------------- */}


<Card
  title={
    <div className="flex items-center gap-3">
      <div
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
        style={{
          backgroundColor: "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
          borderColor: "color-mix(in srgb, var(--hotel-primary) 14%, transparent)",
          color: "var(--hotel-primary)",
        }}
      >
        <BookOpenText size={22} strokeWidth={1.8} />
      </div>

      <div>
        <h3 className="text-base font-semibold text-(--text-primary)">
          How these figures are calculated
        </h3>
        <p className="mt-0.5 text-[13px] font-normal text-(--text-secondary)">
          Metric definitions and reporting methodology
        </p>
      </div>
    </div>
  }
>
  <div className="space-y-4">

    {/* Introduction */}
    <div
      className="flex items-start gap-3 rounded-xl border px-4 py-3.5"
      style={{
        borderColor: "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
        backgroundColor: "color-mix(in srgb, var(--hotel-accent) 7%, var(--surface))",
      }}
    >
      <div
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg reports-brand-bg-strong reports-brand-text"
      >
        <Info size={19} strokeWidth={1.9} />
      </div>

      <p className="pt-0.5 text-[13px] leading-relaxed text-(--text-secondary)">
        A breakdown of the calculation basis behind each metric in this report.
      </p>
    </div>

    {/* Metric definitions */}
    <div className="divide-y divide-(--border)">

      {/* Revenue */}
      <div className="py-4 first:pt-1">
        <div className="mb-2 flex items-center gap-2.5">
          <div
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
            style={{
              backgroundColor: "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
              color: "var(--hotel-primary)",
            }}
          >
            <ReceiptText size={18} strokeWidth={1.8} />
          </div>

          <h4 className="text-[15px] font-semibold text-(--text-primary)">
            Revenue
          </h4>
        </div>

        <p className="pl-0 text-[13px] leading-relaxed text-(--text-secondary)">
          (total, room, food, tax, discounts) is <em>billed</em> revenue — the
          invoices whose <code>generated_at</code> falls in the period. Food is
          counted once, inside the invoiced subtotal, so total = room + food +
          tax − discounts and food is never double-counted.
        </p>
      </div>

      {/* Room / food split */}
      <div className="py-4">
        <div className="mb-2 flex items-center gap-2.5">
          <div
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
            style={{
              backgroundColor: "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
              color: "var(--hotel-primary)",
            }}
          >
            <BedDouble size={18} strokeWidth={1.8} />
          </div>

          <h4 className="text-[15px] font-semibold text-(--text-primary)">
            Room / food split
          </h4>
        </div>

        <p className="text-[13px] leading-relaxed text-(--text-secondary)">
          The split is reconstructed as room = nights × the room's <em>current</em>{" "}
          <code>price_per_night</code>, food = the remainder of the invoiced
          subtotal. The current rate is used because the system keeps no
          historical room-rate snapshot; a stay's rate is not changed after its
          invoice is raised.
        </p>
      </div>

      {/* Payments collected */}
      <div className="py-4">
        <div className="mb-2 flex items-center gap-2.5">
          <div
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
            style={{
              backgroundColor: "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
              color: "var(--hotel-primary)",
            }}
          >
            <WalletCards size={18} strokeWidth={1.8} />
          </div>

          <h4 className="text-[15px] font-semibold text-(--text-primary)">
            Payments collected
          </h4>
        </div>

        <p className="text-[13px] leading-relaxed text-(--text-secondary)">
          Payments collected is a cash figure — Completed payments by their{" "}
          <code>paid_at</code> timestamp — not derived from invoice totals.
        </p>
      </div>

      {/* Arrivals and occupancy */}
      <div className="py-4">
        <div className="mb-2 flex items-center gap-2.5">
          <div
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
            style={{
              backgroundColor: "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
              color: "var(--hotel-primary)",
            }}
          >
            <CalendarCheck size={18} strokeWidth={1.8} />
          </div>

          <h4 className="text-[15px] font-semibold text-(--text-primary)">
            Arrivals, departures and occupancy
          </h4>
        </div>

        <p className="text-[13px] leading-relaxed text-(--text-secondary)">
          These use the stay dates (<code>check_in</code> / <code>check_out</code>),
          and occupancy is room-nights sold ÷ available room-nights over the
          period.
        </p>
      </div>

      {/* Cancellations */}
      <div className="py-4">
        <div className="mb-2 flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
            <CalendarX size={18} strokeWidth={1.8} />
          </div>

          <h4 className="text-[15px] font-semibold text-(--text-primary)">
            Cancellations
          </h4>
        </div>

        <p className="text-[13px] leading-relaxed text-(--text-secondary)">
          Cancellations are counted by the booking's <code>check_in</code> in
          the period, because the schema has no cancellation timestamp.
        </p>
      </div>

      {/* Outstanding */}
      <div className="py-4">
        <div className="mb-2 flex items-center gap-2.5">
          <div
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
            style={{
              backgroundColor: "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
              color: "var(--hotel-primary)",
            }}
          >
            <CircleDollarSign size={18} strokeWidth={1.8} />
          </div>

          <h4 className="text-[15px] font-semibold text-(--text-primary)">
            Outstanding
          </h4>
        </div>

        <p className="text-[13px] leading-relaxed text-(--text-secondary)">
          Outstanding is a current snapshot of what is owed as of now (all
          stays), not bounded to the selected period.
        </p>
      </div>

      {/* Restaurant sales */}
      <div className="py-4">
        <div className="mb-2 flex items-center gap-2.5">
          <div
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
            style={{
              backgroundColor: "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
              color: "var(--hotel-primary)",
            }}
          >
            <Utensils size={18} strokeWidth={1.8} />
          </div>

          <h4 className="text-[15px] font-semibold text-(--text-primary)">
            Restaurant sales
          </h4>
        </div>

        <p className="text-[13px] leading-relaxed text-(--text-secondary)">
          Restaurant sales count non-cancelled food orders by when they were{" "}
          <em>placed</em> (<code>order_time</code>), at the price charged on each
          line. Lines not linked to a menu item show as <em>Unattributed</em>.
          This order-time basis differs from the invoice-dated food revenue
          above.
        </p>
      </div>

      {/* Payment summary */}
      <div className="py-4 last:pb-1">
        <div className="mb-2 flex items-center gap-2.5">
          <div
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
            style={{
              backgroundColor: "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
              color: "var(--hotel-primary)",
            }}
          >
            <WalletCards size={18} strokeWidth={1.8} />
          </div>

          <h4 className="text-[15px] font-semibold text-(--text-primary)">
            Payment summary
          </h4>
        </div>

        <p className="text-[13px] leading-relaxed text-(--text-secondary)">
          Payment summary sums Completed payments as collected and Refunded
          payments as refunds, both by <code>paid_at</code>; net = collected −
          refunds. A refund is attributed to the original payment's date, as
          the schema stores no separate refund date.
        </p>
      </div>
    </div>
  </div>
</Card>

    </div>
  );
}

/**
 * Revenue trend — room and food stacked per period.
 *
 * Stacked bars because the question is "how much, and of what" over discrete
 * periods. One y-axis only. Identity is carried by the legend and the tooltip,
 * never by colour alone; a 2px surface gap separates the two segments.
 */

function RevenueChart({ buckets, granularity }) {
  const [hover, setHover] = useState(null);

  if (!buckets.length) {
    return (
      <p className="py-10 text-center text-sm text-(--text-secondary)">
        No periods in this range.
      </p>
    );
  }

  const totals = buckets.map((b) =>
    SERIES.reduce(
      (s, x) => s + Math.max(0, Number(b[x.key]) || 0),
      0
    )
  );

  const peak = Math.max(...totals, 0);
  const hasRevenue = peak > 0;

  const W = 760;
  const H = 240;
  const PAD = { top: 18, right: 16, bottom: 34, left: 68 };

  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const slot = plotW / buckets.length;
  const barW = Math.min(30, slot * 0.66);

  const scale = (v) =>
    hasRevenue ? (v / peak) * plotH : 0;

  const labelEvery = Math.ceil(buckets.length / 12);
  const ticks = [0, 0.5, 1].map((f) => peak * f);

  // Keep tooltip inside chart boundaries.
  const tooltipLeft = (() => {
    const percentage =
      ((hover + 0.5) / buckets.length) * 100;

    if (percentage > 72) {
      return `calc(${percentage}% - 11rem)`;
    }

    return `calc(${percentage}% + 0.75rem)`;
  })();

  return (
    <div className="relative min-w-0">
      {/* Chart surface */}
      <div className="relative rounded-xl border border-(--border) bg-(--surface) p-3 sm:p-4">
        <div className="relative w-full">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="block h-auto w-full overflow-visible"
            role="img"
            aria-label={`Revenue by ${granularity}, room and food`}
          >
            {/* Y-axis gridlines and labels */}
            {ticks.map((t, i) => {
              const y = PAD.top + plotH - scale(t);

              return (
                <g key={i}>
                  <line
                    x1={PAD.left}
                    y1={y}
                    x2={W - PAD.right}
                    y2={y}
                    stroke="var(--border)"
                    strokeWidth="1"
                    strokeDasharray={i === 0 ? "0" : "4 5"}
                  />

                  <text
                    x={PAD.left - 10}
                    y={y + 4}
                    textAnchor="end"
                    fontSize="11"
                    fill="var(--text-secondary)"
                    className="tabular-nums"
                  >
                    {compactMoney(t)}
                  </text>
                </g>
              );
            })}

            {/* Revenue bars */}
            {buckets.map((b, i) => {
              const x =
                PAD.left + i * slot + (slot - barW) / 2;

              const room = Math.max(
                0,
                Number(b.room_revenue) || 0
              );

              const food = Math.max(
                0,
                Number(b.food_revenue) || 0
              );

              const roomH = scale(room);
              const foodH = scale(food);

              const GAP =
                food > 0 && room > 0 ? 2 : 0;

              const baseY = PAD.top + plotH;
              const roomY = baseY - roomH;
              const foodY = roomY - GAP - foodH;

              const active = hover === i;

              return (
                <g
                  key={b.period}
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                  className="cursor-crosshair"
                >
                  {/* Hover hit area */}
                  <rect
                    x={PAD.left + i * slot}
                    y={PAD.top}
                    width={slot}
                    height={plotH}
                    fill={active ? "var(--hotel-primary)" : "transparent"}
                    opacity={active ? 0.055 : 0}
                    rx="4"
                  />

                  {room > 0 && (
                    <path
                      d={barPath(
                        x,
                        roomY,
                        barW,
                        roomH,
                        food > 0 ? 0 : 4
                      )}
                      fill={SERIES[0].fill}
                      opacity={active ? 1 : 0.88}
                    />
                  )}

                  {food > 0 && (
                    <path
                      d={barPath(x, foodY, barW, foodH, 4)}
                      fill={SERIES[1].fill}
                      opacity={active ? 1 : 0.88}
                    />
                  )}

                  {i % labelEvery === 0 && (
                    <text
                      x={x + barW / 2}
                      y={H - 10}
                      textAnchor="middle"
                      fontSize="11"
                      fill="var(--text-secondary)"
                    >
                      {bucketLabel(b.period, granularity)}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Baseline */}
            <line
              x1={PAD.left}
              y1={PAD.top + plotH}
              x2={W - PAD.right}
              y2={PAD.top + plotH}
              stroke="var(--border-strong)"
              strokeWidth="1.2"
            />
          </svg>
        </div>
      </div>

      {/* Legend */}
      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl border border-(--border) bg-(--surface) px-4 py-3">
        {SERIES.map((s) => (
          <span
            key={s.key}
            className="inline-flex items-center gap-2 text-xs text-(--text-secondary)"
          >
            <span
              className="h-2.5 w-2.5 rounded-sm"
              style={{ background: s.fill }}
            />
            <span className="font-medium">
              {s.label} revenue
            </span>
          </span>
        ))}

        {!hasRevenue && (
          <span className="text-xs text-(--text-muted)">
            No revenue billed in this range.
          </span>
        )}
      </div>

      {/* Tooltip */}
      {hover !== null && (
        <div
          className="pointer-events-none absolute top-2 z-20 w-44 rounded-xl border border-(--border) bg-(--surface) p-3 shadow-[0_12px_35px_rgba(15,23,42,0.14)]"
          style={{
            left: tooltipLeft,
          }}
        >
          <p className="mb-2 border-b border-(--border) pb-2 text-xs font-semibold text-(--text-primary)">
            {date(buckets[hover].period)}
          </p>

          {SERIES.map((s) => (
            <p
              key={s.key}
              className="flex items-center justify-between gap-2 py-1 text-xs text-(--text-secondary)"
            >
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-2 w-2 rounded-sm"
                  style={{ background: s.fill }}
                />
                {s.label}
              </span>

              <span className="font-semibold tabular-nums text-(--text-primary)">
                {money(buckets[hover][s.key])}
              </span>
            </p>
          ))}

          <p className="mt-2 flex justify-between gap-2 border-t border-(--border) pt-2 text-xs font-bold text-(--text-primary)">
            <span>Total</span>
            <span className="tabular-nums">
              {money(buckets[hover].total_revenue)}
            </span>
          </p>
        </div>
      )}
    </div>
  );
}