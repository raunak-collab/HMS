import { useMemo, useState, useEffect, useRef } from "react";
import {
    Plus,
    Search,
    RefreshCw,
    BedDouble,
    Utensils,
    CalendarDays,
    Pencil,
    Power,
    IndianRupee,
    Clock3,
    ShieldCheck,
    Sparkles,
    X,
    Save,
    ChevronDown,
} from "lucide-react";

import { useResource, useMutation } from "../hooks/useResource.js";

import {
    Badge,
    Button,
    Card,
    Field,
    Input,
    Select,
    Modal,
    EmptyState,
} from "../components/ui.jsx";

import ErrorBanner from "../components/ErrorBanner.jsx";
import Spinner from "../components/Spinner.jsx";

const ROOM_TYPES = ["Standard", "Deluxe", "Suite"];

const MEAL_PLANS = [
    ["RoomOnly", "Room only"],
    ["Breakfast", "Breakfast included"],
    ["HalfBoard", "Half board"],
    ["FullBoard", "Full board"],
    ["AllInclusive", "All inclusive"],
];

const CANCELLATION_TYPES = [
    ["Flexible", "Flexible"],
    ["Moderate", "Moderate"],
    ["Strict", "Strict"],
    ["NonRefundable", "Non-refundable"],
];

const PAGE_SIZE = 20;

const EMPTY_FORM = {
    name: "",
    code: "",
    room_type: "Standard",
    description: "",
    meal_plan: "RoomOnly",
    cancellation_type: "Flexible",
    cancellation_hours: "24",
    base_rate: "",
    min_stay: "1",
    max_stay: "",
};

function money(value) {
    return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: 2,
    }).format(Number(value || 0));
}

function formatDate(value) {
    if (!value) return "—";

    return new Date(`${String(value).slice(0, 10)}T00:00:00`)
        .toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric",
        });
}

function getMonthRange() {
    const now = new Date();

    const first = new Date(now.getFullYear(), now.getMonth(), 1);
    const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);

    const toInput = (date) => {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, "0");
        const day = String(date.getDate()).padStart(2, "0");

        return `${year}-${month}-${day}`;
    };

    return {
        from: toInput(first),
        to: toInput(last),
    };
}

function mealLabel(value) {
    return MEAL_PLANS.find(([key]) => key === value)?.[1] || value;
}

function cancellationLabel(value) {
    return (
        CANCELLATION_TYPES.find(([key]) => key === value)?.[1] || value
    );
}

export default function RatePlans() {
    const [search, setSearch] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");

    const [roomFilter, setRoomFilter] = useState("All");
    const [statusFilter, setStatusFilter] = useState("All");

    const [page, setPage] = useState(1);
    const [loadedPlans, setLoadedPlans] = useState([]);

    const [editing, setEditing] = useState(null);
    const [seasonalPlan, setSeasonalPlan] = useState(null);
    const [notice, setNotice] = useState("");

    const lastAppliedKey = useRef("");

    // Search debounce
    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(search.trim());
        }, 350);

        return () => clearTimeout(timer);
    }, [search]);

    // Reset pagination when search changes
    useEffect(() => {
        setPage(1);
        lastAppliedKey.current = "";
    }, [debouncedSearch]);

    const query = useMemo(() => {
        const params = new URLSearchParams();

        params.set("page", String(page));
        params.set("limit", String(PAGE_SIZE));

        if (debouncedSearch) {
            params.set("search", debouncedSearch);
        }

        if (roomFilter !== "All") {
            params.set("room_type", roomFilter);
        }

        if (statusFilter !== "All") {
            params.set(
                "is_active",
                statusFilter === "Active" ? "true" : "false"
            );
        }

        return params.toString();
    }, [page, debouncedSearch, roomFilter, statusFilter]);

    const requestPath = `/rate-plans?${query}`;

    const plans = useResource(requestPath, {
        initial: null,
    });

    const { run, busy, error } = useMutation();

    const response =
        plans.data && !Array.isArray(plans.data)
            ? plans.data
            : null;

    const pageRows = Array.isArray(response?.data)
        ? response.data
        : [];

    const meta = response?.meta || {
        page,
        limit: PAGE_SIZE,
        total: 0,
        pages: 0,
    };

    const summary = response?.summary || {
        total: 0,
        active: 0,
        inactive: 0,
    };

    // Apply each successfully loaded page only once.
    useEffect(() => {
        if (plans.loading || plans.error || !response) return;

        if (lastAppliedKey.current === requestPath) return;

        lastAppliedKey.current = requestPath;

        setLoadedPlans((current) => {
            if (page === 1) {
                return pageRows;
            }

            const existingIds = new Set(
                current.map((item) => item.rate_plan_id)
            );

            const newRows = pageRows.filter(
                (item) => !existingIds.has(item.rate_plan_id)
            );

            return [...current, ...newRows];
        });
    }, [
        plans.data,
        plans.loading,
        plans.error,
        response,
        requestPath,
        page,
    ]);

    const initialLoading = plans.loading && loadedPlans.length === 0;
    const isUpdating = plans.loading && loadedPlans.length > 0;

    const hasMore = page < Number(meta.pages || 0);

    function changeRoomFilter(value) {
        setRoomFilter(value);
        setPage(1);
        setLoadedPlans([]);
        lastAppliedKey.current = "";
    }

    function changeStatusFilter(value) {
        setStatusFilter(value);
        setPage(1);
        setLoadedPlans([]);
        lastAppliedKey.current = "";
    }

    function refreshPlans() {
        lastAppliedKey.current = "";
        plans.reload();
    }

    function loadMore() {
        if (!hasMore || plans.loading) return;

        setPage((current) => current + 1);
    }

    async function toggleStatus(plan) {
        const result = await run((client) =>
            client.put(`/rate-plans/${plan.rate_plan_id}`, {
                is_active: !plan.is_active,
            })
        );

        if (result.ok) {
            setNotice(
                `${plan.name} ${plan.is_active ? "deactivated" : "activated"}.`
            );

            setPage(1);
            setLoadedPlans([]);
            lastAppliedKey.current = "";

            plans.reload();
        }
    }

    function handleSaved(message) {
        setEditing(null);
        setNotice(message);

        setPage(1);
        setLoadedPlans([]);
        lastAppliedKey.current = "";

        plans.reload();
    }

    return (
        <div className="rate-plans-page mx-auto max-w-7xl space-y-6">

            {/* Page heading */}
            <section className="rate-plans-hero relative overflow-hidden rounded-2xl border border-(--border) bg-(--surface) p-6 shadow-(--shadow-card) sm:p-8">
                <div
                    className="pointer-events-none absolute -right-12 -top-20 h-64 w-64 rounded-full blur-3xl"
                    style={{
                        background: "var(--hotel-accent)",
                        opacity: 0.14,
                    }}
                />

                <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
                    <div className="flex items-start gap-4">
                        <div
                            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl"
                            style={{
                                background:
                                    "color-mix(in srgb, var(--hotel-accent) 14%, var(--surface))",
                                color: "var(--hotel-primary)",
                            }}
                        >
                            <IndianRupee size={26} />
                        </div>

                        <div>
                            <p className="text-xs font-semibold uppercase tracking-[0.15em] text-(--hotel-primary)!">
                                Revenue configuration
                            </p>

                            <h1 className="mt-1 text-2xl font-bold tracking-tight text-(--text-primary) sm:text-3xl">
                                Rate Plans
                            </h1>

                            <p className="mt-2 max-w-xl text-sm leading-6 text-(--text-secondary)">
                                Manage room pricing, meal inclusions, cancellation
                                rules and seasonal rates from one place.
                            </p>
                        </div>
                    </div>

                    <Button
                        onClick={() => setEditing({})}
                        className="w-full text-white sm:w-auto"
                    >
                        <Plus size={17} />
                        Create rate plan
                    </Button>
                </div>
            </section>

            {/* Feedback */}
            {notice && (
                <div
                    role="status"
                    className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
                >
                    <span>{notice}</span>

                    <button
                        type="button"
                        onClick={() => setNotice("")}
                        aria-label="Dismiss notification"
                    >
                        <X size={16} />
                    </button>
                </div>
            )}

            <ErrorBanner message={error} />

            {/* Summary */}
            <div className="grid gap-4 sm:grid-cols-3">
                <SummaryCard
                    label="Total rate plans"
                    value={summary.total}
                    icon={IndianRupee}
                    description="Matching configured plans"
                />

                <SummaryCard
                    label="Active plans"
                    value={summary.active}
                    icon={ShieldCheck}
                    description="Available for selection"
                    tone="green"
                />

                <SummaryCard
                    label="Inactive plans"
                    value={summary.inactive}
                    icon={Power}
                    description="Currently disabled"
                    tone="slate"
                />
            </div>

            {/* Listing */}
            <Card
                title="Your rate plans"
                actions={
                    <Button
                        variant="secondary"
                        size="sm"
                        onClick={refreshPlans}
                        disabled={plans.loading}
                    >
                        <RefreshCw
                            size={14}
                            className={plans.loading ? "animate-spin" : ""}
                        />
                        {isUpdating ? "Refreshing..." : "Refresh"}
                    </Button>
                }
            >
                <div className="space-y-5">

                    {/* Filters */}
                    <div className="rate-plans-filters grid gap-3 md:grid-cols-[minmax(220px,1fr)_180px_160px]">
                        <div className="relative">
                            <Search
                                size={16}
                                className="absolute left-3 top-1/2 -translate-y-1/2 text-(--text-muted)"
                            />

                            <Input
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                                placeholder="Search plan name or code..."
                                className="pl-9"
                            />
                        </div>

                        <Select
                            value={roomFilter}
                            onChange={(event) =>
                                changeRoomFilter(event.target.value)
                            }
                        >
                            <option value="All">All room types</option>

                            {ROOM_TYPES.map((type) => (
                                <option key={type} value={type}>
                                    {type}
                                </option>
                            ))}
                        </Select>

                        <Select
                            value={statusFilter}
                            onChange={(event) =>
                                changeStatusFilter(event.target.value)
                            }
                        >
                            <option value="All">All statuses</option>
                            <option value="Active">Active</option>
                            <option value="Inactive">Inactive</option>
                        </Select>
                    </div>

                    {initialLoading ? (
                        <div className="flex min-h-64 items-center justify-center">
                            <Spinner label="Loading rate plans..." />
                        </div>
                    ) : (
                        <>
                            {isUpdating && (
                                <div className="flex items-center gap-2 text-xs text-(--text-secondary)">
                                    <RefreshCw
                                        size={13}
                                        className="animate-spin text-(--hotel-primary)"
                                    />
                                    Updating rate plans...
                                </div>
                            )}

                            {plans.error && (
                                <ErrorBanner
                                    message={plans.error}
                                    onRetry={refreshPlans}
                                />
                            )}

                            {loadedPlans.length === 0 && !plans.loading ? (
                                <EmptyState
                                    message={
                                        meta.total > 0
                                            ? "No rate plans are available on this page."
                                            : "No rate plans match your search or filters."
                                    }
                                >
                                    {meta.total === 0 && (
                                        <Button
                                            onClick={() => setEditing({})}
                                            size="sm"
                                        >
                                            <Plus size={14} />
                                            Create first rate plan
                                        </Button>
                                    )}
                                </EmptyState>
                            ) : (
                                <>
                                    <div className="rate-plans-grid grid gap-5 md:grid-cols-2 xl:grid-cols-3">
                                        {loadedPlans.map((plan) => (
                                            <RatePlanCard
                                                key={plan.rate_plan_id}
                                                plan={plan}
                                                onEdit={() => setEditing(plan)}
                                                onToggle={() => toggleStatus(plan)}
                                                onSeasonal={() => setSeasonalPlan(plan)}
                                            />
                                        ))}
                                    </div>

                                    {/* Pagination */}
                                    <div className="flex flex-col items-center justify-between gap-3 border-t border-(--border) pt-5 sm:flex-row">
                                        <p className="text-xs text-(--text-muted)">
                                            Showing{" "}
                                            <strong className="text-(--text-primary)">
                                                {loadedPlans.length}
                                            </strong>{" "}
                                            of{" "}
                                            <strong className="text-(--text-primary)">
                                                {meta.total}
                                            </strong>{" "}
                                            rate plans
                                        </p>

                                        {hasMore && (
                                            <Button
                                                variant="secondary"
                                                onClick={loadMore}
                                                disabled={plans.loading}
                                            >
                                                {plans.loading ? (
                                                    <>
                                                        <RefreshCw
                                                            size={15}
                                                            className="animate-spin"
                                                        />
                                                        Loading...
                                                    </>
                                                ) : (
                                                    <>
                                                        <ChevronDown size={15} />
                                                        Load more plans
                                                    </>
                                                )}
                                            </Button>
                                        )}

                                        {!hasMore && meta.total > 0 && (
                                            <span className="text-xs text-(--text-muted)">
                                                All rate plans loaded
                                            </span>
                                        )}
                                    </div>
                                </>
                            )}
                        </>
                    )}
                </div>
            </Card>

            {/* Create / Edit */}
            {editing && (
                <RatePlanForm
                    plan={editing}
                    onClose={() => setEditing(null)}
                    onSaved={handleSaved}
                />
            )}

            {/* Seasonal rates */}
            {seasonalPlan && (
                <SeasonalRateModal
                    plan={seasonalPlan}
                    onClose={() => setSeasonalPlan(null)}
                    onSaved={() => {
                        setSeasonalPlan(null);
                        setNotice("Seasonal rates saved successfully.");
                    }}
                />
            )}
        </div>
    );
}

function SummaryCard({
    label,
    value,
    icon: Icon,
    description,
    tone = "brand",
}) {
    const colors = {
        brand: {
            background:
                "color-mix(in srgb, var(--hotel-accent) 13%, var(--surface))",
            color: "var(--hotel-primary)",
        },
        green: {
            background: "rgb(16 185 129 / 0.10)",
            color: "rgb(5 150 105)",
        },
        slate: {
            background: "var(--surface-muted)",
            color: "var(--text-secondary)",
        },
    };

    return (
        <div className="rate-plans-summary-card rounded-2xl border border-(--border) bg-(--surface) p-5 shadow-(--shadow-card)">
            <div className="flex items-start justify-between">
                <div>
                    <p className="text-sm font-medium text-(--text-secondary)">
                        {label}
                    </p>

                    <p className="mt-2 text-3xl font-bold tabular-nums text-(--text-primary)">
                        {value}
                    </p>
                </div>

                <span
                    className="flex h-11 w-11 items-center justify-center rounded-xl"
                    style={colors[tone]}
                >
                    <Icon size={23} />
                </span>
            </div>

            <p className="mt-3 text-[13px] text-(--text-muted)">
                {description}
            </p>
        </div>
    );
}

function RatePlanCard({ plan, onEdit, onToggle, onSeasonal }) {
    return (
        <article className="rate-plan-card group relative overflow-hidden rounded-2xl border border-(--border) bg-(--surface) transition-all duration-200 hover:-translate-y-0.5 hover:shadow-(--shadow-card)">
            <div
                className="h-1 w-full"
                style={{
                    background: plan.is_active
                        ? "var(--hotel-primary)"
                        : "var(--border)",
                }}
            />

            <div className="space-y-4 p-5">
                <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-lg bg-(--surface-muted) px-2 py-1 text-xs font-bold tracking-wider text-(--text-secondary)">
                                {plan.code}
                            </span>

                            <Badge
                                status={plan.is_active ? "Active" : "Inactive"}
                                tone={plan.is_active ? "green" : "slate"}
                            />
                        </div>

                        <h3 className="mt-3 truncate text-base font-bold text-(--text-primary)">
                            {plan.name}
                        </h3>

                        <p className="mt-1 text-xs text-(--text-muted)">
                            {plan.description || "No description provided"}
                        </p>
                    </div>

                    <div
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                        style={{
                            background:
                                "color-mix(in srgb, var(--hotel-accent) 13%, var(--surface))",
                            color: "var(--hotel-primary)",
                        }}
                    >
                        <BedDouble size={19} />
                    </div>
                </div>

                <div className="rate-plan-price rounded-xl border border-(--border) bg-(--surface-muted)/60 p-4">
                    <p className="text-xs font-medium text-(--text-secondary)">
                        Base price per night
                    </p>

                    <p className="mt-1 text-2xl font-bold tabular-nums text-(--text-primary)">
                        {money(plan.base_rate)}
                    </p>

                    <p className="mt-1 text-xs text-(--text-muted)">
                        Before applicable taxes and additional charges
                    </p>
                </div>

                <div className="grid grid-cols-2 gap-3">
                    <InfoItem
                        icon={BedDouble}
                        label="Room type"
                        value={plan.room_type}
                    />

                    <InfoItem
                        icon={Utensils}
                        label="Meal plan"
                        value={mealLabel(plan.meal_plan)}
                    />

                    <InfoItem
                        icon={ShieldCheck}
                        label="Cancellation"
                        value={cancellationLabel(plan.cancellation_type)}
                    />

                    <InfoItem
                        icon={Clock3}
                        label="Minimum stay"
                        value={`${plan.min_stay} night${Number(plan.min_stay) === 1 ? "" : "s"}`}
                    />
                </div>

                {plan.max_stay && (
                    <p className="text-xs text-(--text-muted)">
                        Maximum stay: {plan.max_stay} nights
                    </p>
                )}

                <div className="flex flex-wrap gap-2 border-t border-(--border) pt-4">
                    <Button
                        variant="secondary"
                        size="sm"
                        onClick={onEdit}
                        className="flex-1"
                    >
                        <Pencil size={14} />
                        Edit
                    </Button>

                    <Button
                        variant="secondary"
                        size="sm"
                        onClick={onSeasonal}
                        className="flex-1"
                    >
                        <CalendarDays size={14} />
                        Seasonal rates
                    </Button>

                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={onToggle}
                        className="px-2"
                        title={plan.is_active ? "Deactivate plan" : "Activate plan"}
                    >
                        <Power
                            size={16}
                            className={
                                plan.is_active
                                    ? "text-amber-600"
                                    : "text-emerald-600"
                            }
                        />
                    </Button>
                </div>
            </div>
        </article>
    );
}

function InfoItem({ icon: Icon, label, value }) {
    return (
        <div className="rate-plan-info min-w-0">
            <div className="flex items-center gap-1.5 text-(--text-muted)">
                <Icon size={12} />

                <span className="text-[11px] font-semibold uppercase tracking-wide">
                    {label}
                </span>
            </div>

            <p className="mt-1 truncate text-xs font-semibold text-(--text-primary)">
                {value}
            </p>
        </div>
    );
}

function RatePlanForm({ plan, onClose, onSaved }) {
    const isEdit = Boolean(plan.rate_plan_id);
    const { run, busy, error } = useMutation();

    const [form, setForm] = useState(() => ({
        ...EMPTY_FORM,
        ...(isEdit
            ? {
                name: plan.name ?? "",
                code: plan.code ?? "",
                room_type: plan.room_type ?? "Standard",
                description: plan.description ?? "",
                meal_plan: plan.meal_plan ?? "RoomOnly",
                cancellation_type: plan.cancellation_type ?? "Flexible",
                cancellation_hours: String(plan.cancellation_hours ?? 24),
                base_rate: String(plan.base_rate ?? ""),
                min_stay: String(plan.min_stay ?? 1),
                max_stay:
                    plan.max_stay === null || plan.max_stay === undefined
                        ? ""
                        : String(plan.max_stay),
            }
            : {}),
    }));

    function change(event) {
        const { name, value } = event.target;

        setForm((current) => ({
            ...current,
            [name]: value,
        }));
    }

    async function submit(event) {
        event.preventDefault();

        const payload = {
            name: form.name.trim(),
            code: form.code.trim().toUpperCase(),
            room_type: form.room_type,
            description: form.description.trim() || null,
            meal_plan: form.meal_plan,
            cancellation_type: form.cancellation_type,
            cancellation_hours: Number(form.cancellation_hours),
            base_rate: form.base_rate,
            min_stay: Number(form.min_stay),
            max_stay: form.max_stay === "" ? null : Number(form.max_stay),
        };

        const result = await run((client) =>
            isEdit
                ? client.put(`/rate-plans/${plan.rate_plan_id}`, payload)
                : client.post("/rate-plans", payload)
        );

        if (result.ok) {
            onSaved(
                isEdit
                    ? "Rate plan updated successfully."
                    : "Rate plan created successfully."
            );
        }
    }

    return (
        <Modal
            open
            wide
            title={isEdit ? "Edit rate plan" : "Create rate plan"}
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
                        <Save size={15} />
                        {busy
                            ? "Saving..."
                            : isEdit
                                ? "Save changes"
                                : "Create rate plan"}
                    </Button>
                </>
            }
        >
            <form onSubmit={submit} className="space-y-5">
                <ErrorBanner message={error} />

                <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Rate plan name" required>
                        <Input
                            name="name"
                            value={form.name}
                            onChange={change}
                            placeholder="Deluxe Breakfast Flexible"
                            maxLength={80}
                            required
                        />
                    </Field>

                    <Field
                        label="Plan code"
                        required
                        hint="Unique code for this hotel, e.g. DLX-BF-FLEX"
                    >
                        <Input
                            name="code"
                            value={form.code}
                            onChange={change}
                            placeholder="DLX-BF-FLEX"
                            maxLength={30}
                            required
                            disabled={isEdit}
                        />
                    </Field>

                    <Field label="Room type" required>
                        <Select
                            name="room_type"
                            value={form.room_type}
                            onChange={change}
                        >
                            {ROOM_TYPES.map((type) => (
                                <option key={type} value={type}>
                                    {type}
                                </option>
                            ))}
                        </Select>
                    </Field>

                    <Field label="Meal plan" required>
                        <Select
                            name="meal_plan"
                            value={form.meal_plan}
                            onChange={change}
                        >
                            {MEAL_PLANS.map(([value, label]) => (
                                <option key={value} value={value}>
                                    {label}
                                </option>
                            ))}
                        </Select>
                    </Field>

                    <Field label="Base rate per night (₹)" required>
                        <Input
                            name="base_rate"
                            type="number"
                            min="0.01"
                            step="0.01"
                            value={form.base_rate}
                            onChange={change}
                            placeholder="3500.00"
                            required
                        />
                    </Field>

                    <Field label="Cancellation policy" required>
                        <Select
                            name="cancellation_type"
                            value={form.cancellation_type}
                            onChange={change}
                        >
                            {CANCELLATION_TYPES.map(([value, label]) => (
                                <option key={value} value={value}>
                                    {label}
                                </option>
                            ))}
                        </Select>
                    </Field>

                    <Field
                        label="Cancellation deadline (hours)"
                        hint="How many hours before check-in cancellation is allowed."
                    >
                        <Input
                            name="cancellation_hours"
                            type="number"
                            min="0"
                            max="720"
                            value={form.cancellation_hours}
                            onChange={change}
                        />
                    </Field>

                    <Field label="Minimum stay (nights)" required>
                        <Input
                            name="min_stay"
                            type="number"
                            min="1"
                            max="365"
                            value={form.min_stay}
                            onChange={change}
                            required
                        />
                    </Field>

                    <Field
                        label="Maximum stay (nights)"
                        hint="Leave empty for no maximum."
                    >
                        <Input
                            name="max_stay"
                            type="number"
                            min="1"
                            max="365"
                            value={form.max_stay}
                            onChange={change}
                            placeholder="No limit"
                        />
                    </Field>
                </div>

                <Field label="Description">
                    <textarea
                        name="description"
                        value={form.description}
                        onChange={change}
                        rows={3}
                        maxLength={1000}
                        placeholder="Describe inclusions, benefits and conditions..."
                        className="w-full rounded-xl border border-(--border) bg-(--surface) px-3.5 py-3 text-sm text-(--text-primary) outline-none transition focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10"
                    />
                </Field>

                <div className="rounded-xl border border-(--border) bg-(--surface-muted) p-3 text-[13px] leading-5 text-(--text-secondary)">
                    <Sparkles
                        size={14}
                        className="mb-1 inline text-(--hotel-primary)"
                    />
                    {" "}The base rate is the default nightly price. Seasonal rates
                    can override it for selected dates.
                </div>

                <button type="submit" className="hidden" />
            </form>
        </Modal>
    );
}

function SeasonalRateModal({ plan, onClose, onSaved }) {
    const initialRange = useMemo(() => getMonthRange(), []);

    const [from, setFrom] = useState(initialRange.from);
    const [to, setTo] = useState(initialRange.to);
    const [rows, setRows] = useState([]);
    const [newDate, setNewDate] = useState(initialRange.from);
    const [newRate, setNewRate] = useState(String(plan.base_rate ?? ""));
    const [notice, setNotice] = useState("");
    const [loadedPath, setLoadedPath] = useState("");

    const path =
        `/rate-plans/${plan.rate_plan_id}/daily-rates` +
        `?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;

    const dailyRates = useResource(path, { initial: [] });
    const { run, busy, error } = useMutation();

    const isRangeLoading =
        dailyRates.loading || loadedPath !== path;

    // Load each date range once.
    useEffect(() => {
        if (dailyRates.loading || dailyRates.error) return;

        if (Array.isArray(dailyRates.data)) {
            setRows(
                dailyRates.data.map((item) => ({
                    stay_date: String(item.stay_date).slice(0, 10),
                    rate: String(item.rate),
                }))
            );

            setLoadedPath(path);
        }
    }, [
        dailyRates.data,
        dailyRates.loading,
        dailyRates.error,
        path,
    ]);

    function updateRow(index, field, value) {
        setRows((current) =>
            current.map((row, i) =>
                i === index
                    ? { ...row, [field]: value }
                    : row
            )
        );
    }

    function addDate() {
        if (!newDate || !newRate || Number(newRate) <= 0) return;

        setRows((current) => {
            const existing = current.findIndex(
                (row) => row.stay_date === newDate
            );

            if (existing >= 0) {
                return current.map((row, index) =>
                    index === existing
                        ? { ...row, rate: newRate }
                        : row
                );
            }

            return [
                ...current,
                { stay_date: newDate, rate: newRate },
            ].sort((a, b) =>
                a.stay_date.localeCompare(b.stay_date)
            );
        });

        setNotice("");
    }

    async function removeDate(date) {
        const result = await run((client) =>
            client.delete(
                `/rate-plans/${plan.rate_plan_id}/daily-rates/${encodeURIComponent(date)}`
            )
        );

        if (result.ok) {
            setRows((current) =>
                current.filter((row) => row.stay_date !== date)
            );

            setNotice("");
        }
    }

    async function save() {
        const invalid = rows.some(
            (row) =>
                !row.stay_date ||
                !row.rate ||
                Number(row.rate) <= 0 ||
                row.stay_date < from ||
                row.stay_date > to
        );

        if (invalid) {
            setNotice("Check each date and price before saving.");
            return;
        }

        const result = await run((client) =>
            client.put(
                `/rate-plans/${plan.rate_plan_id}/daily-rates`,
                {
                    rates: rows.map((row) => ({
                        stay_date: row.stay_date,
                        rate: row.rate,
                    })),
                }
            )
        );

        if (result.ok) onSaved();
    }

    return (
        <Modal
            open
            wide
            title={`Seasonal pricing · ${plan.name}`}
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>
                        Close
                    </Button>

                    <Button onClick={save} disabled={busy}>
                        <Save size={15} />
                        {busy ? "Saving..." : "Save seasonal rates"}
                    </Button>
                </>
            }
        >
            <div className="space-y-5">
                <ErrorBanner message={error} />

                <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="From date">
                        <Input
                            type="date"
                            value={from}
                            onChange={(event) => {
                                setFrom(event.target.value);
                                setLoadedPath("");
                            }}
                        />
                    </Field>

                    <Field label="To date">
                        <Input
                            type="date"
                            value={to}
                            min={from}
                            onChange={(event) => {
                                setTo(event.target.value);
                                setLoadedPath("");
                            }}
                        />
                    </Field>
                </div>

                <div className="flex flex-wrap items-end gap-3 rounded-xl border border-(--border) bg-(--surface-muted) p-4">
                    <div className="min-w-40 flex-1">
                        <Field label="Stay date">
                            <Input
                                type="date"
                                value={newDate}
                                min={from}
                                max={to}
                                onChange={(event) =>
                                    setNewDate(event.target.value)
                                }
                            />
                        </Field>
                    </div>

                    <div className="min-w-36 flex-1">
                        <Field label="Nightly price (₹)">
                            <Input
                                type="number"
                                min="0.01"
                                step="0.01"
                                value={newRate}
                                onChange={(event) =>
                                    setNewRate(event.target.value)
                                }
                            />
                        </Field>
                    </div>

                    <Button
                        variant="secondary"
                        onClick={addDate}
                        disabled={
                            !newDate ||
                            !newRate ||
                            Number(newRate) <= 0 ||
                            newDate < from ||
                            newDate > to
                        }
                    >
                        <Plus size={15} />
                        Add date
                    </Button>
                </div>

                {notice && (
                    <p className="text-sm text-red-600">{notice}</p>
                )}

                <div className="overflow-hidden rounded-xl border border-(--border)">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-(--border) bg-(--surface-muted) px-4 py-3">
                        <div>
                            <p className="text-sm font-bold text-(--text-primary)">
                                Date-wise overrides
                            </p>

                            <p className="text-xs text-(--text-muted)">
                                Base price: {money(plan.base_rate)} per night
                            </p>
                        </div>

                        <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                                setLoadedPath("");
                                dailyRates.reload();
                            }}
                            disabled={dailyRates.loading}
                        >
                            <RefreshCw
                                size={13}
                                className={dailyRates.loading ? "animate-spin" : ""}
                            />
                            Reload
                        </Button>
                    </div>

                    {isRangeLoading ? (
                        <div className="flex min-h-32 items-center justify-center">
                            <Spinner label="Loading seasonal rates..." />
                        </div>
                    ) : (
                        <div className="max-h-80 overflow-auto">
                            {rows.length === 0 ? (
                                <div className="p-8 text-center">
                                    <CalendarDays
                                        size={25}
                                        className="mx-auto mb-2 text-(--text-muted)"
                                    />

                                    <p className="text-sm font-semibold text-(--text-primary)">
                                        No seasonal overrides
                                    </p>

                                    <p className="mt-1 text-xs text-(--text-muted)">
                                        The base rate will apply to all dates in this range.
                                    </p>
                                </div>
                            ) : (
                                <table className="w-full text-sm">
                                    <thead className="sticky top-0 bg-(--surface)">
                                        <tr className="border-b border-(--border) text-left text-xs text-(--text-muted)">
                                            <th className="px-4 py-3">Stay date</th>
                                            <th className="px-4 py-3">Nightly price</th>
                                            <th className="px-4 py-3 text-right">Action</th>
                                        </tr>
                                    </thead>

                                    <tbody>
                                        {rows.map((row, index) => (
                                            <tr
                                                key={row.stay_date}
                                                className="border-b border-(--border) last:border-0"
                                            >
                                                <td className="px-4 py-2.5 font-medium text-(--text-primary)">
                                                    {formatDate(row.stay_date)}
                                                </td>

                                                <td className="px-4 py-2.5">
                                                    <Input
                                                        type="number"
                                                        min="0.01"
                                                        step="0.01"
                                                        value={row.rate}
                                                        onChange={(event) =>
                                                            updateRow(
                                                                index,
                                                                "rate",
                                                                event.target.value
                                                            )
                                                        }
                                                        className="max-w-44"
                                                    />
                                                </td>

                                                <td className="px-4 py-2.5 text-right">
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            removeDate(row.stay_date)
                                                        }
                                                        className="rounded-lg p-2 text-red-500 transition hover:bg-red-50"
                                                        aria-label={`Remove ${row.stay_date}`}
                                                    >
                                                        <X size={15} />
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </div>
                    )}
                </div>

                <p className="text-xs leading-5 text-(--text-muted)">
                    Only dates listed here receive an override. Dates without
                    an override continue using the rate plan's base price.
                </p>
            </div>
        </Modal>
    );
}