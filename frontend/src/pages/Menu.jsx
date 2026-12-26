
/**
 * Menu management: the categories the kitchen offers, and the items within
 * them, with the price the guest is charged.
 *
 * TWO INDEPENDENT FLAGS, because they answer two different questions:
 *
 *  - is_active  — does this exist on the menu at all? A retired item stays in
 *    the database (old orders still point at it) but drops off the orderable
 *    menu entirely.
 *  - is_available — can it be ordered RIGHT NOW? This is the "we're out of
 *    paneer today" switch: the item is still on the menu, just greyed out.
 *
 * Changing a price here changes it for FUTURE orders only. Orders already
 * placed carry a stamped copy of what they were charged and are never touched -
 * that is enforced by the server and proven by test-menu.js.
 *
 * WHO CAN BE HERE: Admin, Manager and Restaurant. Reception and Housekeeping
 * can see the menu on the Restaurant screen but cannot manage it - repricing
 * the kitchen is not something a booking or a cleaning task should unlock. The
 * sidebar already hides this page from them; the server's requireRole() is what
 * actually holds, and this screen never pretends otherwise.
 */
import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useResource, useMutation } from "../hooks/useResource.js";
import { api } from "../lib/api.js";
import { money } from "../lib/format.js";
import Spinner from "../components/Spinner.jsx";
import ErrorBanner from "../components/ErrorBanner.jsx";
import {
  Badge, Button, Card, Field, Input, Modal, Select, Table, Textarea,
} from "../components/ui.jsx";

import {
  UtensilsCrossed,
  Utensils,
  FolderOpen,
  Info,
  ArrowDown,
  Plus,
} from "lucide-react";

export default function Menu() {
  const [tab, setTab] = useState("items");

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

        <div className="relative flex flex-col gap-5">
          <div className="flex items-start gap-4">
            <div
              className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border ring-1"
              style={{
                backgroundColor:
                  "color-mix(in srgb, var(--hotel-accent) 14%, var(--surface))",
                color: "var(--hotel-primary)",
                borderColor:
                  "color-mix(in srgb, var(--hotel-accent) 28%, var(--border))",
              }}
            >
              <UtensilsCrossed size={24} strokeWidth={1.8} />
            </div>

            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-brand-700">
                Food & Beverage
              </p>

              <h1 className="mt-1 text-2xl font-bold tracking-tight text-(--text-primary) sm:text-3xl">
                Menu Management
              </h1>

              <p className="mt-1 text-sm sm:text-[15px] leading-6 text-(--text-secondary)">
                Organize your restaurant menu, manage categories and update item pricing.
              </p>
            </div>
          </div>

          <div className="flex w-full items-center gap-1 rounded-xl border border-(--border) bg-(--surface-muted) p-1 sm:w-fit">
            <TabButton
              active={tab === "items"}
              onClick={() => setTab("items")}
            >
              <span className="flex items-center gap-2">
                <Utensils size={16} />
                Items
              </span>
            </TabButton>

            <TabButton
              active={tab === "categories"}
              onClick={() => setTab("categories")}
            >
              <span className="flex items-center gap-2">
                <FolderOpen size={16} />
                Categories
              </span>
            </TabButton>
          </div>
        </div>
      </div>


      {tab === "items" ? <Items /> : <Categories />}
    </div>
  );
}

function TabButton({ active, children, ...props }) {
  return (
    <button
      type="button"
      className={`
        flex-1 rounded-lg px-4 py-2 text-sm font-semibold
        transition-all duration-200 ease-out
        motion-reduce:transition-none
        sm:flex-none
        ${active
          ? "bg-brand-600 text-white shadow-sm"
          : "text-(--text-secondary) hover:bg-(--surface) hover:text-(--text-primary)"
        }
      `}
      {...props}
    >
      {children}
    </button>
  );
}

/* ============================================================ menu list */


const MENU_PAGE_SIZE = 30;
const MENU_SEARCH_DEBOUNCE_MS = 350;
const MENU_CACHE_TTL_MS = 40 * 1000;
const MENU_MAX_CACHE_ENTRIES = 30;

function normalizeMenuResponse(response, page) {
  if (Array.isArray(response)) {
    return {
      data: response,
      meta: {
        page,
        limit: MENU_PAGE_SIZE,
        total: response.length,
        pages: response.length >= MENU_PAGE_SIZE ? page + 1 : page,
      },
    };
  }

  const data = Array.isArray(response?.data) ? response.data : [];
  const sourceMeta = response?.meta ?? {};

  return {
    data,
    meta: {
      page: Number(sourceMeta.page) || page,
      limit: Number(sourceMeta.limit) || MENU_PAGE_SIZE,
      total: Number(sourceMeta.total) || 0,
      pages: Number(sourceMeta.pages) || 1,
    },
  };
}

function useMenuList(endpoint, filters = {}) {
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({
    page: 1,
    limit: MENU_PAGE_SIZE,
    total: 0,
    pages: 1,
  });

  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const requestIdRef = useRef(0);
  const currentPageRef = useRef(1);
  const cacheRef = useRef(new Map());
  const inFlightRef = useRef(new Map());

  // Keep filter dependencies stable.
  const filtersKey = JSON.stringify(filters);

  const normalizedFilters = useMemo(
    () => JSON.parse(filtersKey),
    [filtersKey]
  );

  const searchInput = normalizedFilters.search ?? "";

  const [debouncedSearch, setDebouncedSearch] = useState(
    searchInput.trim()
  );

  // Debounce search to prevent unnecessary API requests.
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, MENU_SEARCH_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [searchInput]);

  const queryParams = useMemo(() => {
    const params = new URLSearchParams();

    params.set("limit", String(MENU_PAGE_SIZE));

    if (debouncedSearch) {
      params.set("search", debouncedSearch);
    }

    Object.entries(normalizedFilters).forEach(([key, value]) => {
      if (
        key === "search" ||
        value === "" ||
        value === null ||
        value === undefined
      ) {
        return;
      }

      params.set(key, String(value));
    });

    return params.toString();
  }, [debouncedSearch, normalizedFilters]);

  const filterKey = `${endpoint}|${queryParams}`;

  /**
   * Fetch one page.
   *
   * Features:
   * - 40-second cache
   * - LRU-style cache ordering
   * - Request deduplication
   * - AbortController
   * - Old search responses never overwrite current results
   */
  const fetchPage = useCallback((page, requestToken) => {
    const cacheKey = `${filterKey}|page:${page}`;

    // 1. Cache lookup.
    const cached = cacheRef.current.get(cacheKey);

    if (cached) {
      if (cached.expiresAt > Date.now()) {
        cacheRef.current.delete(cacheKey);
        cacheRef.current.set(cacheKey, cached);

        return Promise.resolve(cached.value);
      }

      cacheRef.current.delete(cacheKey);
    }

    // 2. Reuse an identical in-flight request.
    const existing = inFlightRef.current.get(cacheKey);

    if (existing) {
      if (existing.requestToken === requestToken) {
        return existing.promise;
      }

      existing.controller.abort();
      inFlightRef.current.delete(cacheKey);
    }

    // 3. New cancellable request.
    const controller = new AbortController();

    const params = new URLSearchParams(queryParams);
    params.set("page", String(page));

    const request = api
      .get(`${endpoint}?${params.toString()}`, {
        signal: controller.signal,
      })
      .then((response) => {
        const normalized = normalizeMenuResponse(
          response.data,
          page
        );

        // Cache only responses belonging to the active generation.
        if (requestIdRef.current === requestToken) {
          cacheRef.current.delete(cacheKey);

          cacheRef.current.set(cacheKey, {
            value: normalized,
            expiresAt: Date.now() + MENU_CACHE_TTL_MS,
          });

          // Bound memory usage.
          while (
            cacheRef.current.size > MENU_MAX_CACHE_ENTRIES
          ) {
            const oldestKey =
              cacheRef.current.keys().next().value;

            cacheRef.current.delete(oldestKey);
          }
        }

        return normalized;
      })
      .finally(() => {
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
  }, [endpoint, filterKey, queryParams]);

  const abortRequests = useCallback((requestToken) => {
    for (const [key, entry] of inFlightRef.current) {
      if (entry.requestToken === requestToken) {
        entry.controller.abort();
        inFlightRef.current.delete(key);
      }
    }
  }, []);

  // Initial load and filter changes.
  useEffect(() => {
    const requestToken = ++requestIdRef.current;

    currentPageRef.current = 1;

    setRows([]);
    setMeta({
      page: 1,
      limit: MENU_PAGE_SIZE,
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

        // Background prefetch of the next page.
        if (result.meta.pages > 1) {
          fetchPage(2, requestToken).catch(() => {
            // Background prefetch is optional.
          });
        }
      } catch (err) {
        if (
          !active ||
          requestIdRef.current !== requestToken ||
          err.code === "ERR_CANCELED" ||
          err.name === "CanceledError"
        ) {
          return;
        }

        setError(
          err.response?.data?.message ||
          err.message ||
          "Unable to load menu records."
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
   * - Abort pending requests.
   * - Clear cached results.
   * - Invalidate previous request generation.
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
   * Append the next page without replacing existing rows.
   */
  const loadMore = useCallback(async () => {
    if (loading || loadingMore) return;

    const nextPage = currentPageRef.current + 1;

    if (nextPage > meta.pages) return;

    const requestToken = requestIdRef.current;

    setLoadingMore(true);
    setError("");

    try {
      const result = await fetchPage(nextPage, requestToken);

      if (requestIdRef.current !== requestToken) {
        return;
      }

      const idField = endpoint.endsWith("/categories")
        ? "category_id"
        : "menu_item_id";

      setRows((previous) => {
        const seen = new Set(
          previous.map((item) => item[idField])
        );

        const additions = result.data.filter(
          (item) => !seen.has(item[idField])
        );

        return [...previous, ...additions];
      });

      currentPageRef.current = nextPage;
      setMeta(result.meta);

      // Prefetch the following page in the background.
      if (nextPage < result.meta.pages) {
        fetchPage(nextPage + 1, requestToken).catch(() => { });
      }
    } catch (err) {
      if (
        requestIdRef.current === requestToken &&
        err.code !== "ERR_CANCELED" &&
        err.name !== "CanceledError"
      ) {
        setError(
          err.response?.data?.message ||
          err.message ||
          "Unable to load more menu records."
        );
      }
    } finally {
      if (requestIdRef.current === requestToken) {
        setLoadingMore(false);
      }
    }
  }, [
    endpoint,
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

function MenuLoadMore({ list, label }) {
  if (list.loading || list.error || list.data.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-col items-center gap-2 border-t border-(--border) pt-4">
      {list.hasMore ? (
        <Button
          variant="secondary"
          onClick={list.loadMore}
          disabled={list.loadingMore}
        >
          <span className="inline-flex items-center gap-2">
            {list.loadingMore ? (
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent" />
            ) : (
              <ArrowDown size={17}/>
            )}

            {list.loadingMore
              ? "Loading..."
              : `Load more ${label}`}
          </span>
        </Button>
      ) : (
        <p className="text-xs text-(--text-muted)">
          All matching {label} loaded.
        </p>
      )}

      <p className="text-[13px] text-(--text-secondary)">
        Showing {list.data.length} of {list.meta.total} records
      </p>
    </div>
  );
}

/* ============================================================ categories */

function Categories() {
  // active=false is NOT passed, so the management view sees retired ones too.
  const [search, setSearch] = useState("");
  const [activeFilter, setActiveFilter] = useState("");

  const categories = useMenuList("/menu/categories", {
    search,
    ...(activeFilter !== "" ? { active: activeFilter } : {}),
  });
  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState("");
  const { run } = useMutation();

  async function toggle(category) {
    const result = await run((api) =>
      api.patch(`/menu/categories/${category.category_id}/status`, {
        is_active: !category.is_active,
      })
    );

    if (result.ok) {
      setNotice(
        category.is_active
          ? `"${category.name}" retired — its items are no longer orderable.`
          : `"${category.name}" is back on the menu.`
      );
      categories.reload();
    } else {
      setNotice(result.message);
    }
  }

  const columns = [
    {
      key: "display_order",
      header: "#",
      align: "right",
      nowrap: true,
      render: (c) => (
        <span className="font-medium tabular-nums text-(--text-secondary)">
          {c.display_order}
        </span>
      ),
    },
    {
      key: "name",
      header: "Category",
      render: (c) => (
        <div className="flex min-w-0 items-center gap-3">
          <div
            className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-sm font-bold ring-1"
            style={{
              backgroundColor:
                "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
              color: "var(--hotel-primary)",
              borderColor:
                "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
            }}
          >
            {c.name?.charAt(0)?.toUpperCase() || "C"}
          </div>

          <div className="min-w-0">
            <p className="font-semibold text-(--text-primary)">
              {c.name}
            </p>

            {c.description && (
              <p className="mt-0.5 max-w-xs truncate text-xs text-(--text-secondary)">
                {c.description}
              </p>
            )}
          </div>
        </div>
      ),
    },
    {
      key: "item_count",
      header: "Items",
      align: "right",
      render: (c) => (
        <span
          className="inline-flex min-w-8 justify-center rounded-lg px-2.5 py-1 text-xs font-semibold"
          style={{
            backgroundColor:
              "color-mix(in srgb, var(--hotel-accent) 10%, var(--surface))",
            color: "var(--hotel-primary)",
          }}
        >
          {Number(c.item_count)}
        </span>
      ),
    },
    {
      key: "is_active",
      header: "Status",
      nowrap: true,
      render: (c) => (
        <Badge status={c.is_active ? "Active" : "Inactive"} />
      ),
    },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      nowrap: true,
      render: (c) => (
        <div className="flex justify-end gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setEditing(c)}
          >
            Edit
          </Button>

          <Button
            size="sm"
            variant={c.is_active ? "danger" : "secondary"}
            onClick={() => toggle(c)}
          >
            {c.is_active ? "Retire" : "Restore"}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <>
      {notice && (
        <Notice
          message={notice}
          onClear={() => setNotice("")}
        />
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          {
            label: "Categories",
            value: categories.meta.total,
            note: "Matching current filters",
            icon: <FolderOpen size={22} strokeWidth={1.9} />,
          },
          {
            label: "Active on this page",
            value: categories.data.filter((category) => category.is_active).length,
            note: "Visible to guests",
            icon: <Utensils size={22} strokeWidth={1.9} />,
          },
          {
            label: "Inactive on this page",
            value: categories.data.filter((category) => !category.is_active).length,
            note: "Retained for records",
            icon: <Info size={22} strokeWidth={1.9} />,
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

      <Card
        title="Menu Categories"
        actions={
          <Button onClick={() => setEditing({})}>
            <span className="flex items-center gap-2">
              <span className="text-base">+</span>
              Add category
            </span>
          </Button>
        }
      >
        <div className="mb-5 space-y-3">
          <p className="text-sm text-(--text-secondary)">
            Organize your menu into manageable sections.
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search categories..."
            />

            <Select
              value={activeFilter}
              onChange={(e) => setActiveFilter(e.target.value)}
              className="w-full"
            >
              <option value="">All statuses</option>
              <option value="true">Active</option>
              <option value="false">Inactive</option>
            </Select>
          </div>
        </div>

        <ErrorBanner
          message={categories.error}
          onRetry={categories.reload}
        />

        {categories.loading ? (
          <div className="flex min-h-48 items-center justify-center">
            <Spinner label="Loading categories..." />
          </div>
        ) : (
          <>
            <Table
              columns={columns}
              rows={categories.data}
              keyOf={(c) => c.category_id}
              empty="No categories found. Try changing your search or filters."
            />

            <MenuLoadMore
              list={categories}
              label="categories"
            />
          </>
        )}
      </Card>

      {editing && (
        <CategoryForm
          category={editing}
          onClose={() => setEditing(null)}
          onSaved={(name, isNew) => {
            setEditing(null);
            setNotice(`Category "${name}" ${isNew ? "created" : "saved"}.`);
            categories.reload();
          }}
        />
      )}
    </>
  );
}

function CategoryForm({ category, onClose, onSaved }) {
  const isNew = !category.category_id;
  const { run, busy, error } = useMutation();

  const [form, setForm] = useState({
    name: category.name ?? "",
    description: category.description ?? "",
    display_order: category.display_order ?? 0,
  });

  const set = (key) => (e) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(event) {
    event?.preventDefault();

    const body = {
      name: form.name.trim(),
      description: form.description.trim() || null,
      display_order: Number(form.display_order) || 0,
    };

    const result = await run((api) =>
      isNew
        ? api.post("/menu/categories", body)
        : api.put(`/menu/categories/${category.category_id}`, body)
    );

    if (result.ok) onSaved(body.name, isNew);
  }

  return (
    <Modal
      open
      title={isNew ? "Add a category" : `Edit ${category.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>

          <Button
            onClick={submit}
            disabled={busy || !form.name.trim()}
          >
            {busy ? "Saving..." : isNew ? "Create category" : "Save changes"}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-5">
        <ErrorBanner message={error} />

        <div
          className="rounded-xl border p-4"
          style={{
            borderColor:
              "color-mix(in srgb, var(--hotel-accent) 28%, var(--border))",
            backgroundColor:
              "color-mix(in srgb, var(--hotel-accent) 8%, var(--surface))",
          }}
        >
          <p className="text-sm font-semibold text-(--text-primary)">
            Category details
          </p>

          <p className="mt-1 text-xs leading-5 text-(--text-secondary)">
            Give your category a clear name so kitchen staff and guests can
            easily identify it.
          </p>
        </div>

        <Field label="Category name" required>
          <Input
            value={form.name}
            onChange={set("name")}
            required
            maxLength={60}
            placeholder="Breakfast, Main Course, Beverages..."
          />
        </Field>

        <Field label="Description">
          <Textarea
            value={form.description}
            onChange={set("description")}
            rows={3}
            maxLength={1000}
            placeholder="Briefly describe this category..."
          />
        </Field>

        <Field
          label="Display order"
          hint="Lower numbers appear first on the menu."
        >
          <Input
            type="number"
            min="0"
            max="9999"
            value={form.display_order}
            onChange={set("display_order")}
          />
        </Field>

        <button type="submit" className="hidden" aria-hidden />
      </form>
    </Modal>
  );
}

/* ============================================================ items */

function Items() {
  const [categoryId, setCategoryId] = useState("");
  const [search, setSearch] = useState("");
  const [activeFilter, setActiveFilter] = useState("");
  const [availableFilter, setAvailableFilter] = useState("");

  // Full category list is deliberately kept separate for the item form
  // and category dropdown.
  const categories = useResource("/menu/categories");

  const items = useMenuList("/menu/items", {
    search,
    ...(categoryId ? { category_id: categoryId } : {}),
    ...(activeFilter !== "" ? { active: activeFilter } : {}),
    ...(availableFilter !== "" ? { available: availableFilter } : {}),
  });

  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState("");
  const { run } = useMutation();

  async function patch(request, message, fail) {
    const result = await run(request);

    if (result.ok) {
      setNotice(message);
      items.reload();
    } else {
      setNotice(fail ?? result.message);
    }
  }

  const toggleAvailable = (i) =>
    patch(
      (api) =>
        api.patch(`/menu/items/${i.menu_item_id}/availability`, {
          is_available: !i.is_available,
        }),
      i.is_available
        ? `"${i.name}" marked unavailable.`
        : `"${i.name}" is available again.`
    );

  const toggleActive = (i) =>
    patch(
      (api) =>
        api.patch(`/menu/items/${i.menu_item_id}/status`, {
          is_active: !i.is_active,
        }),
      i.is_active
        ? `"${i.name}" retired from the menu.`
        : `"${i.name}" restored to the menu.`
    );

  const columns = [
    {
      key: "name",
      header: "Menu item",
      render: (i) => (
        <div className="flex min-w-0 items-center gap-3">
          <div
            className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl text-sm font-bold ${i.is_active ? "" : "bg-(--surface-muted) text-(--text-muted)"
              }`}
            style={
              i.is_active
                ? {
                  backgroundColor:
                    "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
                  color: "var(--hotel-primary)",
                }
                : undefined
            }
          >
            {i.name?.charAt(0)?.toUpperCase() || "M"}
          </div>

          <div className="min-w-0">
            <p
              className={`font-semibold ${i.is_active
                ? "text-(--text-primary)"
                : "text-(--text-muted) line-through"
                }`}
            >
              {i.name}
            </p>

            {i.description && (
              <p className="mt-0.5 max-w-xs truncate text-xs text-(--text-secondary)">
                {i.description}
              </p>
            )}
          </div>
        </div>
      ),
    },
    {
      key: "category_name",
      header: "Category",
      nowrap: true,
      render: (i) => (
        <span
          className="rounded-lg px-2.5 py-1.5 text-xs font-medium"
          style={{
            backgroundColor:
              "color-mix(in srgb, var(--hotel-accent) 9%, var(--surface))",
            color: "var(--hotel-primary)",
          }}
        >
          {i.category_name}
        </span>
      ),
    },
    {
      key: "price",
      header: "Price",
      align: "right",
      nowrap: true,
      render: (i) => (
        <span className="font-semibold tabular-nums text-(--text-primary)">
          {money(i.price)}
        </span>
      ),
    },
    {
      key: "flags",
      header: "Availability",
      nowrap: true,
      render: (i) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge status={i.is_active ? "Active" : "Inactive"} />

          {i.is_active && (
            <Badge tone={i.is_available ? "green" : "amber"}>
              {i.is_available ? "Available" : "Unavailable"}
            </Badge>
          )}
        </div>
      ),
    },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      nowrap: true,
      render: (i) => (
        <div className="flex justify-end gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setEditing(i)}
          >
            Edit
          </Button>

          {i.is_active && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => toggleAvailable(i)}
            >
              {i.is_available ? "Unavailable" : "Available"}
            </Button>
          )}

          <Button
            size="sm"
            variant={i.is_active ? "danger" : "secondary"}
            onClick={() => toggleActive(i)}
          >
            {i.is_active ? "Retire" : "Restore"}
          </Button>
        </div>
      ),
    },
  ];

  const activeCategories = (categories.data ?? []).filter(
    (c) => c.is_active
  );

  return (
    <>
      {notice && (
        <Notice
          message={notice}
          onClear={() => setNotice("")}
        />
      )}


      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          {
            label: "Menu items",
            value: items.meta.total,
            note: "Matching current filters",
            icon: <Utensils size={22} strokeWidth={1.9} />,
          },
          {
            label: "Active on this page",
            value: items.data.filter((item) => item.is_active).length,
            note: "Published menu entries",
            icon: <FolderOpen size={22} strokeWidth={1.9} />,
          },
          {
            label: "Available now",
            value: items.data.filter(
              (item) => item.is_active && item.is_available
            ).length,
            note: "Ready to be ordered",
            icon: <Info size={22} strokeWidth={1.9} />,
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


      <Card
        title="Menu Items"
        actions={
          <Button
            onClick={() => setEditing({})}
            disabled={activeCategories.length === 0}
          >
               <span className="inline-flex text-white items-center gap-2">
                  <Plus size={18} />
                  Add item
                </span>
          </Button>
        }
      >
        <div className="mb-5 space-y-3">
          <p className="text-sm text-(--text-secondary)">
            Manage your food and beverage offerings.
          </p>

          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search item name, description or category..."
          />

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <Select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full"
            >
              <option value="">All categories</option>

              {(categories.data ?? []).map((c) => (
                <option key={c.category_id} value={c.category_id}>
                  {c.name}
                </option>
              ))}
            </Select>

            <Select
              value={activeFilter}
              onChange={(e) => setActiveFilter(e.target.value)}
              className="w-full"
            >
              <option value="">All statuses</option>
              <option value="true">Active</option>
              <option value="false">Inactive</option>
            </Select>

            <Select
              value={availableFilter}
              onChange={(e) => setAvailableFilter(e.target.value)}
              className="w-full"
            >
              <option value="">All availability</option>
              <option value="true">Available</option>
              <option value="false">Unavailable</option>
            </Select>

            <Button
              variant="secondary"
              onClick={() => {
                setSearch("");
                setCategoryId("");
                setActiveFilter("");
                setAvailableFilter("");
              }}
            >
              Clear filters
            </Button>
          </div>

          <p className="text-[13px] text-(--text-muted)">
            {items.meta.total} menu items found
          </p>
        </div>

        <ErrorBanner
          message={items.error}
          onRetry={items.reload}
        />

        {items.loading ? (
          <div className="flex min-h-48 items-center justify-center">
            <Spinner label="Loading menu items..." />
          </div>
        ) : (
          <>
            <Table
              columns={columns}
              rows={items.data}
              keyOf={(i) => i.menu_item_id}
              empty="No menu items found. Try changing your search or filters."
            />

            <MenuLoadMore
              list={items}
              label="menu items"
            />
          </>
        )}

        {activeCategories.length === 0 && !categories.loading && (
          <div className="mt-4 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
              !
            </div>

            <div>
              <p className="text-sm font-semibold text-amber-900">
                No active categories available
              </p>
              <p className="mt-1 text-xs leading-5 text-amber-800">
                Add or restore an active category first — every menu item
                must belong to a category.
              </p>
            </div>
          </div>
        )}
      </Card>

      {editing && (
        <ItemForm
          item={editing}
          categories={activeCategories}
          onClose={() => setEditing(null)}
          onSaved={(name, isNew) => {
            setEditing(null);
            setNotice(
              `"${name}" ${isNew ? "added to the menu" : "saved"}.`
            );
            items.reload();
          }}
        />
      )}
    </>
  );
}

function ItemForm({ item, categories, onClose, onSaved }) {
  const isNew = !item.menu_item_id;
  const { run, busy, error } = useMutation();

  const [form, setForm] = useState({
    category_id: item.category_id ?? (categories[0]?.category_id ?? ""),
    name: item.name ?? "",
    description: item.description ?? "",
    price: item.price ?? "",
    is_available: item.is_available ?? true,
  });

  const set = (key) => (e) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(event) {
    event?.preventDefault();

    // price stays a STRING all the way to the server - money never becomes a
    // JavaScript float on the way in.
    const body = {
      category_id: Number(form.category_id),
      name: form.name.trim(),
      description: form.description.trim() || null,
      price: String(form.price).trim(),
      is_available: form.is_available,
    };

    const result = await run((api) =>
      isNew
        ? api.post("/menu/items", body)
        : api.put(`/menu/items/${item.menu_item_id}`, body)
    );

    if (result.ok) onSaved(body.name, isNew);
  }

  const priceOk =
    String(form.price).trim() !== "" && Number(form.price) > 0;

  return (
    <Modal
      open
      title={isNew ? "Add a menu item" : `Edit ${item.name}`}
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
              !form.name.trim() ||
              !form.category_id ||
              !priceOk
            }
          >
            {busy
              ? "Saving..."
              : isNew
                ? "Add item"
                : "Save changes"}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-5">
        <ErrorBanner message={error} />

        {/* Information banner */}
        <div
          className="flex items-start gap-3 rounded-xl border p-4"
          style={{
            borderColor:
              "color-mix(in srgb, var(--hotel-accent) 28%, var(--border))",
            backgroundColor:
              "color-mix(in srgb, var(--hotel-accent) 8%, var(--surface))",
          }}
        >
          <div
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg"
            style={{
              backgroundColor:
                "color-mix(in srgb, var(--hotel-accent) 15%, var(--surface))",
              color: "var(--hotel-primary)",
            }}
          >
            <UtensilsCrossed size={18} />
          </div>

          <div>
            <p className="text-sm font-semibold text-(--text-primary)">
              Item information
            </p>

            <p className="mt-1 text-xs leading-5 text-(--text-secondary)">
              Add item details and pricing for future restaurant orders.
            </p>
          </div>
        </div>

        {/* Form fields */}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Category" required>
            <Select
              value={form.category_id}
              onChange={set("category_id")}
              required
            >
              {categories.map((c) => (
                <option key={c.category_id} value={c.category_id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>

          <Field
            label="Price (₹)"
            required
            error={
              String(form.price).trim() !== "" && !priceOk
                ? "Must be greater than zero."
                : undefined
            }
          >
            <Input
              type="number"
              min="0.01"
              step="0.01"
              value={form.price}
              onChange={set("price")}
              required
              placeholder="120.00"
            />
          </Field>

          <div className="sm:col-span-2">
            <Field label="Item name" required>
              <Input
                value={form.name}
                onChange={set("name")}
                required
                maxLength={100}
                placeholder="Masala Dosa"
              />
            </Field>
          </div>

          <div className="sm:col-span-2">
            <Field label="Description">
              <Textarea
                value={form.description}
                onChange={set("description")}
                rows={3}
                maxLength={1000}
                placeholder="Describe the item, ingredients or serving details..."
              />
            </Field>
          </div>
        </div>

        {/* Availability */}
        <div className="rounded-xl border border-(--border) bg-(--surface) p-4">
          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={form.is_available}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  is_available: e.target.checked,
                }))
              }
              className="mt-0.5 h-4 w-4 rounded border-(--border-strong) text-brand-600 focus:ring-brand-500"
            />

            <span className="min-w-0">
              <span className="block text-sm font-semibold text-(--text-primary)">
                Available to order now
              </span>
              <span className="mt-1 block text-xs leading-5 text-(--text-secondary)">
                Turn this off temporarily if the kitchen cannot prepare this item right now.
              </span>
            </span>
          </label>
        </div>

        {/* Existing order pricing information */}
        {!isNew && (
          <div className="flex items-start gap-3 rounded-xl border border-blue-200/70 bg-blue-50/70 p-4">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-700">
              <Info size={17} />
            </div>

            <p className="text-xs leading-5 text-blue-800">
              Changing the price affects future orders only. Orders already placed keep the price they were charged.
            </p>
          </div>
        )}

        <button
          type="submit"
          className="hidden"
          aria-hidden
        />
      </form>
    </Modal>

  );
}

/* ============================================================ shared */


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
      className="
        scroll-mt-24 flex items-start justify-between gap-3
        rounded-xl border border-emerald-200 bg-emerald-50
        px-4 py-3 text-sm text-emerald-800 shadow-sm
      "
    >
      <div className="flex items-start gap-2">
        <span className="
          mt-0.5 flex h-5 w-5 shrink-0 items-center
          justify-center rounded-full bg-emerald-100
          text-xs font-bold text-emerald-700
        ">
          ✓
        </span>

        <span className="leading-5">{message}</span>
      </div>

      <button
        type="button"
        onClick={onClear}
        className="
          shrink-0 rounded-md p-1 text-emerald-600
          transition hover:bg-emerald-100 hover:text-emerald-900
        "
        aria-label="Dismiss"
      >
        ✕
      </button>
    </div>
  );
}
