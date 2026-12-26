/**
 * §33  Inventory.
 *
 * Two things this screen does that the old API could not support:
 *
 *  - Low stock is decided by the SERVER (`needs_reorder`, computed as
 *    quantity <= minimum_stock in the SELECT). React does not recompute it,
 *    because a second copy of that rule is a second chance to disagree.
 *
 *  - Stock moves by a DELTA with a REQUIRED reason, and every change is
 *    recorded. "Why did we lose forty towels" now has an answer.
 */
import {
  useState,
  useEffect,
  useRef,
  useCallback,
} from "react";
import { useResource, useMutation } from "../hooks/useResource.js";
import { useAuth } from "../context/useAuth.js";
import { api } from "../lib/api.js";
import { dateTime } from "../lib/format.js";
import Spinner from "../components/Spinner.jsx";
import ErrorBanner from "../components/ErrorBanner.jsx";
import {
  Badge,
  Button,
  Card,
  Detail,
  Field,
  Input,
  Modal,
  Select,
  Table,
  Textarea,
} from "../components/ui.jsx";
import {
  AlertTriangle,
  Boxes,
  Package,
  Plus,
  ShieldCheck,
  Search,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  X,
} from "lucide-react";

const INVENTORY_PAGE_SIZE = 30;
const INVENTORY_DEBOUNCE_MS = 350;
const INVENTORY_CACHE_TTL = 40 * 1000;
const INVENTORY_MAX_CACHE = 30;

function normalizeInventoryResponse(response, page) {
  if (Array.isArray(response)) {
    return {
      data: response,
      meta: {
        page,
        limit: INVENTORY_PAGE_SIZE,
        total: response.length,
        pages: 1,
      },
    };
  }

  const data = Array.isArray(response?.data)
    ? response.data
    : [];

  const meta = response?.meta ?? {};

  return {
    data,
    meta: {
      page: Number(meta.page) || page,
      limit: Number(meta.limit) || INVENTORY_PAGE_SIZE,
      total: Number(meta.total) || 0,
      pages: Number(meta.pages) || 0,
    },
  };
}

function useInventoryItems({ onlyLow }) {
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);

  const [result, setResult] = useState({
    data: [],
    meta: {
      page: 1,
      limit: INVENTORY_PAGE_SIZE,
      total: 0,
      pages: 0,
    },
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const cacheRef = useRef(new Map());
  const inFlightRef = useRef(new Map());
  const controllersRef = useRef(new Map());
  const requestIdRef = useRef(0);

  const filterKey = JSON.stringify({
    low_stock: onlyLow,
    search: debouncedSearch.trim(),
  });

  // Debounce search and return to the first page only after typing settles.
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput);
      setPage(1);
    }, INVENTORY_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [searchInput]);

  const getCachedPage = useCallback((key) => {
    const cache = cacheRef.current;
    const entry = cache.get(key);

    if (!entry) return null;

    if (Date.now() - entry.time > INVENTORY_CACHE_TTL) {
      cache.delete(key);
      return null;
    }

    // Refresh LRU position.
    cache.delete(key);
    cache.set(key, entry);

    return entry.value;
  }, []);

  const saveCachedPage = useCallback((key, value) => {
    const cache = cacheRef.current;

    cache.delete(key);
    cache.set(key, {
      value,
      time: Date.now(),
    });

    while (cache.size > INVENTORY_MAX_CACHE) {
      const oldestKey = cache.keys().next().value;
      cache.delete(oldestKey);
    }
  }, []);

  const abortAll = useCallback(() => {
    for (const controller of controllersRef.current.values()) {
      controller.abort();
    }

    controllersRef.current.clear();
    inFlightRef.current.clear();
  }, []);

  const requestPage = useCallback(
    async (targetPage, targetFilterKey, targetOnlyLow, targetSearch) => {
      const cacheKey = `${targetFilterKey}:page:${targetPage}`;

      const cached = getCachedPage(cacheKey);

      if (cached) {
        return cached;
      }

      const existingRequest = inFlightRef.current.get(cacheKey);

      if (existingRequest) {
        return existingRequest;
      }

      const controller = new AbortController();

      const params = new URLSearchParams({
        page: String(targetPage),
        limit: String(INVENTORY_PAGE_SIZE),
      });

      if (targetOnlyLow) {
        params.set("low_stock", "true");
      }

      if (targetSearch.trim()) {
        params.set("search", targetSearch.trim());
      }

      const request = api
        .get(`/inventory?${params.toString()}`, {
          signal: controller.signal,
        })
        .then((response) => {
          const normalized = normalizeInventoryResponse(
            response.data,
            targetPage
          );

          saveCachedPage(cacheKey, normalized);
          return normalized;
        })
        .finally(() => {
          // Do not let an older request remove a newer request's entry.
          if (inFlightRef.current.get(cacheKey) === request) {
            inFlightRef.current.delete(cacheKey);
          }

          if (controllersRef.current.get(cacheKey) === controller) {
            controllersRef.current.delete(cacheKey);
          }
        });

      inFlightRef.current.set(cacheKey, request);
      controllersRef.current.set(cacheKey, controller);

      // Attach the signal to the request's rejection path.
      return request.catch((err) => {
        if (controller.signal.aborted) {
          throw err;
        }

        throw err;
      });
    },
    [getCachedPage, saveCachedPage]
  );

  // Cancel requests belonging to the previous filter combination.
  useEffect(() => {
    abortAll();

    return () => {
      abortAll();
    };
  }, [filterKey, abortAll]);

  // Load the selected page and prefetch only the immediate next page.
  useEffect(() => {
    let active = true;
    const requestId = ++requestIdRef.current;

    setLoading(true);
    setError("");

    const currentSearch = debouncedSearch.trim();

    requestPage(
      page,
      filterKey,
      onlyLow,
      currentSearch
    )
      .then((response) => {
        if (!active || requestId !== requestIdRef.current) return;

        setResult(response);
        setLoading(false);
      })
      .catch((err) => {
        if (!active || requestId !== requestIdRef.current) return;

        if (
          err?.code === "ERR_CANCELED" ||
          err?.name === "CanceledError"
        ) {
          return;
        }

        setError(
          err?.response?.data?.message ||
          err?.message ||
          "Unable to load inventory."
        );

        setLoading(false);
      });

    // Prefetch only the next page, never the entire result set.
    requestPage(
      page + 1,
      filterKey,
      onlyLow,
      currentSearch
    ).catch(() => {
      // Prefetch errors should not interrupt the current page.
    });

    return () => {
      active = false;
    };
  }, [
    page,
    filterKey,
    onlyLow,
    debouncedSearch,
    refreshKey,
    requestPage,
  ]);

  const reload = useCallback(() => {
    abortAll();
    cacheRef.current.clear();
    setRefreshKey((value) => value + 1);
  }, [abortAll]);

  const clearFilters = useCallback(() => {
    setSearchInput("");
    setDebouncedSearch("");
    setPage(1);
  }, []);

  return {
    data: result.data,
    meta: result.meta,
    page,
    loading,
    error,
    searchInput,
    setSearchInput,
    setPage,
    clearFilters,
    reload,
  };
}

export default function Inventory() {
  const { role } = useAuth();
  const canAdjust = ["Admin", "Manager", "Housekeeping", "Restaurant"].includes(role);
  const canEdit = ["Admin", "Manager", "Housekeeping"].includes(role);

  const [onlyLow, setOnlyLow] = useState(false);

  const items = useInventoryItems({
    onlyLow,
  });

  const [adjusting, setAdjusting] = useState(null);
  const [editing, setEditing] = useState(null);
  const [history, setHistory] = useState(null);
  const [notice, setNotice] = useState("");

  // This count represents the currently loaded page.
  // The needs_reorder decision itself remains server-owned.
  const lowCount = items.data.filter((item) => item.needs_reorder).length;
  // Server-owned needs_reorder flag controls priority.
  // Stable sort keeps the original order within each group.
  const displayItems = [...items.data].sort(
    (a, b) =>
      Number(Boolean(b.needs_reorder)) -
      Number(Boolean(a.needs_reorder))
  );

  const columns = [
    {
      key: "item_name",
      header: "Item",
      nowrap: true,
      render: (i) => (
        <span className="block min-w-0">
          <span className="font-semibold text-(--text-primary)">
            {i.item_name}
          </span>
          {i.supplier && (
            <span className="mt-0.5 block text-xs text-(--text-secondary)">
              {i.supplier}
            </span>
          )}
        </span>
      ),
    },
    {
      key: "quantity",
      header: "In stock",
      align: "right",
      render: (i) => (
        <span
          className={
            i.needs_reorder
              ? "font-semibold text-red-700"
              : "font-medium text-(--text-primary)"
          }
        >
          {Number(i.quantity)} {i.unit}
        </span>
      ),
    },
    {
      key: "minimum_stock",
      header: "Minimum",
      align: "right",
      render: (i) => (
        <span className="text-(--text-secondary)">
          {Number(i.minimum_stock)} {i.unit}
        </span>
      ),
    },
    {
      key: "needs_reorder",
      header: "Stock alert",
      nowrap: true,
      render: (i) =>
        i.needs_reorder ? (
          <Badge tone="red">
            <span className="inline-flex items-center gap-1">
              <AlertTriangle size={12} />
              Reorder
            </span>
          </Badge>
        ) : (
          <span className="text-sm text-(--text-muted)">Healthy</span>
        ),
    },
    {
      key: "status",
      header: "Status",
      render: (i) => <Badge status={i.status} />,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      nowrap: true,
      render: (i) => (
        <div className="flex flex-wrap justify-end gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setHistory(i)}
          >
            History
          </Button>

          {canAdjust && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setAdjusting(i)}
            >
              Adjust
            </Button>
          )}

          {canEdit && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setEditing(i)}
            >
              Edit
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">

      <div className="hms-premium-surface relative isolate overflow-hidden rounded-2xl p-5 shadow-(--shadow-card) sm:p-6">
        <div
          className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full blur-3xl"
          style={{
            background: "var(--hotel-accent)",
            opacity: 0.16,
          }}
        />

        <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
          <div className="flex items-start gap-4">
            <div
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border"
              style={{
                backgroundColor: "color-mix(in srgb, var(--hotel-accent) 14%, var(--surface))",
                color: "var(--hotel-primary)",
                borderColor: "color-mix(in srgb, var(--hotel-accent) 28%, var(--border))",
              }}
            >
              <Boxes size={24} strokeWidth={1.8} />
            </div>

            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-(--hotel-primary)">
                Stock & Supplies
              </p>

              <h1 className="mt-1 text-2xl font-bold tracking-tight text-(--text-primary) sm:text-3xl">
                Inventory
              </h1>

              <p className="mt-1 max-w-xl text-sm sm:text-[15px] leading-6 text-(--text-secondary)">
                Track stock levels, manage supplies and review every stock movement.
              </p>
            </div>
          </div>

          {canEdit && (
            <Button
              onClick={() => setEditing({})}
              className="w-full sm:w-auto"
            >
              <span className="flex items-center text-white justify-center gap-2">
                <Plus size={16} />
                Add item
              </span>
            </Button>
          )}
        </div>
      </div>
    
<div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
  {[
    {
      label: "Inventory records",
      value: items.meta.total,
      note: "Matching the current filters",
      icon: <Package size={22} strokeWidth={1.9} />,
    },
    {
      label: "Low stock on this page",
      value: lowCount,
      note: "Based on server reorder flags",
      icon: <AlertTriangle size={22} strokeWidth={1.9} />,
    },
    {
      label: "Within stock level",
      value: Math.max(0, items.data.length - lowCount),
      note: "Loaded items above reorder level",
      icon: <ShieldCheck size={22} strokeWidth={1.9} />,
    },
  ].map((metric) => (
    <div
      key={metric.label}
      className="
        hms-card hms-interactive
        flex items-start justify-between gap-3
        rounded-2xl p-4 sm:p-5
        transition-all duration-200
        hover:-translate-y-0.5 hover:shadow-md
      "
    >
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-(--text-secondary)">
          {metric.label}
        </p>

        <p className="mt-3 text-[26px] font-bold leading-none tracking-tight tabular-nums text-(--text-primary) sm:text-[30px]">
          {metric.value}
        </p>

        <p className="mt-2.5 text-[13px] leading-relaxed text-(--text-muted)">
          {metric.note}
        </p>
      </div>

      <div className="hms-form-brand-icon flex h-11 w-11 shrink-0 items-center justify-center rounded-xl">
        {metric.icon}
      </div>
    </div>
  ))}
</div>


      {/* Display the result of a successful stock adjustment. */}
      {notice && (
        <div
          className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 shadow-sm"
          role="status"
          aria-live="polite"
        >
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 font-bold text-emerald-700">
            ✓
          </span>
          <p className="min-w-0 flex-1 leading-6">{notice}</p>
          <button
            type="button"
            onClick={() => setNotice("")}
            className="shrink-0 rounded-md px-2 py-1 text-emerald-700 transition hover:bg-emerald-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            aria-label="Dismiss notification"
          >
            ×
          </button>
        </div>
      )}


      {/* Low stock warning is based entirely on the server's needs_reorder flag. */}
      {lowCount > 0 && !onlyLow && (
        <div className="
    relative isolate overflow-hidden
    flex flex-col gap-4
    rounded-2xl border border-red-300
    bg-linear-to-r from-red-50 via-rose-50 to-orange-50
    p-4 shadow-sm
    sm:flex-row sm:items-center sm:justify-between sm:p-5
    dark:border-red-500/40
    dark:from-red-950/70 dark:via-rose-950/50 dark:to-orange-950/30
  ">
          {/* Warning glow */}
          <div
            aria-hidden="true"
            className="
        pointer-events-none absolute -right-10 -top-12
        h-40 w-40 rounded-full
        bg-red-400/20 blur-3xl
        dark:bg-red-500/15
      "
          />

          <div className="relative flex min-w-0 items-start gap-3.5">
            <span className="
        flex h-12 w-12 shrink-0 items-center justify-center
        rounded-xl border border-red-300!
        bg-red-100! text-red-700!
        shadow-sm
        dark:border-red-500/40!
        dark:bg-red-500/20! dark:text-red-300!
      ">
              <AlertTriangle size={23} strokeWidth={2.2} />
            </span>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="
            text-sm font-extrabold tracking-tight
            text-red-950! dark:text-red-200!
          ">
                  Low stock alert
                </p>

                <span className="
            inline-flex items-center gap-1.5
            rounded-full border border-red-300
            bg-red-100 px-2.5 py-1
            text-[10px] font-extrabold uppercase tracking-wider
            text-red-800!
            dark:border-red-500/40!
            dark:bg-red-500/20 dark:text-red-200!
          ">
                  <span className="h-1.5 w-1.5 rounded-full bg-red-600! dark:bg-red-400!" />
                  Action required
                </span>
              </div>

              <p className="
          mt-1.5 text-sm font-medium leading-relaxed
          text-red-900! dark:text-red-200/90!
        ">
                <span className="font-extrabold tabular-nums">
                  {lowCount}
                </span>{" "}
                low-stock item{lowCount === 1 ? "" : "s"} on this page.
                Please review stock levels and arrange replenishment.
              </p>
            </div>
          </div>

          <div className="relative shrink-0">
            <Button
              size="sm"
              variant="danger"
              onClick={() => setOnlyLow(true)}
            >
              <span className="flex items-center gap-2">
                View low stock
                <icon name="arrow-right" size="14" />
              </span>
            </Button>
          </div>
        </div>
      )}

      <Card
        title={onlyLow ? "Items needing a reorder" : "Inventory items"}
        actions={
          onlyLow ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setOnlyLow(false);
                items.setPage(1);
              }}
            >
              Show all items
            </Button>
          ) : null
        }
      >
        <div className="space-y-4">
          {/* Search and filters */}
          <div className="rounded-2xl border border-(--border) bg-(--surface-muted)/60 p-3 sm:p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">

              <div className="relative min-w-0 flex-1">
                <Search
                  size={17}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-(--text-muted)"
                />

                <Input
                  value={items.searchInput}
                  onChange={(e) => items.setSearchInput(e.target.value)}
                  placeholder="Search item, supplier or unit..."
                  className="w-full pl-10"
                />

                {items.searchInput && (
                  <button
                    type="button"
                    onClick={items.clearFilters}
                    aria-label="Clear search"
                    className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-(--text-muted) transition hover:bg-(--surface-muted) hover:text-(--text-primary)"
                  >
                    <X size={15} />
                  </button>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={items.clearFilters}
                  disabled={!items.searchInput && !onlyLow}
                >
                  Clear filters
                </Button>

                <Button
                  size="sm"
                  variant="secondary"
                  onClick={items.reload}
                  disabled={items.loading}
                >
                  <span className="flex items-center gap-1.5">
                    <RefreshCw
                      size={14}
                      className={items.loading ? "animate-spin" : ""}
                    />
                    Refresh
                  </span>
                </Button>
              </div>
            </div>

            {/* Result information */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 py-4">
                <span className="text-sm font-semibold text-(--text-primary)">
                  {items.meta.total} items
                </span>

                {lowCount > 0 && (
                  <Badge tone="red">
                    {lowCount} need reorder
                  </Badge>
                )}
              </div>

              <span className="text-xs font-medium text-(--text-muted)">
                Showing {items.data.length} of {items.meta.total}
              </span>
            </div>

            <ErrorBanner
              message={items.error}
              onRetry={items.reload}
            />

            {items.loading ? (
              <div className="flex min-h-48 items-center justify-center">
                <Spinner label="Loading inventory..." />
              </div>
            ) : (
              <>
                <Table
                  columns={columns}
                  rows={displayItems}
                  keyOf={(i) => i.item_id}
                  empty={
                    items.searchInput.trim()
                      ? "No inventory items match your search."
                      : onlyLow
                        ? "Everything is above its reorder level."
                        : "No inventory items yet."
                  }
                />

                {/* Previous / Next pagination */}
                <div className="flex flex-col gap-3 border-t border-(--border) pt-4 sm:flex-row sm:items-center sm:justify-between">

                  <p className="text-sm text-(--text-secondary)">
                    Page {items.page} of {Math.max(1, items.meta.pages)}
                  </p>

                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={items.loading || items.page <= 1}
                      onClick={() => {
                        items.setPage((current) => Math.max(1, current - 1));
                      }}
                    >
                      <span className="flex items-center gap-1.5">
                        <ChevronLeft size={15} />
                        Previous
                      </span>
                    </Button>

                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={
                        items.loading ||
                        items.meta.pages === 0 ||
                        items.page >= items.meta.pages
                      }
                      onClick={() => {
                        items.setPage((current) => current + 1);
                      }}
                    >
                      <span className="flex items-center gap-1.5">
                        Next
                        <ChevronRight size={15} />
                      </span>
                    </Button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </Card>

      {adjusting && (
        <AdjustForm
          item={adjusting}
          onClose={() => setAdjusting(null)}
          onSaved={(result) => {
            setAdjusting(null);
            setNotice(
              `${adjusting.item_name}: ${Number(result.movement.change) > 0 ? "+" : ""
              }${Number(result.movement.change)} ${adjusting.unit} — now ${Number(result.quantity)
              } ${adjusting.unit}.`
            );
            items.reload();
          }}
        />
      )}

      {editing && (
        <ItemForm
          item={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            items.reload();
          }}
        />
      )}

      {history && (
        <HistoryPanel
          item={history}
          onClose={() => setHistory(null)}
        />
      )}
    </div>
  );
}

function AdjustForm({ item, onClose, onSaved }) {
  const { run, busy, error } = useMutation();
  const [direction, setDirection] = useState("in");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");

  const change =
    direction === "in" ? Number(amount || 0) : -Number(amount || 0);

  const after = Number(item.quantity) + change;
  const wouldGoNegative = after < 0;

  async function submit(event) {
    event?.preventDefault();

    const result = await run((api) =>
      api.patch(`/inventory/${item.item_id}/adjust`, {
        change,
        reason,
      })
    );

    if (result.ok) onSaved(result.data);
  }

  return (
    <Modal
      open
      title={`Adjust ${item.item_name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={submit}
            disabled={
              busy ||
              !amount ||
              Number(amount) <= 0 ||
              !reason.trim() ||
              wouldGoNegative
            }
          >
            {busy ? "Saving..." : "Record movement"}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-5">
        <ErrorBanner message={error} />

        <div
          className="rounded-xl border p-4"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--surface-muted)",
          }}
        >
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-(--text-secondary)">
            Current stock
          </p>
          <Detail label="In stock now" strong>
            {Number(item.quantity)} {item.unit}
          </Detail>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Direction" required>
            <Select
              value={direction}
              onChange={(e) => setDirection(e.target.value)}
              className="w-full"
            >
              <option value="in">Stock in (+)</option>
              <option value="out">Stock out (−)</option>
            </Select>
          </Field>

          <Field
            label={`Quantity (${item.unit})`}
            required
            error={
              wouldGoNegative
                ? `Only ${Number(item.quantity)} ${item.unit} in stock.`
                : undefined
            }
          >
            <Input
              type="number"
              min="0.01"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </Field>
        </div>

        {/**
          * A reason is REQUIRED, not optional. It used to be accepted and then
          * thrown away, which is how a stock ledger becomes a list of
          * unexplained numbers.
          */}
        <Field
          label="Reason"
          required
          hint="Recorded permanently against this movement, with your name and the time."
        >
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
            rows={3}
            placeholder="Delivery from ABC Supplies / damaged in transit / used for room 201"
          />
        </Field>

        {amount && !wouldGoNegative && (
          <div
            className="rounded-xl border px-4 py-3"
            style={{
              borderColor: "color-mix(in srgb, var(--hotel-accent) 30%, var(--border))",
              backgroundColor: "color-mix(in srgb, var(--hotel-accent) 9%, var(--surface))",
            }}
          >
            <p className="mb-1 text-xs font-medium text-(--text-secondary)">
              Expected stock balance
            </p>

            <p className="text-sm text-(--text-primary)">
              {Number(item.quantity)}{" "}
              <span className="mx-1 text-(--text-muted)">→</span>
              <span className="font-semibold text-(--hotel-primary)">
                {after}
              </span>{" "}
              {item.unit}
            </p>
          </div>
        )}

        <button type="submit" className="hidden" aria-hidden="true" />
      </form>
    </Modal>
  );
}

function ItemForm({ item, onClose, onSaved }) {
  const isNew = !item.item_id;
  const { role } = useAuth();

  // Adding a brand-new unit name is the same bar as any other catalogue
  // change (item_name, room_type...) - Manager/Admin only. Everyone who can
  // edit an item can still pick from the existing list.
  const canAddUnit = ["Admin", "Manager"].includes(role);

  const { run, busy, error } = useMutation();
  const units = useResource("/inventory/units");

  const [form, setForm] = useState({
    item_name: item.item_name ?? "",
    unit: item.unit ?? "",
    quantity: item.quantity ?? "0",
    minimum_stock: item.minimum_stock ?? "0",
    supplier: item.supplier ?? "",
    status: item.status ?? "Active",
  });

  const [addingUnit, setAddingUnit] = useState(false);
  const [newUnit, setNewUnit] = useState("");
  const unitMutation = useMutation();

  const set = (key) => (e) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const unitOptions = units.data ?? [];

  // Default to the item's own current unit if editing, otherwise the first
  // predefined option, once the list has loaded - never leave the select
  // sitting on a blank choice. Derived at render time (not via an effect)
  // so there's no extra render pass just to fill in a default.
  const effectiveUnit =
    form.unit || item.unit || unitOptions[0]?.unit_name || "";

  /**
   * Save is held back while there is no unit to send (the list failed to
   * load - usually a database that has not been migrated), and while a new
   * unit is typed but not yet added: saving then would quietly use whatever
   * the dropdown last held instead of the unit being typed.
   */
  const unitBlocker = addingUnit
    ? "Add the new unit (or cancel it) before saving the item."
    : !effectiveUnit && !units.loading
      ? "No unit is available to choose - the unit list could not be loaded."
      : "";

  async function submitNewUnit() {
    const name = newUnit.trim();
    if (!name) return;

    // Already on the list (added earlier, or predefined)? Just select it -
    // re-creating it would only be refused as a duplicate and strand the form.
    const existing = unitOptions.find(
      (u) => u.unit_name.toLowerCase() === name.toLowerCase()
    );

    if (existing) {
      setForm((f) => ({ ...f, unit: existing.unit_name }));
      setNewUnit("");
      setAddingUnit(false);
      return;
    }

    const result = await unitMutation.run((api) =>
      api.post("/inventory/units", { unit_name: name })
    );

    if (result.ok) {
      await units.reload();
      setForm((f) => ({ ...f, unit: result.data.unit_name }));
      setNewUnit("");
      setAddingUnit(false);
    }
  }

  async function submit(event) {
    event?.preventDefault();

    // quantity is only settable at creation - after that it moves through
    // /adjust, so that every change has a reason and a ledger row.
    const body = isNew
      ? { ...form, unit: effectiveUnit }
      : {
        item_name: form.item_name,
        unit: effectiveUnit,
        minimum_stock: form.minimum_stock,
        supplier: form.supplier || null,
        status: form.status,
      };

    const result = await run((api) =>
      isNew
        ? api.post("/inventory", body)
        : api.put(`/inventory/${item.item_id}`, body)
    );

    if (result.ok) onSaved();
  }

  return (

    <Modal
      open
      title={isNew ? "Add an item" : `Edit ${item.item_name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>

          <Button
            onClick={submit}
            disabled={busy || Boolean(unitBlocker) || !effectiveUnit}
          >
            {busy ? "Saving..." : "Save item"}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-5">
        <ErrorBanner message={error} />

        {/* Item information */}
        <div className="flex items-start gap-3 rounded-xl border border-(--border) bg-(--surface-muted) p-4">
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border"
            style={{
              backgroundColor: "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
              color: "var(--hotel-primary)",
              borderColor: "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
            }}
          >
            <Package size={18} />
          </div>

          <div>
            <p className="text-sm font-semibold text-(--text-primary)">
              Item details
            </p>
            <p className="mt-1 text-xs leading-5 text-(--text-secondary)">
              {isNew
                ? "Add a new supply to your inventory catalogue."
                : "Update catalogue details without changing the stock ledger."}
            </p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Item name" required>
            <Input
              value={form.item_name}
              onChange={set("item_name")}
              required
              maxLength={100}
              placeholder="e.g. Bath towels"
            />
          </Field>

          <Field
            label="Unit"
            required
            error={!addingUnit && unitBlocker ? unitBlocker : undefined}
            hint={addingUnit ? unitBlocker : undefined}
          >
            <ErrorBanner
              message={units.error}
              onRetry={units.reload}
            />

            {!addingUnit ? (
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="min-w-0 flex-1">
                  <Select
                    value={effectiveUnit}
                    onChange={set("unit")}
                    required
                    className="w-full"
                  >
                    {unitOptions.length === 0 && (
                      <option value="">Loading...</option>
                    )}

                    {unitOptions.map((u) => (
                      <option key={u.unit_id} value={u.unit_name}>
                        {u.unit_name}
                        {u.is_custom ? " (custom)" : ""}
                      </option>
                    ))}
                  </Select>
                </div>

                {canAddUnit && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setAddingUnit(true)}
                  >
                    <span className="flex items-center gap-1.5">
                      <Plus size={14} />
                      New unit
                    </span>
                  </Button>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <ErrorBanner message={unitMutation.error} />

                <div className="flex flex-col gap-2 sm:flex-row">
                  <div className="min-w-0 flex-1">
                    <Input
                      value={newUnit}
                      onChange={(e) => setNewUnit(e.target.value)}
                      placeholder="e.g. cartons"
                      maxLength={20}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          submitNewUnit();
                        }
                      }}
                    />
                  </div>

                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={unitMutation.busy || !newUnit.trim()}
                      onClick={submitNewUnit}
                    >
                      {unitMutation.busy ? "Adding..." : "Add"}
                    </Button>

                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => setAddingUnit(false)}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </Field>

          {isNew && (
            <Field
              label="Opening stock"
              hint="Recorded as the first movement."
            >
              <Input
                type="number"
                min="0"
                step="0.01"
                value={form.quantity}
                onChange={set("quantity")}
              />
            </Field>
          )}

          <Field
            label="Reorder level"
            hint="At or below this, the item is flagged."
          >
            <Input
              type="number"
              min="0"
              step="0.01"
              value={form.minimum_stock}
              onChange={set("minimum_stock")}
            />
          </Field>

          <Field label="Supplier">
            <Input
              value={form.supplier}
              onChange={set("supplier")}
              maxLength={100}
              placeholder="Supplier name"
            />
          </Field>

          {!isNew && (
            <Field
              label="Status"
              hint="Discontinued items stay on file with their history."
            >
              <Select
                value={form.status}
                onChange={set("status")}
                className="w-full"
              >
                <option>Active</option>
                <option>Discontinued</option>
              </Select>
            </Field>
          )}
        </div>

        {/* Stock ledger information */}
        {!isNew && (
          <div className="flex items-start gap-3 rounded-xl border border-(--border) bg-(--surface-muted) p-4">
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border"
              style={{
                backgroundColor: "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
                color: "var(--hotel-primary)",
                borderColor: "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
              }}
            >
              <ShieldCheck size={18} />
            </div>

            <div>
              <p className="text-sm font-semibold text-(--text-primary)">
                Stock quantity is protected
              </p>
              <p className="mt-1 text-xs leading-5 text-(--text-secondary)">
                Quantity is not editable here. Stock moves through Adjust, so
                every change carries a reason and lands in the ledger.
              </p>
            </div>
          </div>
        )}

        <button
          type="submit"
          className="hidden"
          aria-hidden="true"
        />
      </form>
    </Modal>

  );
}

function HistoryPanel({ item, onClose }) {
  const movements = useResource(`/inventory/${item.item_id}/movements`);

  return (
    <Modal
      open
      wide
      title={`${item.item_name} — stock history`}
      onClose={onClose}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="space-y-4">
        <div
          className="rounded-xl border p-4"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--surface-muted)",
          }}
        >
          <p className="text-xs font-medium uppercase tracking-wide text-(--text-secondary)">
            Current stock
          </p>
          <p className="mt-1 text-lg font-semibold text-(--text-primary)">
            {Number(item.quantity)} {item.unit}
          </p>
        </div>

        <ErrorBanner
          message={movements.error}
          onRetry={movements.reload}
        />

        {movements.loading ? (
          <div className="flex min-h-40 items-center justify-center">
            <Spinner label="Loading history..." />
          </div>
        ) : (
          <Table
            columns={[
              {
                key: "created_at",
                header: "When",
                nowrap: true,
                render: (m) => dateTime(m.created_at),
              },
              {
                key: "change",
                header: "Change",
                align: "right",
                render: (m) => (
                  <span
                    className={
                      Number(m.change) > 0
                        ? "font-semibold text-emerald-700"
                        : "font-semibold text-red-700"
                    }
                  >
                    {Number(m.change) > 0 ? "+" : ""}
                    {Number(m.change)}
                  </span>
                ),
              },
              {
                key: "quantity_after",
                header: "Balance",
                align: "right",
                render: (m) => (
                  <span className="whitespace-nowrap text-(--text-primary)">
                    {Number(m.quantity_before)} → {Number(m.quantity_after)}
                  </span>
                ),
              },
              {
                key: "reason",
                header: "Reason",
                render: (m) => (
                  <span className="text-(--text-secondary)">
                    {m.reason || "—"}
                  </span>
                ),
              },
              {
                key: "created_by_name",
                header: "By",
                render: (m) => m.created_by_name || "—",
              },
            ]}
            rows={movements.data ?? []}
            keyOf={(m) => m.movement_id}
            empty="No movements recorded."
          />
        )}
      </div>
    </Modal>
  );
}
