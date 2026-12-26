/**
 * §32  Housekeeping.
 *
 * This is the screen that closes the room lifecycle. Completing a task is the
 * only route from Cleaning back to Available, so the server reports what
 * actually happened to the room (`room_outcome`) and this screen shows it -
 * "cleaned, but still held because a guest is checked in" is information the
 * cleaner needs, not an error to swallow.
 */
import {
  useState,
  useEffect,
  useRef,
  useCallback,
} from "react";

import { useResource, useMutation } from "../hooks/useResource.js";
import { useAuth } from "../context/useAuth.js";
import { dateTime } from "../lib/format.js";
import { api } from "../lib/api.js";

import Spinner from "../components/Spinner.jsx";
import ErrorBanner from "../components/ErrorBanner.jsx";

import {
  Badge,
  Button,
  Card,
  Field,
  Modal,
  Select,
  Table,
  Textarea,
} from "../components/ui.jsx";

import {
  Sparkles,
  Plus,
  ClipboardList,
  Search,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Check,
} from "lucide-react";


const NEXT = {
  Pending: ["InProgress", "Completed"],
  InProgress: ["Completed"],
  Completed: [],
};

const HOUSEKEEPING_PAGE_SIZE = 30;
const HOUSEKEEPING_DEBOUNCE_MS = 350;
const HOUSEKEEPING_CACHE_TTL = 40 * 1000;
const HOUSEKEEPING_MAX_CACHE = 30;

function normalizeHousekeepingResponse(response, page) {
  // Backward compatibility with an older array response.
  if (Array.isArray(response)) {
    const total = response.length;

    return {
      data: response,
      meta: {
        page,
        limit: HOUSEKEEPING_PAGE_SIZE,
        total,
        pages: total > 0 ? 1 : 0,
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
      page: Number(meta.page ?? page),
      limit: Number(meta.limit ?? HOUSEKEEPING_PAGE_SIZE),
      total: Number(meta.total ?? data.length),
      pages: Number(meta.pages ?? (data.length ? 1 : 0)),
    },
  };
}

function useHousekeepingTasks({ status, search }) {
  const [searchInput, setSearchInput] = useState(search);
  const [debouncedSearch, setDebouncedSearch] = useState(search);

  const [page, setPage] = useState(1);
  const [result, setResult] = useState({
    data: [],
    meta: {
      page: 1,
      limit: HOUSEKEEPING_PAGE_SIZE,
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

  // Debounce search input.
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput);
      setPage(1);
    }, HOUSEKEEPING_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [searchInput]);

  const filterKey = JSON.stringify({
    status,
    search: debouncedSearch.trim(),
  });

  const filters = {
    status,
    search: debouncedSearch.trim(),
  };

  // LRU cache: recently accessed entries move to the end.
  const getCachedPage = useCallback((key) => {
    const cache = cacheRef.current;
    const entry = cache.get(key);

    if (!entry) return null;

    if (Date.now() - entry.timestamp > HOUSEKEEPING_CACHE_TTL) {
      cache.delete(key);
      return null;
    }

    cache.delete(key);
    cache.set(key, entry);

    return entry.value;
  }, []);

  const saveCachedPage = useCallback((key, value) => {
    const cache = cacheRef.current;

    cache.delete(key);
    cache.set(key, {
      value,
      timestamp: Date.now(),
    });

    while (cache.size > HOUSEKEEPING_MAX_CACHE) {
      const oldestKey = cache.keys().next().value;
      cache.delete(oldestKey);
    }
  }, []);

  // Shared request function for normal page loads and prefetching.
  const requestPage = useCallback(
    async (targetPage, targetFilters, targetFilterKey) => {
      const cacheKey = `${targetFilterKey}|page:${targetPage}`;

      const cached = getCachedPage(cacheKey);

      if (cached) return cached;

      // Prevent duplicate requests for the same page.
      const existingRequest = inFlightRef.current.get(cacheKey);

      if (existingRequest) {
        return existingRequest;
      }

      const params = new URLSearchParams({
        page: String(targetPage),
        limit: String(HOUSEKEEPING_PAGE_SIZE),
      });

      if (targetFilters.status) {
        params.set("status", targetFilters.status);
      }

      if (targetFilters.search) {
        params.set("search", targetFilters.search);
      }

      const controller = new AbortController();
      controllersRef.current.set(cacheKey, controller);

      const request = api
        .get(`/housekeeping?${params.toString()}`, {
          signal: controller.signal,
        })
        .then((response) => {
          const normalized = normalizeHousekeepingResponse(
            response.data,
            targetPage,
          );

          saveCachedPage(cacheKey, normalized);

          return normalized;
        })
        .finally(() => {
          inFlightRef.current.delete(cacheKey);
          controllersRef.current.delete(cacheKey);
        });

      inFlightRef.current.set(cacheKey, request);

      return request;
    },
    [getCachedPage, saveCachedPage],
  );

  // Cancel obsolete requests when the filter changes or component unmounts.
  useEffect(() => {
    return () => {
      controllersRef.current.forEach((controller) => {
        controller.abort();
      });

      controllersRef.current.clear();
      inFlightRef.current.clear();
    };
  }, [filterKey]);

  // Fetch the currently selected page.
  useEffect(() => {
    let active = true;
    const requestId = ++requestIdRef.current;

    setLoading(true);
    setError("");

    requestPage(page, filters, filterKey)
      .then((response) => {
        if (!active || requestId !== requestIdRef.current) return;

        setResult(response);
        setLoading(false);

        // Controlled prefetch: only the immediate next page.
        if (page < response.meta.pages) {
          requestPage(page + 1, filters, filterKey).catch(() => {
            // Prefetch is optional. A failure must not break current page.
          });
        }
      })
      .catch((err) => {
        if (!active || requestId !== requestIdRef.current) return;
        if (err.code === "ERR_CANCELED") return;

        setError(
          err.response?.data?.message ||
          err.message ||
          "Unable to load housekeeping tasks.",
        );

        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [page, filterKey, refreshKey, requestPage]);

  const reload = useCallback(() => {
    controllersRef.current.forEach((controller) => {
      controller.abort();
    });

    controllersRef.current.clear();
    inFlightRef.current.clear();
    cacheRef.current.clear();

    setRefreshKey((value) => value + 1);
  }, []);

  const changeSearch = useCallback((value) => {
    setSearchInput(value);
  }, []);

  const clearSearch = useCallback(() => {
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
    setSearchInput: changeSearch,
    clearSearch,
    setPage,
    reload,
  };
}

export default function Housekeeping() {
  const { role } = useAuth();
  const canWork = ["Admin", "Manager", "Housekeeping"].includes(role);
  const canCreate = canWork || role === "Receptionist";

  const [status, setStatus] = useState("");

  const tasks = useHousekeepingTasks({
    status,
    search: "",
  });

  const staff = useResource("/employees?department=Housekeeping", {
    // Only a manager may read staff records; ask only if we are allowed.
    enabled: ["Admin", "Manager"].includes(role),
  });

  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState("");

  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkConfirm, setBulkConfirm] = useState("");
  const [bulkReport, setBulkReport] = useState(null);

  const {
    run: runBulk,
    busy: bulkBusy,
    error: bulkError,
  } = useMutation();

  // Clear selection whenever page, status or search changes.
  useEffect(() => {
    setSelectedIds([]);
  }, [status, tasks.page, tasks.searchInput]);

  // Only unfinished tasks can be selected.
  const selectableTasks = canWork
    ? tasks.data.filter((task) => task.status !== "Completed")
    : [];

  const selectableIds = selectableTasks.map(
    (task) => Number(task.housekeeping_id)
  );

  const allPageSelected =
    selectableIds.length > 0 &&
    selectableIds.every((id) => selectedIds.includes(id));

  function toggleTaskSelection(id) {
    const numericId = Number(id);

    setSelectedIds((current) =>
      current.includes(numericId)
        ? current.filter((item) => item !== numericId)
        : [...current, numericId]
    );
  }

  function toggleSelectAll() {
    setSelectedIds(() => {
      if (allPageSelected) return [];

      return [...selectableIds];
    });
  }

  async function handleBulkUpdate(targetStatus) {
    if (!selectedIds.length || bulkBusy) return;

    const ids = [...selectedIds];

    const result = await runBulk((api) =>
      api.post("/housekeeping/bulk-update", {
        housekeeping_ids: ids,
        status: targetStatus,
      })
    );

    if (!result.ok) return;

    const response = result.data ?? {};
    const summary = {
      total: Number(response.summary?.total ?? ids.length),
      updated: Number(response.summary?.updated ?? 0),
      failed: Number(response.summary?.failed ?? 0),
    };

    const results = Array.isArray(response.results)
      ? response.results
      : [];

    const failures = results.filter((item) => !item.success);
    const roomOutcomes = results
      .filter((item) => item.success && item.task?.room_outcome)
      .map((item) => {
        const task = item.task;
        return `Room ${task.room_number ?? item.housekeeping_id}: ${task.room_outcome}`;
      });

    setSelectedIds([]);
    setBulkConfirm("");

    setBulkReport({
      ...summary,
      failures: failures.map((item) => ({
        id: item.housekeeping_id,
        reason: item.reason || "Update failed.",
      })),
      roomOutcomes,
    });

    if (summary.updated > 0) {
      setNotice(
        `${summary.updated} housekeeping task(s) updated successfully.` +
        (roomOutcomes.length
          ? ` ${roomOutcomes.join(" ")}`
          : "")
      );
    } else {
      setNotice("");
    }

    tasks.reload();
  }

  const columns = [
    ...(canWork
      ? [
        {
          key: "selection",
          header: "Select",
          nowrap: true,
          render: (task) => {
            const id = Number(task.housekeeping_id);
            const selectable = task.status !== "Completed";

            return (
              <input
                type="checkbox"
                checked={selectedIds.includes(id)}
                disabled={!selectable || bulkBusy}
                onChange={() => toggleTaskSelection(id)}
                aria-label={`Select housekeeping task for room ${task.room_number}`}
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
        <span className="block min-w-0">
          <span className="font-semibold text-(--text-primary)">
            {t.room_number}
          </span>
          <span className="mt-0.5 block text-[13px] text-(--text-secondary)">
            Floor {t.floor}
          </span>
        </span>
      ),
    },
    {
      key: "status",
      header: "Task",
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
      key: "employee_name",
      header: "Assigned to",
      render: (t) => (
        <span className={t.employee_name ? "text-(--text-primary)" : "text-(--text-muted)"}>
          {t.employee_name || "Unassigned"}
        </span>
      ),
    },
    {
      key: "start_time",
      header: "Started",
      nowrap: true,
      render: (t) => (
        <span className="text-sm text-(--text-secondary)">
          {dateTime(t.start_time)}
        </span>
      ),
    },
    {
      key: "end_time",
      header: "Finished",
      nowrap: true,
      render: (t) => (
        <span className="text-sm text-(--text-secondary)">
          {dateTime(t.end_time)}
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
        canWork && NEXT[t.status]?.length > 0 ? (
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

  return (
    <div className="space-y-6">

      <div className="hms-premium-surface relative isolate overflow-hidden rounded-2xl p-5 shadow-(--shadow-card) transition-shadow duration-300 sm:p-6 motion-reduce:transition-none">
        <div
          className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full blur-3xl"
          style={{ background: "var(--hotel-accent)", opacity: 0.16 }}
        />

        <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
          <div className="flex items-start gap-4">
            <div
              className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border ring-1"
              style={{
                backgroundColor: "color-mix(in srgb, var(--hotel-accent) 14%, var(--surface))",
                color: "var(--hotel-primary)",
                borderColor: "color-mix(in srgb, var(--hotel-accent) 28%, var(--border))",
              }}
            >
              <Sparkles size={22} strokeWidth={1.8} />
            </div>

            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-brand-700">
                Operations
              </p>

              <h1 className="mt-1 text-2xl font-bold tracking-tight text-(--text-primary) sm:text-3xl">
                Housekeeping
              </h1>

              <p className="mt-1 max-w-xl text-sm sm:text-[15px] leading-6 text-(--text-secondary)">
                Manage cleaning tasks, staff assignments and room readiness.
              </p>
            </div>
          </div>

          {canCreate && (
            <Button
              onClick={() => setCreating(true)}
              className="w-full sm:w-auto"
            >
              <span className="flex items-center text-white justify-center gap-2">
                <Plus size={16} />
                New task
              </span>
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          {
            label: "Tasks in current view",
            value: tasks.meta.total,
            note: "Matching the active filters",
            icon: <ClipboardList size={22} strokeWidth={1.9} />,
          },
          {
            label: "Pending on this page",
            value: tasks.data.filter((task) => task.status === "Pending").length,
            note: "Awaiting staff action",
            icon: <Sparkles size={22} strokeWidth={1.9} />,
          },
          {
            label: "In progress on this page",
            value: tasks.data.filter((task) => task.status === "InProgress").length,
            note: "Currently being handled",
            icon: <RefreshCw size={22} strokeWidth={1.9} />,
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

      {/* Show the server-reported room outcome after a task is updated. */}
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

      <Card
        title="Housekeeping tasks"
        actions={
          <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-64">
              <Search
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-(--text-muted)"
              />

              <input
                type="search"
                value={tasks.searchInput}
                onChange={(e) => tasks.setSearchInput(e.target.value)}
                placeholder="Search room, staff, notes..."
                aria-label="Search housekeeping tasks"
                className="h-10 w-full rounded-xl border border-(--border) bg-(--surface) pl-9 pr-3 text-sm text-(--text-primary) outline-none transition focus:border-(--hotel-accent) focus:ring-2 focus:ring-(--hotel-accent)/20"
              />
            </div>

            <div className="w-full sm:w-44">
              <Select
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  tasks.setPage(1);
                }}
                className="w-full"
                aria-label="Filter tasks by status"
              >
                <option value="">Every status</option>
                <option value="Pending">Pending</option>
                <option value="InProgress">In Progress</option>
                <option value="Completed">Completed</option>
              </Select>
            </div>

            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                tasks.clearSearch();
                setStatus("");
                tasks.setPage(1);
              }}
            >
              Clear
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-(--text-secondary)">
              {tasks.loading
                ? "Loading tasks..."
                : `${tasks.meta.total} tasks found`}
            </p>

            <Button
              size="sm"
              variant="ghost"
              onClick={tasks.reload}
              disabled={tasks.loading}
            >
              <span className="flex items-center gap-2">
                <RefreshCw size={14} />
                Refresh
              </span>
            </Button>
          </div>

          <ErrorBanner
            message={tasks.error}
            onRetry={tasks.reload}
          />

          {tasks.loading ? (
            <div className="flex min-h-48 items-center justify-center">
              <Spinner label="Loading housekeeping tasks..." />
            </div>
          ) : (
            <>
              {/* Current-page selection and bulk actions */}
              {canWork && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-(--border) bg-(--surface-muted) px-3 py-3 sm:px-4">
                    <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-(--text-primary)">
                      <input
                        type="checkbox"
                        checked={allPageSelected}
                        disabled={
                          selectableIds.length === 0 || bulkBusy
                        }
                        onChange={toggleSelectAll}
                        className="h-4 w-4 rounded border-(--border) accent-(--hotel-primary) disabled:cursor-not-allowed disabled:opacity-40"
                      />

                      Select all on this page
                    </label>

                    <span className="text-xs font-semibold tabular-nums text-(--text-secondary)">
                      {selectedIds.length} selected
                    </span>
                  </div>

                  {selectedIds.length > 0 && (
                    <div className="flex flex-col gap-3 rounded-xl border border-(--border-accent) bg-(--surface) p-3 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-4">
                      <div>
                        <p className="text-sm font-semibold text-(--text-primary)">
                          {selectedIds.length} task(s) selected
                        </p>

                        <p className="mt-0.5 text-xs text-(--text-secondary)">
                          Actions apply only to selected tasks on this page.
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
                          onClick={() => setBulkConfirm("Completed")}
                        >
                          {bulkBusy ? (
                            "Updating..."
                          ) : (
                            <span className="flex items-center gap-1.5">
                              <Check size={15} />
                              Complete Selected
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

                  {bulkReport && (
                    <div
                      className={`rounded-xl border p-4 ${bulkReport.failed > 0
                        ? "border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
                        : "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200"
                        }`}
                      role="status"
                      aria-live="polite"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-sm font-semibold">
                          Bulk update result
                        </p>

                        <button
                          type="button"
                          onClick={() => setBulkReport(null)}
                          className="rounded-md px-2 py-1 text-sm hover:bg-black/5"
                          aria-label="Dismiss bulk update report"
                        >
                          ×
                        </button>
                      </div>

                      <p className="mt-1 text-sm">
                        {bulkReport.updated} updated · {bulkReport.failed} failed · {bulkReport.total} total
                      </p>

                      {bulkReport.failures.length > 0 && (
                        <ul className="mt-3 space-y-2 text-xs leading-5">
                          {bulkReport.failures.map((failure) => (
                            <li key={failure.id}>
                              <strong>Task #{failure.id}:</strong>{" "}
                              {failure.reason}
                            </li>
                          ))}
                        </ul>
                      )}

                      {bulkReport.roomOutcomes.length > 0 && (
                        <ul className="mt-3 space-y-1 text-xs leading-5">
                          {bulkReport.roomOutcomes.map((outcome, index) => (
                            <li key={`${index}-${outcome}`}>
                              {outcome}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              )}
              <Table
                columns={columns}
                rows={tasks.data}
                keyOf={(t) => t.housekeeping_id}
                empty={
                  tasks.searchInput
                    ? "No matching housekeeping tasks found."
                    : status
                      ? `No ${status} tasks found.`
                      : "Nothing to clean right now."
                }
              />

              {tasks.meta.total > 0 && (
                <div className="flex flex-col gap-3 border-t border-(--border) pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm text-(--text-secondary)">
                    Page <span className="font-semibold text-(--text-primary)">{tasks.page}</span>
                    {" "}of{" "}
                    <span className="font-semibold text-(--text-primary)">
                      {tasks.meta.pages}
                    </span>
                    <span className="mx-2 text-(--text-muted)">·</span>
                    {tasks.meta.total} total tasks
                  </p>

                  <div className="flex items-center justify-between gap-2 sm:justify-end">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={tasks.page <= 1 || tasks.loading}
                      onClick={() => tasks.setPage((current) => Math.max(1, current - 1))}
                    >
                      <span className="flex items-center gap-1">
                        <ChevronLeft size={16} />
                        Previous
                      </span>
                    </Button>

                    <span className="min-w-16 text-center text-sm font-semibold text-(--text-primary)">
                      {tasks.page} / {tasks.meta.pages}
                    </span>

                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={
                        tasks.page >= tasks.meta.pages ||
                        tasks.loading
                      }
                      onClick={() => tasks.setPage((current) => current + 1)}
                    >
                      <span className="flex items-center gap-1">
                        Next
                        <ChevronRight size={16} />
                      </span>
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </Card>

      {creating && (
        <TaskForm
          employees={staff.data ?? []}
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            tasks.setPage(1);
            tasks.reload();
          }}
        />
      )}

      {editing && (
        <UpdateForm
          task={editing}
          employees={staff.data ?? []}
          onClose={() => setEditing(null)}
          onSaved={(outcome) => {
            setEditing(null);
            setNotice(outcome || "");
            tasks.reload();
          }}
        />
      )}
      {bulkConfirm === "Completed" && (
        <Modal
          open
          title="Complete selected tasks?"
          onClose={() => {
            if (!bulkBusy) setBulkConfirm("");
          }}
          footer={
            <>
              <Button
                variant="secondary"
                disabled={bulkBusy}
                onClick={() => setBulkConfirm("")}
              >
                Cancel
              </Button>

              <Button
                disabled={bulkBusy || selectedIds.length === 0}
                onClick={() => handleBulkUpdate("Completed")}
              >
                {bulkBusy ? "Completing..." : "Confirm completion"}
              </Button>
            </>
          }
        >
          <div className="space-y-3">
            <p className="text-sm leading-6 text-(--text-secondary)">
              You are about to complete {selectedIds.length} housekeeping
              task(s). This action cannot be reversed.
            </p>

            <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/30">
              <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                Room availability notice
              </p>

              <p className="mt-1 text-xs leading-5 text-amber-800 dark:text-amber-300">
                The server will check whether each room can return to
                Available. Checked-in guests, open faults and other
                unfinished cleaning tasks can still keep a room held.
              </p>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function TaskForm({ employees, onClose, onSaved }) {
  const rooms = useResource("/rooms");
  const { run, busy, error } = useMutation();
  const [form, setForm] = useState({
    room_id: "",
    employee_id: "",
    remarks: "",
  });

  const set = (key) => (e) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(event) {
    event?.preventDefault();

    const result = await run((api) =>
      api.post("/housekeeping", {
        room_id: Number(form.room_id),
        employee_id: form.employee_id
          ? Number(form.employee_id)
          : undefined,
        remarks: form.remarks || undefined,
      }),
    );

    if (result.ok) onSaved();
  }

  return (

    <Modal
      open
      title="New housekeeping task"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>

          <Button
            onClick={submit}
            disabled={busy || !form.room_id}
          >
            {busy ? "Creating..." : "Create task"}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-5">
        <ErrorBanner message={error} />

        {/* Information banner */}
        <div className="flex items-start gap-3 rounded-xl border border-(--border) bg-(--surface-muted) p-4">
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border"
            style={{
              backgroundColor: "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
              color: "var(--hotel-primary)",
              borderColor: "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
            }}
          >
            <ClipboardList size={18} />
          </div>

          <div>
            <p className="text-sm font-semibold text-(--text-primary)">
              Task details
            </p>
            <p className="mt-1 text-xs leading-5 text-(--text-secondary)">
              Select a room and optionally assign a housekeeping employee.
            </p>
          </div>
        </div>

        {/* Room selection */}
        <Field label="Room" required>
          <Select
            value={form.room_id}
            onChange={set("room_id")}
            required
            className="w-full"
          >
            <option value="">Choose a room...</option>
            {(rooms.data ?? []).map((r) => (
              <option key={r.room_id} value={r.room_id}>
                {r.room_number} — {r.status}
              </option>
            ))}
          </Select>
        </Field>

        {/* Employee assignment */}
        <Field
          label="Assign to"
          hint="Optional — a task can be picked up later."
        >
          <Select
            value={form.employee_id}
            onChange={set("employee_id")}
            className="w-full"
          >
            <option value="">Unassigned</option>
            {employees.map((e) => (
              <option key={e.employee_id} value={e.employee_id}>
                {e.full_name}
              </option>
            ))}
          </Select>
        </Field>

        {/* Notes */}
        <Field label="Cleaning instructions">
          <Textarea
            value={form.remarks}
            onChange={set("remarks")}
            rows={3}
            placeholder="Add any cleaning instructions or notes..."
          />
        </Field>

        <button
          type="submit"
          className="hidden"
          aria-hidden="true"
        />
      </form>
    </Modal>

  );
}

function UpdateForm({ task, employees, onClose, onSaved }) {
  const options = NEXT[task.status] ?? [];
  const { run, busy, error } = useMutation();

  const [form, setForm] = useState({
    status: options[0] ?? task.status,
    employee_id: task.employee_id ?? "",
    remarks: task.remarks ?? "",
  });

  const set = (key) => (e) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  /**
   * The staff list is only readable by Admin/Manager. Without this, a
   * Housekeeping user opening an ASSIGNED task saw "Unassigned" in the
   * dropdown (the value had no matching option) - the screen and the data
   * disagreed about the one thing this rule is about.
   */
  const assignees =
    task.employee_id &&
      !employees.some((e) => e.employee_id === task.employee_id)
      ? [
        {
          employee_id: task.employee_id,
          full_name:
            task.employee_name || `Employee #${task.employee_id}`,
        },
        ...employees,
      ]
      : employees;

  // Moving to InProgress or Completed needs someone assigned - matches the
  // server's own guard, so the desk finds out from a disabled button, not a
  // rejected request.
  const needsAssignee =
    (form.status === "InProgress" || form.status === "Completed") &&
    String(form.employee_id) === "";

  async function submit() {
    const body = {
      status: form.status,
      remarks: form.remarks || null,
    };

    if (form.employee_id !== "") {
      body.employee_id = Number(form.employee_id);
    }

    const result = await run((api) =>
      api.put(`/housekeeping/${task.housekeeping_id}`, body),
    );

    // The server tells us what happened to the ROOM, which is not always what
    // you would assume from the task alone.
    if (result.ok) onSaved(result.data?.room_outcome);
  }

  return (
    <Modal
      open
      title={`Room ${task.room_number}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={submit}
            disabled={busy || needsAssignee}
            title={
              needsAssignee
                ? "Assign an employee first"
                : undefined
            }
          >
            {busy ? "Saving..." : "Save changes"}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <ErrorBanner message={error} />

        <div
          className="rounded-xl border p-4"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--surface-muted)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-(--text-primary)">
                Room {task.room_number}
              </p>
              <p className="mt-1 text-xs text-(--text-secondary)">
                Update task progress and assignment.
              </p>
            </div>
            <Badge status={task.status} />
          </div>
        </div>

        <Field label="Task status" required>
          <Select
            value={form.status}
            onChange={set("status")}
            className="w-full"
          >
            {options.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </Select>
        </Field>

        <Field
          label="Assigned to"
          required={form.status !== "Pending"}
          hint={
            needsAssignee
              ? "Required before this task can move forward."
              : undefined
          }
        >
          <Select
            value={form.employee_id}
            onChange={set("employee_id")}
            aria-label="Assigned to"
            className="w-full"
          >
            <option value="">Unassigned</option>
            {assignees.map((e) => (
              <option key={e.employee_id} value={e.employee_id}>
                {e.full_name}
              </option>
            ))}
          </Select>
        </Field>

        {needsAssignee && (
          <p
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm leading-6 text-red-800"
            role="alert"
          >
            Assign someone before marking this task {form.status}. An
            unassigned task can only stay Pending.
          </p>
        )}

        <Field label="Notes">
          <Textarea
            value={form.remarks}
            onChange={set("remarks")}
            rows={3}
            placeholder="Add cleaning notes..."
          />
        </Field>

        {form.status === "Completed" && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
            <p className="text-sm font-semibold text-amber-900">
              Room availability notice
            </p>
            <p className="mt-1 text-xs leading-5 text-amber-800">
              Completing this puts the room back on sale - unless a guest
              is still checked in, a fault is open, or another clean is
              outstanding. The server will say which.
            </p>
          </div>
        )}
      </div>
    </Modal>
  );
}