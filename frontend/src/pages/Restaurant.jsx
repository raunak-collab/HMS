/**
 * §26 Restaurant / room service.
 *
 * Orders are created from the menu. The client sends only menu_item_id and
 * quantity; the server owns pricing and totals.
 *
 * Listing:
 * - 30 orders per page
 * - Server-side search and status filters
 * - Debounced search (350ms)
 * - Background prefetch of the next page
 * - Manual Load More
 * - Page cache and stale-request protection
 */
import {
  useMemo,
  useState,
  useEffect,
  useRef,
  useCallback,
} from "react";

import { useResource, useMutation } from "../hooks/useResource.js";
import { useAuth } from "../context/useAuth.js";
import { api } from "../lib/api.js";
import { dateTime, money } from "../lib/format.js";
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
} from "../components/ui.jsx";

import {
  Utensils,
  ClipboardList,
  ConciergeBell,
  ShoppingBasket,
  ReceiptText,
  ChefHat,
  Trash2,
  RefreshCw,
  Plus,
  Clock3,
  CookingPot,
  CheckCircle2,
  X,
  Search,
  ChevronDown,
} from "lucide-react";

const PAGE_SIZE = 30;
const SEARCH_DEBOUNCE_MS = 350;

const NEXT = {
  Pending: ["Preparing", "Cancelled"],
  Preparing: ["Served", "Cancelled"],
  Served: [],
  Cancelled: [],
};

/**
 * Normalizes both the paginated response and the older array response.
 * The new backend response is expected to be:
 * { data: [], meta: { page, limit, total, pages } }
 */
function normalizeOrdersResponse(response, page) {
  if (Array.isArray(response)) {
    return {
      data: response,
      meta: {
        page,
        limit: PAGE_SIZE,
        total: response.length,
        pages: response.length >= PAGE_SIZE ? page + 1 : page,
      },
    };
  }

  const data = Array.isArray(response?.data) ? response.data : [];
  const sourceMeta = response?.meta ?? {};

  return {
    data,
    meta: {
      page: Number(sourceMeta.page) || page,
      limit: Number(sourceMeta.limit) || PAGE_SIZE,
      total: Number(sourceMeta.total) || 0,
      pages: Number(sourceMeta.pages) || 1,
    },
  };
}

/**
 * Dedicated Restaurant listing hook.
 *
 * This intentionally does not change useResource globally. Other modules
 * continue using the existing shared hook without being affected.
 */

/**
 * Dedicated Restaurant listing hook.
 *
 * Production optimizations:
 * - Server-side search and status filters
 * - 350ms debounced search (managed by parent)
 * - Abort obsolete requests
 * - 30-second query cache
 * - Maximum 30 cached pages
 * - Request deduplication
 * - Background prefetch
 * - Stale-response protection
 * - Manual pagination
 */

function useRestaurantOrders({ search, status }) {
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({
    page: 1,
    limit: PAGE_SIZE,
    total: 0,
    pages: 1,
  });

  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const requestIdRef = useRef(0);
  const cacheRef = useRef(new Map());
  const inFlightRef = useRef(new Map());
  const currentPageRef = useRef(1);

  const CACHE_TTL_MS = 40 * 1000;
  const MAX_CACHE_ENTRIES = 30;

  const queryString = useMemo(() => {
    const params = new URLSearchParams();

    params.set("page", "1");
    params.set("limit", String(PAGE_SIZE));

    const cleanSearch = search.trim();

    if (cleanSearch) {
      params.set("search", cleanSearch);
    }

    if (status) {
      params.set("status", status);
    }

    return params.toString();
  }, [search, status]);

  const filterKey = useMemo(
    () => `${search.trim()}|${status}`,
    [search, status]
  );

  /**
   * Fetch one page.
   *
   * Cached responses are reused while valid.
   * Concurrent requests for the same page share one promise.
   */
  const fetchPage = useCallback((page, requestToken) => {
    const cacheKey = `${filterKey}|${page}`;

    // 1. Check cache.
    const cached = cacheRef.current.get(cacheKey);

    if (cached) {
      if (cached.expiresAt > Date.now()) {
        // Refresh insertion order for basic LRU behavior.
        cacheRef.current.delete(cacheKey);
        cacheRef.current.set(cacheKey, cached);

        return Promise.resolve(cached.value);
      }

      cacheRef.current.delete(cacheKey);
    }

    // 2. Reuse an existing request only if it belongs
    // to the currently active request generation.
    const existing = inFlightRef.current.get(cacheKey);

    if (existing) {
      if (existing.requestToken === requestToken) {
        return existing.promise;
      }

      existing.controller.abort();
      inFlightRef.current.delete(cacheKey);
    }

    // 3. Create a cancellable request.
    const controller = new AbortController();

    const params = new URLSearchParams(queryString);
    params.set("page", String(page));

    const request = api
      .get(`/food-orders?${params.toString()}`, {
        signal: controller.signal,
      })
      .then((res) => {
        const normalized = normalizeOrdersResponse(
          res.data,
          page
        );

        // Never cache a response belonging to an old search.
        if (requestIdRef.current === requestToken) {
          cacheRef.current.delete(cacheKey);

          cacheRef.current.set(cacheKey, {
            value: normalized,
            expiresAt: Date.now() + CACHE_TTL_MS,
          });

          // Keep cache size bounded.
          while (
            cacheRef.current.size > MAX_CACHE_ENTRIES
          ) {
            const oldestKey =
              cacheRef.current.keys().next().value;

            cacheRef.current.delete(oldestKey);
          }
        }

        return normalized;
      })
      .finally(() => {
        // Do not accidentally remove a newer request
        // registered under the same cache key.
        const current = inFlightRef.current.get(cacheKey);

        if (current?.promise === request) {
          inFlightRef.current.delete(cacheKey);
        }
      });

    inFlightRef.current.set(cacheKey, {
      promise: request,
      controller,
      requestToken,
    });

    return request;
  }, [filterKey, queryString]);

  /**
   * Abort requests belonging to a particular generation.
   */
  const abortRequests = useCallback((requestToken) => {
    for (const [key, entry] of inFlightRef.current) {
      if (entry.requestToken === requestToken) {
        entry.controller.abort();
        inFlightRef.current.delete(key);
      }
    }
  }, []);

  /**
   * Initial load / filter change.
   */
  useEffect(() => {
    const requestToken = ++requestIdRef.current;

    currentPageRef.current = 1;

    setRows([]);
    setMeta({
      page: 1,
      limit: PAGE_SIZE,
      total: 0,
      pages: 1,
    });

    setLoading(true);
    setLoadingMore(false);
    setError("");

    let active = true;

    async function loadFirstPage() {
      try {
        const result = await fetchPage(1, requestToken);

        if (
          !active ||
          requestIdRef.current !== requestToken
        ) {
          return;
        }

        setRows(result.data);
        setMeta(result.meta);
        currentPageRef.current = 1;

        // Silently prefetch page 2.
        if (result.meta.pages > 1) {
          fetchPage(2, requestToken).catch(() => {
            // Optional background request.
            // Load More can retry.
          });
        }
      } catch (err) {
        if (
          !active ||
          requestIdRef.current !== requestToken ||
          err.code === "ERR_CANCELED"
        ) {
          return;
        }

        setError(
          err.response?.data?.message ||
          err.message ||
          "Unable to load restaurant orders."
        );
      } finally {
        if (
          active &&
          requestIdRef.current === requestToken
        ) {
          setLoading(false);
        }
      }
    }

    loadFirstPage();

    return () => {
      active = false;
      abortRequests(requestToken);
    };
  }, [fetchPage, refreshKey, abortRequests]);

  /**
   * Explicit refresh:
   * - Invalidate all cached pages.
   * - Abort pending requests.
   * - Immediately invalidate the old request generation.
   */
  const reload = useCallback(() => {
    requestIdRef.current += 1;

    for (const entry of inFlightRef.current.values()) {
      entry.controller.abort();
    }

    inFlightRef.current.clear();
    cacheRef.current.clear();

    setRefreshKey((value) => value + 1);
  }, []);

  /**
   * Append the next page.
   */
  const loadMore = useCallback(async () => {
    if (loading || loadingMore) return;

    const nextPage = currentPageRef.current + 1;

    if (nextPage > meta.pages) return;

    const requestToken = requestIdRef.current;

    setLoadingMore(true);
    setError("");

    try {
      const result = await fetchPage(
        nextPage,
        requestToken
      );

      if (requestIdRef.current !== requestToken) {
        return;
      }

      setRows((previous) => {
        const seen = new Set(
          previous.map((order) => order.order_id)
        );

        const additions = result.data.filter(
          (order) => !seen.has(order.order_id)
        );

        return [...previous, ...additions];
      });

      currentPageRef.current = nextPage;
      setMeta(result.meta);

      // Prefetch the following page.
      if (nextPage < result.meta.pages) {
        fetchPage(nextPage + 1, requestToken).catch(() => {
          // Load More can retry.
        });
      }
    } catch (err) {
      if (
        requestIdRef.current === requestToken &&
        err.code !== "ERR_CANCELED"
      ) {
        setError(
          err.response?.data?.message ||
          err.message ||
          "Unable to load more orders."
        );
      }
    } finally {
      if (requestIdRef.current === requestToken) {
        setLoadingMore(false);
      }
    }
  }, [
    fetchPage,
    loading,
    loadingMore,
    meta.pages,
  ]);

  return {
    data: rows,
    meta,
    loading,
    loadingMore,
    error,
    reload,
    loadMore,
    hasMore: currentPageRef.current < meta.pages,
  };
}



export default function Restaurant() {
  const { role } = useAuth();

  const canOrder = [
    "Admin",
    "Manager",
    "Restaurant",
    "Receptionist",
  ].includes(role);

  const canCook = [
    "Admin",
    "Manager",
    "Restaurant",
  ].includes(role);

  const [status, setStatus] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  const [creating, setCreating] = useState(false);
  const [viewing, setViewing] = useState(null);
  const [notice, setNotice] = useState("");

  // Search is debounced to avoid a request for every keystroke.
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, SEARCH_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [searchInput]);

  const orders = useRestaurantOrders({
    search: debouncedSearch,
    status
  });

  const visibleOrders = orders.data;

  // These KPIs describe only the orders currently loaded in the list.
  const orderStats = useMemo(() => ({
    total: visibleOrders.length,
    pending: visibleOrders.filter(
      (order) => order.status === "Pending"
    ).length,
    preparing: visibleOrders.filter(
      (order) => order.status === "Preparing"
    ).length,
    served: visibleOrders.filter(
      (order) => order.status === "Served"
    ).length,
  }), [visibleOrders]);

  const columns = [
    {
      key: "order_id",
      header: "Order",
      nowrap: true,
      render: (order) => (
        <span className="hms-form-brand-soft inline-flex items-center rounded-lg px-2.5 py-1.5 text-xs font-bold tracking-wide">
          ORD-{String(order.display_order_number).padStart(3, "0")}
        </span>
      ),
    },
    {
      key: "room_number",
      header: "Room",
      nowrap: true,
      render: (order) => (
        <div className="min-w-0">
          <p className="font-semibold text-(--text-primary)">
            Room {order.room_number}
          </p>
          <p className="mt-0.5 max-w-44 truncate text-xs text-(--text-secondary)">
            {order.guest_name}
          </p>
        </div>
      ),
    },
    {
      key: "order_time",
      header: "Ordered",
      nowrap: true,
      render: (order) => (
        <span className="whitespace-nowrap text-sm text-(--text-secondary)">
          {dateTime(order.order_time)}
        </span>
      ),
    },
    {
      key: "item_count",
      header: "Items",
      align: "right",
      render: (order) => (
        <span className="inline-flex min-w-8 items-center justify-center rounded-lg bg-(--surface-muted) px-2.5 py-1.5 text-sm font-semibold tabular-nums text-(--text-primary)">
          {order.item_count}
        </span>
      ),
    },
    {
      key: "total_amount",
      header: "Total",
      align: "right",
      render: (order) => (
        <span className="whitespace-nowrap text-sm font-bold tabular-nums text-(--text-primary)">
          {money(order.total_amount)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      nowrap: true,
      render: (order) => <Badge status={order.status} />,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      nowrap: true,
      render: (order) => (
        <div className="flex justify-end gap-1">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setViewing(order)}
          >
            Open
          </Button>

          {canCook && NEXT[order.status]?.length > 0 && (
            <StatusButtons
              order={order}
              onDone={(message) => {
                setNotice(message);
                orders.reload();
              }}
            />
          )}
        </div>
      ),
    },
  ];

  const hasActiveFilters = Boolean(
    searchInput.trim() || status
  );

  return (
    <div className="space-y-6">
      {/* Hero */}
      <section className="hms-premium-surface relative isolate overflow-hidden rounded-2xl p-5 sm:p-7">
        <div
          className="pointer-events-none absolute -right-12 -top-16 h-56 w-56 rounded-full blur-3xl"
          style={{
            background: "var(--hotel-accent)",
            opacity: 0.18,
          }}
        />

        <div
          className="pointer-events-none absolute -bottom-24 right-1/3 h-44 w-44 rounded-full blur-3xl"
          style={{
            background: "var(--hotel-primary)",
            opacity: 0.09,
          }}
        />

        <div className="relative flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div className="flex min-w-0 items-start gap-4">
            <div className="hms-form-brand-icon h-14 w-14 shrink-0 rounded-2xl">
              <Utensils size={25} strokeWidth={1.9} />
            </div>

            <div className="min-w-0">
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-[0.18em] text-(--text-secondary)">
                  Food & beverage
                </span>

                <span className="hms-form-brand-soft inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold">
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ background: "var(--hotel-primary)" }}
                  />
                  Room service
                </span>
              </div>

              <h1 className="text-2xl font-bold tracking-tight text-(--text-primary) sm:text-3xl">
                Restaurant
              </h1>

              <p className="mt-1 max-w-2xl text-sm sm:text-[15px] leading-6 text-(--text-secondary)">
                Manage guest orders, follow kitchen progress and post menu-priced charges to active stays.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              onClick={orders.reload}
              disabled={orders.loading}
            >
              <span className="inline-flex items-center gap-2">
                <RefreshCw
                  size={15}
                  className={orders.loading ? "animate-spin" : ""}
                />
                Refresh
              </span>
            </Button>

            {canOrder && (
              <Button onClick={() => setCreating(true)}>
                <span className="inline-flex text-white items-center gap-2">
                  <Plus size={17} />
                  New order
                </span>
              </Button>
            )}
          </div>
        </div>
      </section>

      {/* KPIs */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {/* Orders loaded */}
        <div className="hms-card hms-interactive rounded-2xl p-4 sm:p-5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-(--text-secondary)">
                Orders loaded
              </p>

              <p className="mt-3 text-[26px] font-bold leading-none tracking-tight tabular-nums text-(--text-primary) sm:text-[30px]">
                {orderStats.total}
              </p>

              <p className="mt-2.5 text-[13px] leading-relaxed text-(--text-muted)">
                Current list and filters
              </p>
            </div>

            <div className="hms-form-brand-icon flex h-11 w-11 shrink-0 items-center justify-center rounded-xl">
              <ClipboardList size={22} strokeWidth={1.9} />
            </div>
          </div>
        </div>

        {/* Pending */}
        <div className="hms-card hms-interactive rounded-2xl p-4 sm:p-5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-(--text-secondary)">
                Pending
              </p>

              <p className="mt-3 text-[26px] font-bold leading-none tracking-tight tabular-nums text-(--text-primary) sm:text-[30px]">
                {orderStats.pending}
              </p>

              <p className="mt-2.5 text-[13px] leading-relaxed text-(--text-muted)">
                Awaiting kitchen action
              </p>
            </div>

            <div className="hms-form-brand-icon flex h-11 w-11 shrink-0 items-center justify-center rounded-xl">
              <Clock3 size={22} strokeWidth={1.9} />
            </div>
          </div>
        </div>

        {/* Preparing */}
        <div className="hms-card hms-interactive rounded-2xl p-4 sm:p-5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-(--text-secondary)">
                Preparing
              </p>

              <p className="mt-3 text-[26px] font-bold leading-none tracking-tight tabular-nums text-(--text-primary) sm:text-[30px]">
                {orderStats.preparing}
              </p>

              <p className="mt-2.5 text-[13px] leading-relaxed text-(--text-muted)">
                Being prepared now
              </p>
            </div>

            <div className="hms-form-brand-icon flex h-11 w-11 shrink-0 items-center justify-center rounded-xl">
              <CookingPot size={22} strokeWidth={1.9} />
            </div>
          </div>
        </div>

        {/* Served */}
        <div className="hms-card hms-interactive rounded-2xl p-4 sm:p-5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-(--text-secondary)">
                Served
              </p>

              <p className="mt-3 text-[26px] font-bold leading-none tracking-tight tabular-nums text-(--text-primary) sm:text-[30px]">
                {orderStats.served}
              </p>

              <p className="mt-2.5 text-[13px] leading-relaxed text-(--text-muted)">
                Completed in this view
              </p>
            </div>

            <div className="hms-form-brand-icon flex h-11 w-11 shrink-0 items-center justify-center rounded-xl">
              <CheckCircle2 size={22} strokeWidth={1.9} />
            </div>
          </div>
        </div>
      </div>

      {notice && (
        <Notice
          message={notice}
          onClear={() => setNotice("")}
        />
      )}

      {/* Orders */}
      <Card
        title={
          <div className="flex items-center gap-3">
            <div className="hms-form-brand-icon grid h-10 w-10 shrink-0 rounded-xl">
              <ClipboardList size={23} />
            </div>

            <div>
              <h2 className="text-base font-semibold text-(--text-primary)">
                Room-service orders
              </h2>
              <p className="mt-0.5 text-[13px] font-normal text-(--text-secondary)">
                Track every order from kitchen queue to guest delivery
              </p>
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          {/* Search and filters */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <Field
                label="Search orders"
                hint="Order number, guest name or room number"
              >
                <div className="relative">
                  <Search
                    size={16}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-(--text-muted)"
                  />

                  <Input
                    type="search"
                    value={searchInput}
                    onChange={(event) => setSearchInput(event.target.value)}
                    placeholder="Search ORD number, guest or room..."
                    className="w-full pl-9"
                  />
                </div>
              </Field>
            </div>

            <div className="lg:col-span-3">
              <Field label="Order status">
                <Select
                  value={status}
                  onChange={(event) => setStatus(event.target.value)}
                  className="w-full"
                >
                  <option value="">Every status</option>
                  <option>Pending</option>
                  <option>Preparing</option>
                  <option>Served</option>
                  <option>Cancelled</option>
                </Select>
              </Field>
            </div>

            <div className="flex items-start pt-7 lg:col-span-1">
              <Button
                block
                variant="secondary"
                disabled={!hasActiveFilters}
                onClick={() => {
                  setSearchInput("");
                  setDebouncedSearch("");
                  setStatus("");
                }}
              >
                Clear
              </Button>
            </div>
          </div>

          <p className="text-xs text-(--text-secondary)">
            Showing today's orders by default. Use search to find previous orders.
          </p>

          <ErrorBanner
            message={orders.error}
            onRetry={orders.reload}
          />

          {orders.loading ? (
            <Spinner label="Loading orders..." />
          ) : (
            <>
              <Table
                columns={columns}
                rows={visibleOrders}
                keyOf={(order) => order.order_id}
                empty={
                  debouncedSearch
                    ? "No matching orders found."
                    : status
                      ? `No ${status} orders.`
                      : "No orders today."
                }
              />

              {!orders.error && orders.hasMore && (
                <div className="flex flex-col items-center gap-2 border-t border-(--border) pt-4">
                  <Button
                    variant="secondary"
                    onClick={orders.loadMore}
                    disabled={orders.loadingMore}
                  >
                    <span className="inline-flex items-center gap-2">
                      {orders.loadingMore ? (
                        <RefreshCw size={15} className="animate-spin" />
                      ) : (
                        <ChevronDown size={16} />
                      )}

                      {orders.loadingMore
                        ? "Loading..."
                        : "Load more orders"}
                    </span>
                  </Button>

                  <p className="text-[13px] text-(--text-muted)">
                    Showing {visibleOrders.length} of {orders.meta.total} orders
                  </p>
                </div>
              )}

              {!orders.error &&
                !orders.hasMore &&
                visibleOrders.length > 0 && (
                  <p className="border-t border-(--border) pt-4 text-center text-xs text-(--text-muted)">
                    All matching orders loaded ({visibleOrders.length}).
                  </p>
                )}
            </>
          )}
        </div>
      </Card>

      {creating && (
        <OrderForm
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            orders.reload();
          }}
        />
      )}

      {viewing && (
        <OrderDetail
          order={viewing}
          onClose={() => setViewing(null)}
        />
      )}
    </div>
  );
}

function StatusButtons({ order, onDone }) {
  const { run, busy } = useMutation();
  const next = NEXT[order.status] ?? [];

  async function move(status) {
    const result = await run((api) =>
      api.patch(`/food-orders/${order.order_id}/status`, { status })
    );

    if (result.ok) {
      const orderNumber = String(
        order.display_order_number
      ).padStart(3, "0");

      onDone(
        `Order ORD-${orderNumber} status updated to ${status}.`
      );
    }
  }

  return next.map((status) => (
    <Button
      key={status}
      size="sm"
      variant={status === "Cancelled" ? "danger" : "secondary"}
      disabled={busy}
      onClick={() => move(status)}
    >
      {status}
    </Button>
  ));
}

function OrderForm({ onClose, onSaved }) {
  const { run, busy, error } = useMutation();

  // Only checked-in bookings can receive room-service charges.
  const bookings = useResource(
    "/bookings?status=CheckedIn&limit=100"
  );

  // Only active and available menu items can be ordered.
  const menu = useResource(
    "/menu/items?active=true&available=true"
  );

  const [bookingId, setBookingId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [pick, setPick] = useState("");
  const [qty, setQty] = useState(1);
  const [cart, setCart] = useState([]);

  const menuItems = useMemo(
    () => menu.data ?? [],
    [menu.data]
  );

  const categories = useMemo(() => {
    const seen = new Map();

    for (const item of menuItems) {
      if (!seen.has(item.category_id)) {
        seen.set(item.category_id, item.category_name);
      }
    }

    return [...seen.entries()].map(([id, name]) => ({
      id,
      name,
    }));
  }, [menuItems]);

  const visibleItems = categoryId
    ? menuItems.filter(
      (item) => String(item.category_id) === String(categoryId)
    )
    : menuItems;

  const selected = menuItems.find(
    (item) => String(item.menu_item_id) === String(pick)
  );

  function addToCart() {
    if (!selected) return;

    const quantity = Number(qty);

    if (
      !Number.isInteger(quantity) ||
      quantity <= 0 ||
      quantity > 99
    ) {
      return;
    }

    setCart((list) => {
      const at = list.findIndex(
        (line) => line.menu_item_id === selected.menu_item_id
      );

      if (at >= 0) {
        const next = [...list];

        next[at] = {
          ...next[at],
          quantity: next[at].quantity + quantity,
        };

        return next;
      }

      return [
        ...list,
        {
          menu_item_id: selected.menu_item_id,
          name: selected.name,
          price: selected.price,
          category_name: selected.category_name,
          quantity,
        },
      ];
    });

    setPick("");
    setQty(1);
  }

  const removeLine = (id) => {
    setCart((list) =>
      list.filter((line) => line.menu_item_id !== id)
    );
  };

  const estimate = cart.reduce(
    (sum, line) =>
      sum + Number(line.price) * line.quantity,
    0
  );

  const valid = bookingId && cart.length > 0;
  const noMenu = !menu.loading && menuItems.length === 0;

  async function submit(event) {
    event?.preventDefault();

    const result = await run((api) =>
      api.post("/food-orders", {
        booking_id: Number(bookingId),
        items: cart.map((line) => ({
          menu_item_id: line.menu_item_id,
          quantity: line.quantity,
        })),
      })
    );

    if (result.ok) {
      onSaved();
    }
  }

  return (
    <Modal
      open
      wide
      title="New room-service order"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>

          <Button
            onClick={submit}
            disabled={busy || !valid}
          >
            {busy ? "Sending..." : "Send to kitchen"}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-5">
        <ErrorBanner message={error} />

        {/* Guest and room selection */}
        <section className="hms-form-section hms-form-soft">
          <div className="mb-4 flex items-start gap-3">
            <div className="hms-form-brand-icon grid h-10 w-10 shrink-0 rounded-xl">
              <ConciergeBell size={20} />
            </div>

            <div>
              <h3 className="text-sm font-semibold text-(--text-primary)">
                Guest & room
              </h3>

              <p className="mt-1 text-xs leading-5 text-(--text-secondary)">
                Select a checked-in guest to charge this order to their stay.
              </p>
            </div>
          </div>

          <Field
            label="Charge to"
            required
            hint="Only guests who are currently checked in can be charged."
          >
            <Select
              value={bookingId}
              onChange={(event) => setBookingId(event.target.value)}
              required
            >
              <option value="">Choose a room...</option>

              {(bookings.data?.data ?? []).map((booking) => (
                <option
                  key={booking.booking_id}
                  value={booking.booking_id}
                >
                  Room {booking.room_number} — {booking.guest_name}
                </option>
              ))}
            </Select>
          </Field>

          <ErrorBanner
            message={bookings.error}
            onRetry={bookings.reload}
          />

          {bookings.loading && (
            <div className="mt-3">
              <Spinner label="Loading checked-in guests..." />
            </div>
          )}

          {bookings.data?.data?.length === 0 && (
            <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-xs leading-5 text-amber-800">
              Nobody is checked in, so there is no stay to charge.
            </p>
          )}
        </section>

        {/* Menu selection */}
        <section className="hms-form-section">
          <div className="mb-4 flex items-start gap-3">
            <div className="hms-form-brand-icon grid h-10 w-10 shrink-0 rounded-xl">
              <ChefHat size={20} />
            </div>

            <div>
              <h3 className="text-sm font-semibold text-(--text-primary)">
                Add dishes
              </h3>

              <p className="mt-1 text-xs leading-5 text-(--text-secondary)">
                Choose from active and available menu items. Prices are read-only.
              </p>
            </div>
          </div>

          <ErrorBanner
            message={menu.error}
            onRetry={menu.reload}
          />

          {menu.loading ? (
            <Spinner label="Loading the menu..." />
          ) : noMenu ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-800">
              Nothing on the menu is available to order right now.
            </p>
          ) : (
            <div className="grid grid-cols-1 items-end gap-3 md:grid-cols-12">
              <div className="md:col-span-4">
                <Field label="Category">
                  <Select
                    value={categoryId}
                    onChange={(event) => {
                      setCategoryId(event.target.value);
                      setPick("");
                    }}
                  >
                    <option value="">All categories</option>

                    {categories.map((category) => (
                      <option
                        key={category.id}
                        value={category.id}
                      >
                        {category.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>

              <div className="md:col-span-5">
                <Field label="Dish">
                  <Select
                    value={pick}
                    onChange={(event) => setPick(event.target.value)}
                  >
                    <option value="">Choose a dish...</option>

                    {visibleItems.map((item) => (
                      <option
                        key={item.menu_item_id}
                        value={item.menu_item_id}
                      >
                        {item.name} — {money(item.price)}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>

              <div className="md:col-span-2">
                <Field label="Quantity">
                  <Input
                    type="number"
                    min="1"
                    max="99"
                    value={qty}
                    onChange={(event) => setQty(event.target.value)}
                  />
                </Field>
              </div>

              <div className="md:col-span-1">
                <Button
                  size="sm"
                  variant="secondary"
                  block
                  onClick={addToCart}
                  disabled={
                    !selected ||
                    Number(qty) <= 0 ||
                    Number(qty) > 99
                  }
                >
                  Add
                </Button>
              </div>
            </div>
          )}

          {selected && (
            <div
              className="hms-form-brand-soft mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3"
              style={{
                borderColor:
                  "color-mix(in srgb, var(--hotel-accent) 30%, var(--border))",
                backgroundColor:
                  "color-mix(in srgb, var(--hotel-accent) 9%, var(--surface))",
              }}
            >
              <div>
                <p
                  className="text-xs font-semibold"
                  style={{ color: "var(--hotel-primary)" }}
                >
                  Selected dish
                </p>

                <p className="mt-1 text-sm font-semibold text-(--text-primary)">
                  {selected.name}
                </p>
              </div>

              <p className="text-sm font-bold tabular-nums text-brand-700">
                {money(selected.price)} each
              </p>
            </div>
          )}
        </section>

        {/* Cart */}
        <section className="hms-form-section">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="hms-form-brand-icon grid h-10 w-10 shrink-0 rounded-xl">
                <ShoppingBasket size={20} />
              </div>

              <div>
                <h3 className="text-sm font-semibold text-(--text-primary)">
                  Order items
                </h3>

                <p className="mt-1 text-xs leading-5 text-(--text-secondary)">
                  Review the selected dishes before sending to the kitchen.
                </p>
              </div>
            </div>

            <span className="shrink-0 rounded-full border border-(--border) bg-(--surface-muted) px-3 py-1.5 text-xs font-semibold tabular-nums text-(--text-secondary)">
              {cart.length} {cart.length === 1 ? "item" : "items"}
            </span>
          </div>

          {cart.length > 0 ? (
            <Table
              columns={[
                {
                  key: "name",
                  header: "Dish",
                  render: (line) => (
                    <span>
                      <span className="font-medium text-(--text-primary)">
                        {line.name}
                      </span>

                      {line.category_name && (
                        <span className="block text-xs text-(--text-secondary)">
                          {line.category_name}
                        </span>
                      )}
                    </span>
                  ),
                },
                {
                  key: "price",
                  header: "Price",
                  align: "right",
                  render: (line) => money(line.price),
                },
                {
                  key: "quantity",
                  header: "Qty",
                  align: "right",
                },
                {
                  key: "line",
                  header: "Line total",
                  align: "right",
                  render: (line) =>
                    money(Number(line.price) * line.quantity),
                },
                {
                  key: "x",
                  header: "",
                  align: "right",
                  nowrap: true,
                  render: (line) => (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => removeLine(line.menu_item_id)}
                      aria-label="Remove line"
                    >
                      <Trash2 size={16} />
                    </Button>
                  ),
                },
              ]}
              rows={cart}
              keyOf={(line) => line.menu_item_id}
              empty="Nothing added yet."
            />
          ) : (
            <div className="hms-form-soft rounded-xl border-dashed px-4 py-10 text-center">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-(--surface) text-2xl shadow-sm">
                🛒
              </div>

              <p className="text-sm font-semibold text-(--text-primary)">
                Your order is empty
              </p>

              <p className="mt-1 text-xs text-(--text-secondary)">
                Select a dish from the menu above to get started.
              </p>
            </div>
          )}
        </section>

        {/* Estimated total */}
        <section
          className="hms-form-summary relative overflow-hidden p-4 sm:p-5"
          style={{
            borderColor:
              "color-mix(in srgb, var(--hotel-accent) 32%, var(--border))",
            backgroundColor:
              "color-mix(in srgb, var(--hotel-accent) 9%, var(--surface))",
          }}
        >
          <div
            className="pointer-events-none absolute -right-10 -top-12 h-36 w-36 rounded-full blur-3xl"
            style={{
              background: "var(--hotel-accent)",
              opacity: 0.18,
            }}
          />

          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <div>
              <p
                className="text-xs font-bold uppercase tracking-[0.14em]"
                style={{ color: "var(--hotel-primary)" }}
              >
                Estimated total
              </p>

              <p className="mt-1.5 text-xs leading-5 text-(--text-secondary)">
                Final amount is calculated by the server using menu prices.
              </p>
            </div>

            <p className="text-2xl font-bold tabular-nums tracking-tight text-brand-700 sm:text-3xl">
              {money(estimate)}
            </p>
          </div>

          <div
            className="hms-form-summary-footer relative mt-4 border-t px-0 pt-3"
            style={{
              borderColor:
                "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
            }}
          >
            <p className="text-xs leading-5 text-(--text-secondary)">
              The server recalculates this from the menu's prices - that figure is the one that reaches the bill.
            </p>
          </div>
        </section>

        <button
          type="submit"
          className="hidden"
          aria-hidden
        />
      </form>
    </Modal>
  );
}

function OrderDetail({ order, onClose }) {
  const detail = useResource(
    `/food-orders/${order.order_id}`
  );

  const d = detail.data;

  return (
    <Modal
      open
      title={`Order ORD-${String(order.display_order_number).padStart(3, "0")}`}
      onClose={onClose}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      {detail.loading ? (
        <Spinner label="Loading order..." />
      ) : !d ? (
        <ErrorBanner
          message={detail.error}
          onRetry={detail.reload}
        />
      ) : (
        <div className="space-y-4">
          {/* Order information */}
          <Card
            title={
              <div className="flex items-center gap-3">
                <div
                  className="grid h-9 w-9 place-items-center rounded-xl ring-1"
                  style={{
                    backgroundColor:
                      "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
                    color: "var(--hotel-primary)",
                    borderColor:
                      "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
                  }}
                >
                  <ReceiptText size={18} />
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-(--text-primary)">
                    Order information
                  </h3>

                  <p className="mt-0.5 text-xs font-normal text-(--text-secondary)">
                    Guest and order details
                  </p>
                </div>
              </div>
            }
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="hms-detail-soft p-3">
                <Detail label="Room">
                  {d.room_number}
                </Detail>
              </div>

              <div className="hms-detail-soft p-3">
                <Detail label="Guest">
                  {d.guest_name}
                </Detail>
              </div>

              <div className="hms-detail-soft p-3">
                <Detail label="Placed">
                  {dateTime(d.order_time)}
                </Detail>
              </div>

              <div className="hms-detail-soft p-3">
                <Detail label="Status">
                  <Badge status={d.status} />
                </Detail>
              </div>
            </div>
          </Card>

          {/* Order items */}
          <Card
            title={
              <div className="flex items-center gap-3">
                <div
                  className="grid h-9 w-9 place-items-center rounded-xl ring-1"
                  style={{
                    backgroundColor:
                      "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
                    color: "var(--hotel-primary)",
                    borderColor:
                      "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
                  }}
                >
                  <Utensils size={18} />
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-(--text-primary)">
                    Order items
                  </h3>

                  <p className="mt-0.5 text-xs font-normal text-(--text-secondary)">
                    Items and prices recorded when ordered
                  </p>
                </div>
              </div>
            }
          >
            <Table
              columns={[
                {
                  key: "food_name",
                  header: "Dish",
                  render: (item) => (
                    <span>
                      <span className="font-medium text-(--text-primary)">
                        {item.food_name}
                      </span>

                      {item.category_name && (
                        <span className="block text-xs text-(--text-secondary)">
                          {item.category_name}
                        </span>
                      )}
                    </span>
                  ),
                },
                {
                  key: "quantity",
                  header: "Qty",
                  align: "right",
                },
                {
                  key: "unit_price",
                  header: "Unit price",
                  align: "right",
                  render: (item) => money(item.unit_price),
                },
                {
                  key: "line_total",
                  header: "Line",
                  align: "right",
                  render: (item) => money(item.line_total),
                },
              ]}
              rows={d.items ?? []}
              keyOf={(item) => item.item_id}
              empty="No items."
            />

            <div className="hms-detail-brand mt-5 p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p
                    className="text-xs font-semibold uppercase tracking-wide"
                    style={{ color: "var(--hotel-primary)" }}
                  >
                    Order total
                  </p>

                  <p className="mt-1 text-xs text-(--text-secondary)">
                    Final amount recorded for this order
                  </p>
                </div>

                <p className="text-xl font-bold tabular-nums text-brand-700 sm:text-2xl">
                  {money(d.total_amount)}
                </p>
              </div>
            </div>
          </Card>
        </div>
      )}
    </Modal>
  );
}

function Notice({ message, onClear }) {
  const ref = useRef(null);

  useEffect(() => {
    ref.current?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });

    const timer = setTimeout(onClear, 4000);

    return () => clearTimeout(timer);
  }, [message, onClear]);

  return (
    <div
      ref={ref}
      role="status"
      className="hms-form-success scroll-mt-24 flex items-start justify-between gap-3 rounded-xl px-4 py-3 text-sm shadow-sm"
    >
      <div className="flex items-start gap-2">
        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-(--surface-raised) text-xs font-bold">
          ✓
        </span>

        <span className="leading-5">
          {message}
        </span>
      </div>

      <button
        type="button"
        onClick={onClear}
        className="hms-interactive shrink-0 rounded-md p-1 text-current opacity-70 transition hover:bg-(--surface-raised) hover:opacity-100"
        aria-label="Dismiss"
      >
        <X size={15} />
      </button>
    </div>
  );
}