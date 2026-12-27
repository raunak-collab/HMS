/**
 * §26 Employees.
 *
 * Management-only staff directory.
 * Salaries remain protected by the existing backend permissions.
 *
 * Listing:
 * - 20 employees per page
 * - Server-side department and search filters
 * - Cached pages and next-page prefetch
 * - Debounced search
 * - Stale-response protection
 *
 * Staff are deactivated, not deleted, when housekeeping history exists.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  Users,
  Plus,
  Search,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
} from "lucide-react";

import { useMutation } from "../hooks/useResource.js";
import { date, money, today } from "../lib/format.js";
import { api, errorMessage } from "../lib/api.js";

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
} from "../components/ui.jsx";

const DEPARTMENTS = [
  "Housekeeping",
  "Reception",
  "Restaurant",
  "Maintenance",
  "Accounts",
  "Management",
];

const EMPLOYEE_PAGE_SIZE = 20;

/**
 * Employee pagination and cache.
 *
 * Cache key includes:
 * - Refresh version
 * - Department
 * - Search
 * - Page
 *
 * Requests are deduplicated and stale responses are ignored.
 */
function usePagedEmployees(department, search = "") {
  const [data, setData] = useState([]);

  const [meta, setMeta] = useState({
    page: 1,
    limit: EMPLOYEE_PAGE_SIZE,
    total: 0,
    pages: 0,
  });

  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const requestId = useRef(0);
  const hasLoaded = useRef(false);

  const pageCache = useRef(new Map());

  const normalizedSearch = search.trim();

  const queryKey = `${refreshKey}::${department}::${normalizedSearch}`;

  const makeParams = useCallback(
    (targetPage) => {
      const params = new URLSearchParams({
        page: String(targetPage),
        limit: String(EMPLOYEE_PAGE_SIZE),
      });

      if (department) {
        params.set("department", department);
      }

      if (normalizedSearch) {
        params.set("search", normalizedSearch);
      }

      return params;
    },
    [department, normalizedSearch],
  );

  // Reset pagination whenever the active filters change.
  useEffect(() => {
    setPage(1);
  }, [queryKey]);

  // Load the currently selected page.
  useEffect(() => {
    let cancelled = false;

    const currentRequest = ++requestId.current;
    const cacheKey = `${queryKey}:${page}`;

    setError("");
    setLoading(!hasLoaded.current);
    setLoadingMore(false);
    setIsUpdating(true);

    const cached = pageCache.current.get(cacheKey);

    if (cached && typeof cached.then !== "function") {
      setData(cached.data);
      setMeta(cached.meta);

      hasLoaded.current = true;
      setLoading(false);
      setIsUpdating(false);

      return () => {
        cancelled = true;
      };
    }

    const timer = setTimeout(async () => {
      try {
        let request = pageCache.current.get(cacheKey);

        if (!request || typeof request.then !== "function") {
          request = api
            .get(`/employees?${makeParams(page)}`)
            .then((response) => {
              const result = {
                data: response.data?.data ?? [],
                meta: response.data?.meta ?? {
                  page,
                  limit: EMPLOYEE_PAGE_SIZE,
                  total: 0,
                  pages: 0,
                },
              };

              pageCache.current.set(cacheKey, result);

              return result;
            });

          pageCache.current.set(cacheKey, request);
        }

        const result = await request;

        if (cancelled || currentRequest !== requestId.current) {
          return;
        }

        setData(result.data);
        setMeta(result.meta);
        hasLoaded.current = true;
      } catch (err) {
        pageCache.current.delete(cacheKey);

        if (!cancelled && currentRequest === requestId.current) {
          setError(errorMessage(err));
        }
      } finally {
        if (!cancelled && currentRequest === requestId.current) {
          setLoading(false);
          setIsUpdating(false);
        }
      }
    }, normalizedSearch ? 350 : 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [queryKey, page, makeParams, normalizedSearch]);

  // Prefetch the next page silently.
  useEffect(() => {
    if (
      !hasLoaded.current ||
      loading ||
      page >= meta.pages
    ) {
      return;
    }

    const nextPage = page + 1;
    const cacheKey = `${queryKey}:${nextPage}`;

    if (pageCache.current.has(cacheKey)) {
      return;
    }

    const currentRequest = requestId.current;

    const request = api
      .get(`/employees?${makeParams(nextPage)}`)
      .then((response) => {
        if (currentRequest !== requestId.current) {
          return null;
        }

        const result = {
          data: response.data?.data ?? [],
          meta: response.data?.meta ?? {
            page: nextPage,
            limit: EMPLOYEE_PAGE_SIZE,
            total: 0,
            pages: 0,
          },
        };

        pageCache.current.set(cacheKey, result);

        return result;
      })
      .catch(() => {
        pageCache.current.delete(cacheKey);
        return null;
      });

    pageCache.current.set(cacheKey, request);
  }, [
    queryKey,
    page,
    meta.pages,
    loading,
    makeParams,
  ]);

  const goToPage = useCallback(
    (nextPage) => {
      if (
        nextPage < 1 ||
        nextPage > meta.pages ||
        nextPage === page
      ) {
        return;
      }

      setPage(nextPage);
    },
    [page, meta.pages],
  );

  const reload = useCallback(() => {
    setRefreshKey((value) => value + 1);
  }, []);

  return {
    data,
    meta,
    page,
    loading,
    loadingMore,
    isUpdating,
    error,
    goToPage,
    reload,
    hasMore: page < meta.pages,
  };
}


export default function Employees() {
  const [department, setDepartment] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [editing, setEditing] = useState(null);

  // Debounce search requests.
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 350);

    return () => clearTimeout(timer);
  }, [search]);

  const staff = usePagedEmployees(department, debouncedSearch);

  const columns = useMemo(
    () => [
      {
        key: "full_name",
        header: "Employee",
        nowrap: true,
        render: (employee) => (
          <div className="flex items-center gap-3.5 py-1">
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border text-base font-bold"
              style={{
                backgroundColor:
                  "color-mix(in srgb, var(--hotel-accent) 13%, var(--surface))",
                color: "var(--hotel-primary)",
                borderColor:
                  "color-mix(in srgb, var(--hotel-accent) 28%, var(--border))",
              }}
            >
              {employee.full_name?.trim()?.charAt(0)?.toUpperCase() || "—"}
            </div>

            <div className="min-w-0">
              <p className="text-[14px] font-semibold text-(--text-primary)">
                {employee.full_name}
              </p>
              <p className="mt-1 text-[12px] font-medium tracking-wide text-(--text-muted)">
                EMP-{String(employee.display_employee_number).padStart(3, "0")}
              </p>
            </div>
          </div>
        ),
      },
      {
        key: "department",
        header: "Department",
        render: (employee) => (
          <span className="text-[13px] font-medium text-(--text-primary)">
            {employee.department}
          </span>
        ),
      },
      {
        key: "role",
        header: "Role",
        render: (employee) => (
          <span className="text-[13px] text-(--text-secondary)">
            {employee.role}
          </span>
        ),
      },
      {
        key: "phone",
        header: "Phone",
        nowrap: true,
        render: (employee) => (
          <span className="text-[13px] text-(--text-secondary)">
            {employee.phone || "—"}
          </span>
        ),
      },
      {
        key: "joining_date",
        header: "Joined",
        nowrap: true,
        render: (employee) => (
          <span className="text-[13px] text-(--text-secondary)">
            {date(employee.joining_date)}
          </span>
        ),
      },
      {
        key: "salary",
        header: "Salary",
        align: "right",
        nowrap: true,
        render: (employee) => (
          <span className="text-[13px] font-semibold tabular-nums text-(--text-primary)">
            {money(employee.salary)}
          </span>
        ),
      },
      {
        key: "status",
        header: "Status",
        nowrap: true,
        render: (employee) => <Badge status={employee.status} />,
      },
      {
        key: "actions",
        header: "",
        align: "right",
        nowrap: true,
        render: (employee) => (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setEditing(employee)}
          >
            Edit
          </Button>
        ),
      },
    ],
    [],
  );

  const total = staff.meta.total;
  const start = total === 0 ? 0 : (staff.page - 1) * staff.meta.limit + 1;
  const end = Math.min(staff.page * staff.meta.limit, total);

  return (
    <div className="employees-page min-w-0 space-y-6 pb-6">

      {/* Premium page heading */}
      <section className="
        relative isolate overflow-hidden rounded-2xl
        border border-(--border) bg-(--surface)
        p-5 shadow-(--shadow-card)
        sm:p-6 lg:p-7
      ">
        <div
          className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full blur-3xl"
          style={{
            background: "var(--hotel-accent)",
            opacity: 0.13,
          }}
        />

        <div
          className="pointer-events-none absolute -bottom-24 right-1/4 h-44 w-44 rounded-full blur-3xl"
          style={{
            background: "var(--hotel-primary)",
            opacity: 0.07,
          }}
        />

        <div className="relative flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
          <div className="flex min-w-0 items-start gap-4">
            <div
              className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border shadow-sm"
              style={{
                background:
                  "linear-gradient(145deg, color-mix(in srgb, var(--hotel-accent) 17%, var(--surface)), color-mix(in srgb, var(--hotel-primary) 7%, var(--surface)))",
                color: "var(--hotel-primary)",
                borderColor:
                  "color-mix(in srgb, var(--hotel-primary) 20%, var(--border))",
              }}
            >
              <Users size={27} strokeWidth={1.8} />
            </div>

            <div className="min-w-0">
              <div className="mb-2 flex items-center gap-2">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ background: "var(--hotel-primary)" }}
                />
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-(--hotel-primary)">
                  Team & Workforce
                </p>
              </div>

              <h1 className="text-2xl font-bold tracking-tight text-(--text-primary) sm:text-[30px]">
                Employees
              </h1>

              <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-(--text-secondary) sm:text-[15px]">
                Manage your staff, departments, roles and employment details
                from one place.
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center">
            <Button onClick={() => setEditing({})}>
              <span className="flex items-center gap-2 text-white">
                <Plus size={19} strokeWidth={2.2} />
                Add employee
              </span>
            </Button>
          </div>
        </div>

        {/* Directory summary */}
        <div className="relative mt-6 grid grid-cols-2 gap-3 border-t border-(--border) pt-5 sm:max-w-md">
          <div className="rounded-xl border border-(--border) bg-(--surface-muted) px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-(--text-muted)">
              Total records
            </p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-(--text-primary)">
              {total.toLocaleString("en-IN")}
            </p>
          </div>

          <div className="rounded-xl border border-(--border) bg-(--surface-muted) px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-(--text-muted)">
              Current page
            </p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-(--text-primary)">
              {staff.page}
              <span className="ml-1 text-sm font-medium text-(--text-muted)">
                / {staff.meta.pages}
              </span>
            </p>
          </div>
        </div>
      </section>

      {/* Staff directory */}
      <section className="hms-card min-w-0 overflow-hidden">

        {/* Directory header */}
        <div className="flex flex-col gap-4 border-b border-(--border) p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
              style={{
                backgroundColor:
                  "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
                color: "var(--hotel-primary)",
                borderColor:
                  "color-mix(in srgb, var(--hotel-primary) 17%, var(--border))",
              }}
            >
              <Users size={21} strokeWidth={1.8} />
            </div>

            <div>
              <h2 className="text-[16px] font-bold text-(--text-primary)">
                Staff directory
              </h2>
              <p className="mt-0.5 text-[12px] text-(--text-muted)">
                View and manage your hotel workforce
              </p>
            </div>
          </div>

          <div className="w-full sm:w-56">
            <Select
              value={department}
              onChange={(event) => setDepartment(event.target.value)}
              className="w-full"
              aria-label="Filter employees by department"
            >
              <option value="">Every department</option>
              {DEPARTMENTS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="space-y-4 p-4 sm:p-5">

          {/* Search and controls */}
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <p className="text-[14px] font-semibold text-(--text-primary)">
                {department
                  ? `Employees in ${department}`
                  : "All employees across departments"}
              </p>
              <p className="mt-1 text-[12px] text-(--text-muted)">
                {total.toLocaleString("en-IN")} matching employee records
              </p>
            </div>

            <div className="flex w-full flex-col gap-2 sm:w-auto sm:shrink-0">
              <div className="flex w-full items-center gap-2">
                <div className="relative min-w-0 flex-1 sm:w-80 sm:flex-none">
                  <Search
                    size={18}
                    strokeWidth={1.9}
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-(--text-muted)"
                  />

                  <Input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search name, phone or role..."
                    aria-label="Search employees"
                    className="w-full pl-10"
                  />
                </div>

                <button
                  type="button"
                  onClick={staff.reload}
                  disabled={staff.isUpdating}
                  title="Refresh employee records"
                  aria-label="Refresh employee records"
                  className="
                    h-10 w-10 shrink-0 rounded-xl border
                    border-(--border) bg-(--surface-raised)
                    text-(--text-secondary) transition-all
                    hover:border-(--hotel-primary)
                    hover:bg-(--surface-muted)
                    hover:text-(--hotel-primary)
                    disabled:cursor-not-allowed disabled:opacity-50
                  "
                >
                  <RefreshCw
                    size={18}
                    strokeWidth={1.9}
                    className={staff.isUpdating ? "mx-auto animate-spin" : "mx-auto"}
                  />
                </button>
              </div>

              {(department || search) && (
                <button
                  type="button"
                  onClick={() => {
                    setDepartment("");
                    setSearch("");
                    setDebouncedSearch("");
                  }}
                  className="self-start text-[12px] font-semibold text-(--hotel-primary) transition-opacity hover:opacity-70"
                >
                  Clear filters
                </button>
              )}
            </div>
          </div>

          {/* Updating indicator */}
          {staff.isUpdating && !staff.loading && (
            <div className="flex items-center gap-2 rounded-xl border border-(--border) bg-(--surface-muted) px-3.5 py-2.5 text-[12px] text-(--text-secondary)">
              <LoaderCircle
                size={16}
                className="animate-spin text-(--hotel-primary)"
              />
              Updating employee records...
            </div>
          )}

          <ErrorBanner
            message={staff.error}
            onRetry={staff.reload}
          />

          {/* Employee table */}
          {staff.loading && staff.data.length === 0 ? (
            <div className="flex min-h-52 items-center justify-center rounded-xl border border-(--border) bg-(--surface-muted)">
              <Spinner label="Loading employees..." />
            </div>
          ) : staff.error && staff.data.length === 0 ? null : (
            <>
              <div className="min-w-0 overflow-hidden rounded-xl border border-(--border)">
                <Table
                  columns={columns}
                  rows={staff.data}
                  keyOf={(employee) => employee.employee_id}
                  empty={
                    search
                      ? "No employees match your search."
                      : department
                        ? `Nobody in ${department}.`
                        : "No employees yet."
                  }
                />
              </div>

              {/* Pagination */}
              {total > 0 && (
                <div className="flex flex-col gap-3 border-t border-(--border) pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-[13px] text-(--text-secondary)">
                    Showing{" "}
                    <span className="font-bold tabular-nums text-(--text-primary)">
                      {start}–{end}
                    </span>{" "}
                    of{" "}
                    <span className="font-bold tabular-nums text-(--text-primary)">
                      {total.toLocaleString("en-IN")}
                    </span>{" "}
                    employees
                  </p>

                  <div className="flex items-center justify-between gap-3 sm:justify-end">
                    <span className="text-[12px] font-medium text-(--text-muted)">
                      Page {staff.page} of {staff.meta.pages}
                    </span>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => staff.goToPage(staff.page - 1)}
                        disabled={staff.page <= 1 || staff.isUpdating}
                        className="
                          inline-flex h-9 items-center justify-center
                          gap-1.5 rounded-lg border border-(--border)
                          bg-(--surface-raised) px-3
                          text-[12px] font-semibold text-(--text-secondary)
                          transition-all hover:border-(--hotel-primary)
                          hover:text-(--hotel-primary)
                          disabled:cursor-not-allowed disabled:opacity-40
                        "
                      >
                        <ChevronLeft size={16} />
                        Previous
                      </button>

                      <button
                        type="button"
                        onClick={() => staff.goToPage(staff.page + 1)}
                        disabled={
                          staff.page >= staff.meta.pages ||
                          staff.isUpdating
                        }
                        className="
                          inline-flex h-9 items-center justify-center
                          gap-1.5 rounded-lg border border-(--border)
                          bg-(--surface-raised) px-3
                          text-[12px] font-semibold text-(--text-secondary)
                          transition-all hover:border-(--hotel-primary)
                          hover:text-(--hotel-primary)
                          disabled:cursor-not-allowed disabled:opacity-40
                        "
                      >
                        Next
                        <ChevronRight size={16} />
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* Employee form */}
      {editing && (
        <EmployeeForm
          employee={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            staff.reload();
          }}
        />
      )}
    </div>
  );
}

function EmployeeForm({ employee, onClose, onSaved }) {
  const isNew = !employee.employee_id;
  const { run, busy, error } = useMutation();

  const [form, setForm] = useState({
    full_name: employee.full_name ?? "",
    phone: employee.phone ?? "",
    department: employee.department ?? DEPARTMENTS[0],
    role: employee.role ?? "",
    joining_date: (employee.joining_date ?? today()).slice(0, 10),
    salary: employee.salary ?? "",
    status: employee.status ?? "Active",
  });

  const set = (key) => (event) =>
    setForm((current) => ({
      ...current,
      [key]: event.target.value,
    }));

  async function submit(event) {
    event?.preventDefault();

    const body = { ...form };

    if (body.salary === "") {
      delete body.salary;
    }

    const result = await run((client) =>
      isNew
        ? client.post("/employees", body)
        : client.put(`/employees/${employee.employee_id}`, body),
    );

    if (result.ok) {
      onSaved();
    }
  }

  return (
    <Modal
      open
      title={isNew ? "Add an employee" : `Edit ${form.full_name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy}>
            {busy ? "Saving..." : "Save employee"}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-5">

        <ErrorBanner message={error} />

        {/* Form introduction */}
        <div
          className="relative overflow-hidden rounded-xl border p-4"
          style={{
            borderColor:
              "color-mix(in srgb, var(--hotel-primary) 20%, var(--border))",
            background:
              "linear-gradient(120deg, color-mix(in srgb, var(--hotel-primary) 9%, var(--surface)), color-mix(in srgb, var(--hotel-accent) 5%, var(--surface)))",
          }}
        >
          <div className="flex items-center gap-3">
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border"
              style={{
                backgroundColor: "var(--surface-raised)",
                color: "var(--hotel-primary)",
                borderColor: "var(--border)",
              }}
            >
              <Users size={22} strokeWidth={1.9} />
            </div>

            <div className="min-w-0">
              <p className="text-[14px] font-bold text-(--text-primary)">
                {isNew ? "New employee details" : "Employee information"}
              </p>
              <p className="mt-0.5 text-[12px] text-(--text-secondary)">
                {isNew
                  ? "Add a new member to your hotel workforce."
                  : "Update employee details and employment status."}
              </p>
            </div>
          </div>
        </div>

        {/* Employee fields */}
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <span
              className="h-5 w-1 rounded-full"
              style={{ background: "var(--hotel-primary)" }}
            />
            <h3 className="text-[14px] font-bold text-(--text-primary)">
              Personal & employment details
            </h3>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" required>
              <Input
                value={form.full_name}
                onChange={set("full_name")}
                required
                maxLength={100}
                placeholder="Enter full name"
              />
            </Field>

            <Field label="Phone" required>
              <Input
                value={form.phone}
                onChange={set("phone")}
                required
                placeholder="Enter phone number"
              />
            </Field>

            <Field label="Department" required>
              <Select
                value={form.department}
                onChange={set("department")}
                required
              >
                {DEPARTMENTS.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Role" required hint="Cleaner, Front Desk, Chef...">
              <Input
                value={form.role}
                onChange={set("role")}
                required
                maxLength={50}
                placeholder="Enter job role"
              />
            </Field>

            <Field label="Joining date" required>
              <Input
                type="date"
                value={form.joining_date}
                onChange={set("joining_date")}
                required
              />
            </Field>

            <Field label="Salary" hint="Leave blank if not applicable.">
              <Input
                type="number"
                min="0"
                step="0.01"
                value={form.salary}
                onChange={set("salary")}
                placeholder="Enter salary"
              />
            </Field>

            {!isNew && (
              <div className="sm:col-span-2">
                <Field
                  label="Employment status"
                  hint="Staff who leave are set Inactive, never deleted. Their work history remains available."
                >
                  <Select
                    value={form.status}
                    onChange={set("status")}
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </Select>
                </Field>
              </div>
            )}
          </div>
        </div>

        {/* Deactivation information */}
        {!isNew && (
          <div
            className="flex items-start gap-3 rounded-xl border p-4"
            style={{
              borderColor: "color-mix(in srgb, #d97706 28%, var(--border))",
              background: "color-mix(in srgb, #d97706 9%, var(--surface))",
            }}
          >
            <div
              className="mt-0.5 shrink-0"
              style={{ color: "#d97706" }}
            >
              <RefreshCw size={19} />
            </div>

            <div>
              <p className="text-[13px] font-semibold text-(--text-primary)">
                Employee record protection
              </p>
              <p className="mt-1 text-[13px] leading-relaxed text-(--text-secondary)">
                Employees should not be deleted. Set their status to Inactive
                when they leave. Their previous work records will remain
                available.
              </p>
            </div>
          </div>
        )}

        <button type="submit" className="hidden" aria-hidden="true" />
      </form>
    </Modal>
  );
}