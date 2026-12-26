
/**
 * §34 Maintenance.
 *
 * ANY member of staff can report a fault, but only maintenance and
 * management close one. Closing a ticket sends the room for cleaning.
 *
 * Listing performance:
 * - Server-side pagination (30/page)
 * - Server-side search: room number, problem, remarks
 * - Status and optional room_id filters
 * - 350ms debounced search
 * - 40-second LRU cache (maximum 30 pages)
 * - AbortController cancellation and in-flight deduplication
 * - Stale-response protection
 * - Next-page background prefetch only
 *
 * Ticket lifecycle and room-status rules remain server-owned.
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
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
  Field,
  Input,
  Modal,
  Select,
  Table,
  Textarea,
} from "../components/ui.jsx";

import {
  Wrench,
  ClipboardList,
  Plus,
  Check,
  Search,
  X,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from "lucide-react";

const MAINTENANCE_PAGE_SIZE = 30;
const MAINTENANCE_DEBOUNCE_MS = 350;
const MAINTENANCE_CACHE_TTL = 40 * 1000;
const MAINTENANCE_MAX_CACHE = 30;

const NEXT = {
  Open: ["InProgress", "Resolved"],
  InProgress: ["Resolved"],
  Resolved: [],
};

/**
 * Supports both the new paginated API response and the legacy array response.
 */
function normalizeMaintenanceResponse(response, requestedPage) {
  const payload = response?.data ?? response;

  if (Array.isArray(payload)) {
    return {
      data: payload,
      meta: {
        page: requestedPage,
        limit: MAINTENANCE_PAGE_SIZE,
        total: payload.length,
        pages: payload.length > 0 ? 1 : 0,
      },
    };
  }

  const rows = Array.isArray(payload?.data)
    ? payload.data
    : [];

  const sourceMeta = payload?.meta ?? {};

  const page = Number(sourceMeta.page ?? requestedPage);
  const limit = Number(
    sourceMeta.limit ?? MAINTENANCE_PAGE_SIZE,
  );
  const total = Number(
    sourceMeta.total ?? rows.length,
  );

  const pages = Number.isFinite(Number(sourceMeta.pages))
    ? Number(sourceMeta.pages)
    : Math.ceil(total / Math.max(1, limit));

  return {
    data: rows,
    meta: {
      page,
      limit,
      total,
      pages,
    },
  };
}

/**
 * Maintenance listing hook.
 *
 * Every page is replaced, never appended.
 * Only the immediately following page is prefetched.
 */
function useMaintenanceTickets({ status = "", roomId = "" } = {}) {
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);

  const [data, setData] = useState([]);
  const [meta, setMeta] = useState({
    page: 1,
    limit: MAINTENANCE_PAGE_SIZE,
    total: 0,
    pages: 0,
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const cacheRef = useRef(new Map());
  const inFlightRef = useRef(new Map());
  const controllersRef = useRef(new Map());
  const requestIdRef = useRef(0);

  const normalizedSearch = debouncedSearch.trim();
  const normalizedRoomId = roomId ? String(roomId) : "";


  /**
   * Abort all currently running list requests.
   */
  const abortRequests = useCallback(() => {
    controllersRef.current.forEach((controller) => {
      controller.abort();
    });

    controllersRef.current.clear();
    inFlightRef.current.clear();
  }, []);

  /**
   * LRU cache lookup.
   * Expired entries are removed and accessed entries become most recent.
   */
  const getCachedPage = useCallback((cacheKey) => {
    const cached = cacheRef.current.get(cacheKey);

    if (!cached) return null;

    if (Date.now() - cached.timestamp > MAINTENANCE_CACHE_TTL) {
      cacheRef.current.delete(cacheKey);
      return null;
    }

    cacheRef.current.delete(cacheKey);
    cacheRef.current.set(cacheKey, cached);

    return cached.value;
  }, []);

  /**
   * Insert/update cache and enforce its maximum size.
   */
  const setCachedPage = useCallback((cacheKey, value) => {
    const cache = cacheRef.current;

    cache.delete(cacheKey);
    cache.set(cacheKey, {
      value,
      timestamp: Date.now(),
    });

    while (cache.size > MAINTENANCE_MAX_CACHE) {
      const oldestKey = cache.keys().next().value;
      cache.delete(oldestKey);
    }
  }, []);

  /**
   * Fetch one page.
   *
   * Requests for the same page/filter combination share one promise.
   * Prefetch requests use the same cache and deduplication layer.
   */
  const requestPage = useCallback(
    (targetPage, targetStatus, targetRoomId, targetSearch) => {
      const cacheKey = JSON.stringify({
        page: targetPage,
        status: targetStatus,
        roomId: targetRoomId,
        search: targetSearch,
      });

      const cached = getCachedPage(cacheKey);

      if (cached) {
        return Promise.resolve(cached);
      }

      const existingRequest = inFlightRef.current.get(cacheKey);

      if (existingRequest) {
        return existingRequest;
      }

      const controller = new AbortController();

      const params = {
        page: targetPage,
        limit: MAINTENANCE_PAGE_SIZE,
      };

      if (targetStatus) {
        params.status = targetStatus;
      }

      if (targetRoomId) {
        params.room_id = targetRoomId;
      }

      if (targetSearch) {
        params.search = targetSearch;
      }

      const request = api
        .get("/maintenance", {
          params,
          signal: controller.signal,
        })
        .then((response) => {
          const result = normalizeMaintenanceResponse(
            response,
            targetPage,
          );

          setCachedPage(cacheKey, result);

          return result;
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

      controllersRef.current.set(cacheKey, controller);
      inFlightRef.current.set(cacheKey, request);

      return request;
    },
    [getCachedPage, setCachedPage],
  );

  /**
   * Debounce the search input.
   */
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, MAINTENANCE_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [searchInput]);

  /**
   * Load the selected page and prefetch only page + 1.
   */
  useEffect(() => {
    let active = true;

    const requestId = ++requestIdRef.current;

    setLoading(true);
    setError("");

    requestPage(
      page,
      status,
      normalizedRoomId,
      normalizedSearch,
    )
      .then((result) => {
        if (!active || requestIdRef.current !== requestId) {
          return;
        }

        // If the total page count changed, move to the last valid page.
        if (result.meta.pages > 0 && page > result.meta.pages) {
          setPage(result.meta.pages);
          return;
        }

        if (result.meta.pages === 0 && page !== 1) {
          setPage(1);
          return;
        }

        setData(result.data);
        setMeta(result.meta);
        setLoading(false);

        // Background prefetch: next page only.
        if (page < result.meta.pages) {
          requestPage(
            page + 1,
            status,
            normalizedRoomId,
            normalizedSearch,
          ).catch(() => {
            // Prefetch errors must not replace the visible page's state.
          });
        }
      })
      .catch((requestError) => {
        if (
          !active ||
          requestIdRef.current !== requestId ||
          requestError?.code === "ERR_CANCELED" ||
          requestError?.name === "CanceledError" ||
          requestError?.name === "AbortError"
        ) {
          return;
        }

        setError(
          requestError?.response?.data?.message ||
          requestError?.message ||
          "Could not load maintenance tickets.",
        );

        setLoading(false);
      });

    return () => {
      active = false;

      if (requestIdRef.current === requestId) {
        requestIdRef.current += 1;
      }

      // Cancel old page/filter requests, including an old prefetch.
      abortRequests();
    };
  }, [
    page,
    status,
    normalizedRoomId,
    normalizedSearch,
    refreshKey,
    requestPage,
    abortRequests,
  ]);

  /**
   * Force a fresh request after a create/update action.
   */
  const reload = useCallback(() => {
    abortRequests();
    cacheRef.current.clear();
    setError("");
    setRefreshKey((value) => value + 1);
  }, [abortRequests]);

  /**
   * Clear search and return to the first page.
   */
  const clearFilters = useCallback(() => {
    setSearchInput("");
    setDebouncedSearch("");
    setPage(1);
  }, []);

  return {
    data,
    meta,
    loading,
    error,
    searchInput,
    setSearchInput,
    page,
    setPage,
    reload,
    clearFilters,
  };
}

export default function Maintenance() {
  const { role } = useAuth();


  const canClose = [
    "Admin",
    "Manager",
    "Housekeeping",
  ].includes(role);

  const [status, setStatus] = useState("");
  const tickets = useMaintenanceTickets({ status });

  const [reporting, setReporting] = useState(false);
  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState("");

  const [selectedIds, setSelectedIds] = useState([]);

  const {
    run: runBulk,
    busy: bulkBusy,
    error: bulkError,
  } = useMutation();

  // Clear selection whenever the visible page or filters change.
  useEffect(() => {
    setSelectedIds([]);
  }, [
    status,
    tickets.page,
    tickets.searchInput,
  ]);

  // Only unresolved tickets can be selected.
  const selectableTickets = canClose
    ? tickets.data.filter((ticket) => ticket.status !== "Resolved")
    : [];

  const selectableIds = selectableTickets.map(
    (ticket) => Number(ticket.maintenance_id)
  );

  const allPageSelected =
    selectableIds.length > 0 &&
    selectableIds.every((id) => selectedIds.includes(id));

  function toggleTicketSelection(id) {
    const numericId = Number(id);

    setSelectedIds((current) =>
      current.includes(numericId)
        ? current.filter((item) => item !== numericId)
        : [...current, numericId]
    );
  }

  function toggleSelectAll() {
    setSelectedIds((current) => {
      if (allPageSelected) return [];

      return [...selectableIds];
    });
  }

  async function handleBulkUpdate(targetStatus) {
    if (selectedIds.length === 0 || bulkBusy) return;

    if (targetStatus === "Resolved") {
      const confirmed = window.confirm(
        `Are you sure you want to resolve ${selectedIds.length} selected maintenance ticket(s)? This may send affected rooms for cleaning after their final open ticket is resolved.`
      );

      if (!confirmed) return;
    }

    const result = await runBulk((api) =>
      api.post("/maintenance/bulk-update", {
        maintenance_ids: selectedIds,
        status: targetStatus,
      })
    );

    if (!result.ok) return;

    const summary = {
      updated: Number(result.data?.summary?.updated ?? 0),
      failed: Number(
        result.data?.summary?.failed ?? selectedIds.length
      ),
    };

    setSelectedIds([]);

    setNotice(
      `${summary.updated} ticket(s) updated successfully. ${summary.failed
      } failed.${summary.failed > 0
        ? " Check the ticket statuses and try again if needed."
        : ""
      }`
    );

    tickets.reload();
  }

  const hasFilters = Boolean(
    status || tickets.searchInput.trim(),
  );

  const columns = [
    ...(canClose
      ? [
        {
          key: "selection",
          header: "Select",
          nowrap: true,
          render: (t) => {
            const id = Number(t.maintenance_id);
            const selectable = t.status !== "Resolved";

            return (
              <input
                type="checkbox"
                checked={selectedIds.includes(id)}
                disabled={!selectable || bulkBusy}
                onChange={() => toggleTicketSelection(id)}
                aria-label={`Select maintenance ticket for room ${t.room_number}`}
                className="h-4 w-4 cursor-pointer rounded border-(--border) accent-(--hotel-primary) disabled:cursor-not-allowed disabled:opacity-40"
              />
            );
          },
        },
      ]
      : []),

    {
      key: "room_number",
      header: "Room",
      nowrap: true,
      render: (t) => (
        <span className="font-semibold text-(--text-primary)">
          {t.room_number}
        </span>
      ),
    },
    {
      key: "problem",
      header: "Problem",
      render: (t) => (
        <span className="font-medium text-(--text-primary)">
          {t.problem}
        </span>
      ),
    },
    {
      key: "status",
      header: "Ticket",
      nowrap: true,
      render: (t) => <Badge status={t.status} />,
    },
    {
      key: "room_status",
      header: "Room now",
      nowrap: true,
      render: (t) => <Badge status={t.room_status} />,
    },
    {
      key: "reported_date",
      header: "Reported",
      nowrap: true,
      render: (t) => (
        <span className="text-sm text-(--text-secondary)">
          {dateTime(t.reported_date)}
        </span>
      ),
    },
    {
      key: "resolved_date",
      header: "Resolved",
      nowrap: true,
      render: (t) => (
        <span className="text-sm text-(--text-secondary)">
          {dateTime(t.resolved_date)}
        </span>
      ),
    },
    {
      key: "remarks",
      header: "Notes",
      render: (t) => (
        <span className="text-sm text-(--text-secondary)">
          {t.remarks || "—"}
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      nowrap: true,
      render: (t) =>
        canClose && NEXT[t.status]?.length > 0 ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setEditing(t)}
          >
            Update
          </Button>
        ) : null,
    },
  ];

  const total = tickets.meta.total ?? 0;
  const totalPages = tickets.meta.pages ?? 0;

  const showingFrom =
    tickets.data.length > 0
      ? (tickets.page - 1) * MAINTENANCE_PAGE_SIZE + 1
      : 0;

  const showingTo =
    showingFrom + tickets.data.length - 1;

  function clearAllFilters() {
    setStatus("");
    tickets.clearFilters();
  }

  return (
    <div className="space-y-6">
      {/* Page header */}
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
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
              style={{
                backgroundColor:
                  "color-mix(in srgb, var(--hotel-accent) 14%, var(--surface))",
                color: "var(--hotel-primary)",
                borderColor:
                  "color-mix(in srgb, var(--hotel-accent) 28%, var(--border))",
              }}
            >
              <Wrench size={19} />
            </div>

            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-(--hotel-primary)">
                Property Operations
              </p>

              <h1 className="mt-1 text-2xl font-bold tracking-tight text-(--text-primary) sm:text-3xl">
                Maintenance
              </h1>

              <p className="mt-1 max-w-xl text-sm sm:text-[15px] leading-6 text-(--text-secondary)">
                Report faults, track repairs and monitor their impact on room availability.
              </p>
            </div>
          </div>

          <Button
            onClick={() => setReporting(true)}
            className="w-full sm:w-auto"
          >
            <span className="flex items-center text-white justify-center gap-2">
              <Plus size={16} />
              Report a fault
            </span>
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            label: "Total tickets",
            value: total,
            note: "Matching current filters",
            icon: <ClipboardList size={22} strokeWidth={1.9} />,
          },
          {
            label: "Open on this page",
            value: tickets.data.filter((ticket) => ticket.status === "Open").length,
            note: "Awaiting attention",
            icon: <Wrench size={22} strokeWidth={1.9} />,
          },
          {
            label: "In progress",
            value: tickets.data.filter((ticket) => ticket.status === "InProgress").length,
            note: "Repairs underway",
            icon: <RefreshCw size={22} strokeWidth={1.9} />,
          },
          {
            label: "Resolved on this page",
            value: tickets.data.filter((ticket) => ticket.status === "Resolved").length,
            note: "Completed tickets",
            icon: <Check size={22} strokeWidth={1.9} />,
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

      {/* Success notice */}
      {notice && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 shadow-sm"
        >
          <Check size={18} strokeWidth={2.5} />

          <span className="min-w-0 flex-1">{notice}</span>

          <button
            type="button"
            onClick={() => setNotice("")}
            className="rounded-md p-1 text-emerald-700 transition hover:bg-emerald-100"
            aria-label="Dismiss notification"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Maintenance tickets */}
      <Card
        title="Tickets"
        actions={
          <div className="w-full sm:w-44">
            <Select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                tickets.setPage(1);
              }}
              className="w-full"
              aria-label="Filter tickets by status"
            >
              <option value="">Every status</option>
              <option>Open</option>
              <option>InProgress</option>
              <option>Resolved</option>
            </Select>
          </div>
        }
      >
        <div className="space-y-4">
          {/* Search and controls */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <Search
                size={17}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-(--text-muted)"
              />

              <Input
                value={tickets.searchInput}
                onChange={(e) => tickets.setSearchInput(e.target.value)}
                placeholder="Search room, problem or remarks..."
                aria-label="Search maintenance tickets"
                className="w-full pl-10 pr-10"
              />

              {tickets.searchInput && (
                <button
                  type="button"
                  onClick={() => tickets.setSearchInput("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-(--text-muted) transition hover:bg-(--surface-muted)"
                  aria-label="Clear search"
                >
                  <X size={15} />
                </button>
              )}
            </div>

            <Button
              variant="secondary"
              onClick={tickets.reload}
              disabled={tickets.loading}
              className="shrink-0"
            >
              <span className="flex items-center justify-center gap-2">
                <RefreshCw
                  size={15}
                  className={tickets.loading ? "animate-spin" : ""}
                />
                Refresh
              </span>
            </Button>

            {hasFilters && (
              <Button
                variant="ghost"
                onClick={clearAllFilters}
                className="shrink-0"
              >
                <span className="flex items-center justify-center gap-2">
                  <X size={15} />
                  Clear filters
                </span>
              </Button>
            )}
          </div>

          {/* Result count */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-(--text-secondary)">
              {status
                ? `${status} tickets`
                : "All reported maintenance issues"}
              {tickets.searchInput.trim()
                ? " matching your search"
                : ""}
            </p>

            <p className="text-xs font-medium tabular-nums text-(--text-muted)">
              {tickets.loading
                ? "Updating results..."
                : total === 0
                  ? "0 results"
                  : `Showing ${showingFrom}–${showingTo} of ${total}`}
            </p>
          </div>

          <ErrorBanner
            message={tickets.error}
            onRetry={tickets.reload}
          />

          {tickets.loading ? (
            <Spinner label="Loading maintenance tickets..." />
          ) : (
            <>
              {/* Current-page selection and bulk actions */}
              {canClose && (
                <div className="space-y-3">
                  {/* Select all */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-(--border) bg-(--surface-muted) px-3 py-3 sm:px-4">
                    <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-(--text-primary)">
                      <input
                        type="checkbox"
                        checked={allPageSelected}
                        disabled={selectableIds.length === 0 || bulkBusy}
                        onChange={toggleSelectAll}
                        className="h-4 w-4 rounded border-(--border) accent-(--hotel-primary) disabled:cursor-not-allowed disabled:opacity-40"
                      />

                      Select all on this page
                    </label>

                    <span className="text-xs font-semibold tabular-nums text-(--text-secondary)">
                      {selectedIds.length} selected
                    </span>
                  </div>

                  {/* Bulk actions */}
                  {selectedIds.length > 0 && (
                    <div className="flex flex-col gap-3 rounded-xl border border-(--border-accent) bg-(--surface) p-3 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-4">
                      <div>
                        <p className="text-sm font-semibold text-(--text-primary)">
                          {selectedIds.length} ticket(s) selected
                        </p>

                        <p className="mt-0.5 text-xs text-(--text-secondary)">
                          Actions apply only to selected tickets on this page.
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={bulkBusy}
                          onClick={() => handleBulkUpdate("InProgress")}
                        >
                          {bulkBusy ? "Updating..." : "Mark In Progress"}
                        </Button>

                        <Button
                          size="sm"
                          disabled={bulkBusy}
                          onClick={() => handleBulkUpdate("Resolved")}
                        >
                          {bulkBusy ? (
                            "Updating..."
                          ) : (
                            <span className="flex items-center gap-1.5">
                              <Check size={15} />
                              Resolve Selected
                            </span>
                          )}
                        </Button>

                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={bulkBusy}
                          onClick={() => setSelectedIds([])}
                        >
                          Clear
                        </Button>
                      </div>
                    </div>
                  )}

                  <ErrorBanner message={bulkError} />
                </div>
              )}

              <Table
                columns={columns}
                rows={tickets.data}
                keyOf={(t) => t.maintenance_id}
                empty={
                  tickets.searchInput.trim()
                    ? "No maintenance tickets match your search."
                    : status
                      ? `No ${status} tickets found.`
                      : "No maintenance issues have been reported."
                }
              />


              {/* Page-wise navigation */}
              <div className="flex flex-col gap-3 border-t border-(--border) pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-(--text-secondary)">
                  Page{" "}
                  <span className="font-semibold text-(--text-primary)">
                    {totalPages === 0 ? 0 : tickets.page}
                  </span>
                  {" "}of{" "}
                  <span className="font-semibold text-(--text-primary)">
                    {totalPages}
                  </span>
                  <span className="ml-2 text-(--text-muted)">
                    · {MAINTENANCE_PAGE_SIZE} per page
                  </span>
                </p>

                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={tickets.page <= 1 || tickets.loading}
                    onClick={() =>
                      tickets.setPage((current) =>
                        Math.max(1, current - 1),
                      )
                    }
                  >
                    <span className="flex items-center gap-1.5">
                      <ChevronLeft size={15} />
                      Previous
                    </span>
                  </Button>

                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={
                      tickets.page >= totalPages ||
                      totalPages === 0 ||
                      tickets.loading
                    }
                    onClick={() =>
                      tickets.setPage((current) =>
                        Math.min(totalPages, current + 1),
                      )
                    }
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
      </Card>

      {/* Report a new fault */}
      {reporting && (
        <ReportForm
          onClose={() => setReporting(false)}
          onSaved={() => {
            setReporting(false);
            tickets.setPage(1);
            tickets.reload();
            setNotice(
              "Fault reported. The room has been taken out of service.",
            );
          }}
        />
      )}

      {/* Update an existing ticket */}
      {editing && (
        <UpdateForm
          ticket={editing}
          onClose={() => setEditing(null)}
          onSaved={(outcome) => {
            setEditing(null);
            setNotice(outcome || "");
            tickets.setPage(1);
            tickets.reload();
          }}
        />
      )}
    </div>
  );
}

function ReportForm({ onClose, onSaved }) {
  const rooms = useResource("/rooms");
  const { run, busy, error } = useMutation();

  const [form, setForm] = useState({
    room_id: "",
    problem: "",
    remarks: "",
  });

  const set = (key) => (e) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(event) {
    event?.preventDefault();

    const result = await run((api) =>
      api.post("/maintenance", {
        room_id: Number(form.room_id),
        problem: form.problem,
        remarks: form.remarks || undefined,
      }),
    );

    if (result.ok) onSaved();
  }

  return (
    <Modal
      open
      title="Report a fault"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>

          <Button
            onClick={submit}
            disabled={busy || !form.room_id || !form.problem.trim()}
          >
            {busy ? "Reporting..." : "Report fault"}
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
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
              <svg
                className="h-7 w-7"
                viewBox="0 0 20 20"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M10 6v4m0 3h.01M8.3 3.8 2.7 14a1.5 1.5 0 0 0 1.3 2.2h12a1.5 1.5 0 0 0 1.3-2.2L11.7 3.8a2 2 0 0 0-3.4 0Z"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>

            <div className="min-w-0">
              <p className="text-[15px] font-semibold text-(--text-primary)">
                Report a room issue
              </p>
              <p className="mt-1 text-[13px] leading-5 text-(--text-secondary)">
                Select the affected room and describe the problem clearly so
                the maintenance team can investigate it.
              </p>
            </div>
          </div>
        </div>

        <Field label="Room" required>
          <Select
            value={form.room_id}
            onChange={set("room_id")}
            required
            placeholder="Choose a room..."
          >
            <option value="">Choose a room...</option>

            {(rooms.data ?? []).map((r) => (
              <option key={r.room_id} value={r.room_id}>
                {r.room_number} — {r.status}
              </option>
            ))}
          </Select>

          <ErrorBanner
            message={rooms.error}
            onRetry={rooms.reload}
          />
        </Field>

        <Field label="What is wrong?" required>
          <Textarea
            value={form.problem}
            onChange={set("problem")}
            required
            rows={3}
            maxLength={500}
            placeholder="AC not cooling, tap leaking, TV remote missing..."
          />
          <p className="mt-1 text-right text-xs text-(--text-muted)">
            {form.problem.length}/500
          </p>
        </Field>

        <Field
          label="Additional notes"
          hint="Optional details that may help the maintenance team."
        >
          <Textarea
            value={form.remarks}
            onChange={set("remarks")}
            rows={2}
            placeholder="Add any additional information..."
          />
        </Field>

        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5">
          <div className="flex items-start gap-2.5">
            <svg
              className="mt-0.5 h-5 w-5 shrink-0 text-amber-700"
              viewBox="0 0 20 20"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M10 6v4m0 3h.01M8.3 3.8 2.7 14a1.5 1.5 0 0 0 1.3 2.2h12a1.5 1.5 0 0 0 1.3-2.2L11.7 3.8a2 2 0 0 0-3.4 0Z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>

            <p className="text-[13px] leading-5 text-amber-800">
              Reporting a fault takes the room out of service straight away
              - unless a guest is currently in it, in which case it is held
              until they leave.
            </p>
          </div>
        </div>

        <button
          type="submit"
          className="hidden"
          aria-hidden
        />
      </form>
    </Modal>
  );
}

function UpdateForm({ ticket, onClose, onSaved }) {
  const options = NEXT[ticket.status] ?? [];
  const { run, busy, error } = useMutation();

  const [form, setForm] = useState({
    status: options[0] ?? ticket.status,
    remarks: ticket.remarks ?? "",
  });

  async function submit() {
    const result = await run((api) =>
      api.put(`/maintenance/${ticket.maintenance_id}`, {
        status: form.status,
        remarks: form.remarks || null,
      }),
    );

    if (result.ok) onSaved(result.data?.room_outcome);
  }

  return (
    <Modal
      open
      title={`Room ${ticket.room_number}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>

          <Button
            onClick={submit}
            disabled={busy}
          >
            {busy ? "Saving..." : "Save changes"}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <ErrorBanner message={error} />

        {/* Current ticket details */}
        <div
          className="rounded-xl border p-4"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--surface-muted)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-(--text-secondary)">
                Reported problem
              </p>
              <p className="mt-1 text-sm font-semibold text-(--text-primary)">
                {ticket.problem}
              </p>
            </div>

            <Badge status={ticket.status} />
          </div>

          <div className="mt-3 border-t border-(--border) pt-3">
            <p className="text-xs text-(--text-secondary)">
              Current room status
            </p>
            <div className="mt-1">
              <Badge status={ticket.room_status} />
            </div>
          </div>
        </div>

        <Field label="Ticket status" required>
          <Select
            value={form.status}
            onChange={(e) =>
              setForm((f) => ({ ...f, status: e.target.value }))
            }
            required
          >
            {options.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </Select>
        </Field>

        <Field
          label="Resolution notes"
          hint="What was done - useful the next time this room misbehaves."
        >
          <Textarea
            value={form.remarks}
            rows={3}
            onChange={(e) =>
              setForm((f) => ({ ...f, remarks: e.target.value }))
            }
            placeholder="Describe the repair or work completed..."
          />
        </Field>

        {form.status === "Resolved" && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5">
            <div className="flex items-start gap-2.5">
              <svg
                className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                viewBox="0 0 20 20"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M10 6v4m0 3h.01M8.3 3.8 2.7 14a1.5 1.5 0 0 0 1.3 2.2h12a1.5 1.5 0 0 0 1.3-2.2L11.7 3.8a2 2 0 0 0-3.4 0Z"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>

              <p className="text-xs leading-5 text-amber-800">
                Resolving sends the room for cleaning, not straight back on
                sale - a room that has been worked in needs a clean first.
              </p>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
