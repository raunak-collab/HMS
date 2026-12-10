
import { useMemo, useState } from "react";
import {
    AlertCircle,
    BedDouble,
    CalendarCheck,
    CheckCircle2,
    Clock3,
    LoaderCircle,
    RefreshCw,
    Search,
    LogOut,
    Play,
    X,
    AlertTriangle,
} from "lucide-react";

import { useResource } from "../hooks/useResource.js";
import { useAuth } from "../context/useAuth.js";
import { api } from "../lib/api.js";
import BookingDetail from "../components/BookingDetail.jsx";
import { createPortal } from "react-dom";

function getRows(response) {
    if (Array.isArray(response)) return response;
    if (Array.isArray(response?.data)) return response.data;
    if (Array.isArray(response?.bookings)) return response.bookings;
    return [];
}

function getLocalToday() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
}

function formatDate(value) {
    if (!value) return "—";

    const parsed = new Date(`${String(value).slice(0, 10)}T00:00:00`);

    if (Number.isNaN(parsed.getTime())) return value;

    return new Intl.DateTimeFormat("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
    }).format(parsed);
}

function getBookingNumber(booking) {
    return booking?.display_booking_number || `#${booking?.booking_id ?? "—"}`;
}

function getGuestName(booking) {
    return booking?.guest_name || booking?.full_name || "Guest";
}

function getRoomNumber(booking) {
    return booking?.room_number || "Not assigned";
}

function getErrorMessage(error) {
    return (
        error?.response?.data?.message ||
        error?.response?.data?.error ||
        error?.message ||
        "Something went wrong. Please try again."
    );
}

function StatusBadge({ status }) {
    const styles = {
        Confirmed: "border-amber-200 bg-amber-50 text-amber-700",
        CheckedIn: "border-emerald-200 bg-emerald-50 text-emerald-700",
        CheckedOut: "border-slate-200 bg-slate-100 text-slate-600",
        Cancelled: "border-red-200 bg-red-50 text-red-700",
    };

    return (
        <span
            className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-bold ${styles[status] ||
                "border-(--border) bg-(--surface-muted) text-(--text-secondary)"
                }`}
        >
            {status || "Unknown"}
        </span>
    );
}

function StatCard({ icon: Icon, label, value, description }) {
    return (
        <div className="hms-card rounded-2xl border border-(--border) bg-(--surface) p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <p className="text-xs font-semibold text-(--text-secondary)">
                        {label}
                    </p>

                    <p className="mt-2 text-2xl font-bold tracking-tight text-(--text-primary)">
                        {value}
                    </p>

                    <p className="mt-1 text-[11px] text-(--text-muted)">
                        {description}
                    </p>
                </div>

                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
                    <Icon size={19} />
                </div>
            </div>
        </div>
    );
}

function LoadingState() {
    return (
        <div className="flex items-center justify-center gap-2 py-12 text-sm text-(--text-secondary)">
            <LoaderCircle size={18} className="animate-spin" />
            Loading check-out information...
        </div>
    );
}

function ErrorState({ message, onRetry }) {
    return (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-red-200 bg-red-50 px-5 py-8 text-center">
            <AlertCircle size={25} className="text-red-600" />

            <p className="mt-3 text-sm font-semibold text-red-800">
                Unable to load information
            </p>

            <p className="mt-1 max-w-lg text-xs text-red-700">
                {message || "Something went wrong while loading the bookings."}
            </p>

            <button
                type="button"
                onClick={onRetry}
                className="mt-4 rounded-lg border border-red-200 bg-white px-4 py-2 text-xs font-bold text-red-700 hover:bg-red-100"
            >
                Try again
            </button>
        </div>
    );
}

function EmptyState({ title, description }) {
    return (
        <div className="flex flex-col items-center justify-center px-5 py-12 text-center">
            <div className="grid h-12 w-12 place-items-center rounded-2xl bg-(--surface-muted) text-(--text-muted)">
                <CalendarCheck size={22} />
            </div>

            <p className="mt-3 text-sm font-bold text-(--text-primary)">
                {title}
            </p>

            <p className="mt-1 max-w-sm text-xs leading-relaxed text-(--text-secondary)">
                {description}
            </p>
        </div>
    );
}

function BookingRow({ booking, onSelect, overdue = false }) {
    return (
        <button
            type="button"
            onClick={onSelect}
            className="grid w-full grid-cols-1 gap-3 border-b border-(--border) px-4 py-4 text-left transition-colors last:border-b-0 hover:bg-(--surface-muted) sm:grid-cols-[1.5fr_1fr_1fr_1fr_auto] sm:items-center"
        >
            <div className="min-w-0">
                <p className="truncate text-sm font-bold text-(--text-primary)">
                    {getGuestName(booking)}
                </p>

                <p className="mt-1 text-[11px] text-(--text-secondary)">
                    {getBookingNumber(booking)}
                    {booking.guest_phone ? ` · ${booking.guest_phone}` : ""}
                </p>
            </div>

            <div>
                <p className="text-[11px] text-(--text-muted)">Room</p>

                <p className="mt-1 text-xs font-semibold text-(--text-primary)">
                    {getRoomNumber(booking)}
                </p>
            </div>

            <div>
                <p className="text-[11px] text-(--text-muted)">Check-out</p>

                <p className="mt-1 text-xs font-semibold text-(--text-primary)">
                    {formatDate(booking.check_out)}
                </p>
            </div>

            <div className="flex items-center gap-2">
                {overdue ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-bold text-red-700">
                        <Clock3 size={12} />
                        Overdue
                    </span>
                ) : (
                    <StatusBadge status={booking.booking_status} />
                )}
            </div>

            <div className="flex items-center justify-between gap-3 sm:justify-end">
                <span className="text-[11px] font-bold text-brand-700">
                    View stay
                </span>

                <span className="text-xs text-(--text-muted)">
                    Details →
                </span>
            </div>
        </button>
    );
}

function AutoCheckoutResult({ result, bookings = [], onClose }) {
    if (!result) return null;

    const summary = result.summary || {};
    const processed = Array.isArray(result.processed) ? result.processed : [];
    const skipped = Array.isArray(result.skipped) ? result.skipped : [];
    const failed = Array.isArray(result.failed) ? result.failed : [];

    return (
        <section className="overflow-hidden rounded-2xl border border-(--border) bg-(--surface) shadow-(--shadow-card)">
            <div className="flex items-start justify-between gap-3 border-b border-(--border) p-4 sm:p-5">
                <div>
                    <div className="flex items-center gap-2">
                        <CheckCircle2 size={18} className="text-emerald-600" />
                        <h2 className="text-sm font-bold text-(--text-primary)">
                            Auto Check-out Results
                        </h2>
                    </div>

                    <p className="mt-1 text-xs text-(--text-secondary)">
                        The backend has finished processing eligible bookings.
                    </p>
                </div>

                <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close results"
                    className="rounded-lg p-2 text-(--text-muted) transition hover:bg-(--surface-muted)"
                >
                    <X size={17} />
                </button>
            </div>

            <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4 sm:p-5">
                <ResultCount label="Candidates" value={summary.candidates ?? 0} />
                <ResultCount label="Checked out" value={summary.checked_out ?? processed.length} success />
                <ResultCount label="Skipped" value={summary.skipped ?? skipped.length} warning />
                <ResultCount label="Failed" value={summary.failed ?? failed.length} danger />
            </div>

            {skipped.length > 0 && (
                <ResultList
                    title="Skipped bookings"
                    items={skipped}
                    bookings={bookings}
                    tone="warning"
                    expandable
                />
            )}

            {failed.length > 0 && (
                <ResultList
                    title="Failed bookings"
                    items={failed}
                    bookings={bookings}
                    tone="danger"
                />
            )}

            {processed.length > 0 && (
                <div className="border-t border-(--border) px-4 py-3 sm:px-5">
                    <p className="text-xs font-bold text-emerald-700">
                        Successfully checked-out booking IDs
                    </p>

                    <div className="mt-2 flex flex-wrap gap-2">
                        {processed.map((item) => (
                            <span
                                key={item.booking_id}
                                className="rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700"
                            >
                                #{item.booking_id} · Room {item.room_id}
                            </span>
                        ))}
                    </div>
                </div>
            )}

            {skipped.length === 0 && failed.length === 0 && processed.length === 0 && (
                <p className="border-t border-(--border) px-4 py-4 text-xs text-(--text-secondary)">
                    No eligible bookings needed processing.
                </p>
            )}
        </section>
    );
}

function ResultCount({ label, value, success, warning, danger }) {
    const tone = success
        ? "text-emerald-700"
        : warning
            ? "text-amber-700"
            : danger
                ? "text-red-700"
                : "text-(--text-primary)";

    return (
        <div className="rounded-xl border border-(--border) bg-(--surface-muted) p-3">
            <p className="text-[11px] font-semibold text-(--text-secondary)">
                {label}
            </p>

            <p className={`mt-1 text-2xl font-bold ${tone}`}>
                {value}
            </p>
        </div>
    );
}


function ResultList({
    title,
    items,
    bookings = [],
    tone,
    expandable = false,
}) {
    const isError = tone === "danger";
    const INITIAL_COUNT = 12;
    const LOAD_MORE_COUNT = 12;

    const [visibleCount, setVisibleCount] = useState(INITIAL_COUNT);

    const visibleItems = expandable
        ? items.slice(0, visibleCount)
        : items;

    const hasMore = expandable && visibleCount < items.length;
    const canCollapse = expandable && visibleCount > INITIAL_COUNT;

    return (
        <div className="border-t border-(--border) px-4 py-4 sm:px-5">
            <div className="flex items-center justify-between gap-3">
                <p
                    className={`text-xs font-bold ${isError ? "text-red-700" : "text-amber-700"
                        }`}
                >
                    {title} ({items.length})
                </p>

                {expandable && items.length > INITIAL_COUNT && (
                    <span className="text-[11px] text-(--text-muted)">
                        Showing {visibleItems.length} of {items.length}
                    </span>
                )}
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {visibleItems.map((item) => {
                    const booking = bookings.find(
                        (entry) =>
                            String(entry.booking_id) ===
                            String(item.booking_id)
                    );

                    return (
                        <div
                            key={item.booking_id}
                            className={`rounded-lg border px-4 py-3 ${isError
                                ? "border-red-200 bg-red-50"
                                : "border-amber-200 bg-amber-50"
                                }`}
                        >
                            <p
                                className={`truncate text-sm font-bold ${isError ? "text-red-800" : "text-amber-800"
                                    }`}
                            >
                                {booking ? getGuestName(booking) : "Guest"}
                            </p>

                            {/* <p className="mt-1 text-[11px] text-(--text-muted)">
                                Booking #{item.booking_id}
                            </p> */}

                            <p
                                className={`mt-2 text-[11px] ${isError ? "text-red-700" : "text-amber-700"
                                    }`}
                            >
                                {item.reason || "No reason provided."}
                            </p>

                            {item.balance != null && (
                                <p className="mt-1 text-[11px] font-semibold text-amber-800">
                                    Outstanding balance: {item.balance}
                                </p>
                            )}
                        </div>
                    );
                })}
            </div>

            {expandable && (hasMore || canCollapse) && (
                <div className="mt-4 flex justify-center">
                    {hasMore ? (
                        <button
                            type="button"
                            onClick={() =>
                                setVisibleCount((current) =>
                                    Math.min(
                                        current + LOAD_MORE_COUNT,
                                        items.length
                                    )
                                )
                            }
                            className="rounded-lg border border-(--border) bg-(--surface) px-4 py-2 text-xs font-bold text-brand-700 transition hover:bg-(--surface-muted)"
                        >
                            Show more skipped bookings (
                            {items.length - visibleCount} remaining)
                        </button>
                    ) : (
                        <button
                            type="button"
                            onClick={() => setVisibleCount(INITIAL_COUNT)}
                            className="rounded-lg px-4 py-2 text-xs font-bold text-(--text-secondary) transition hover:bg-(--surface-muted)"
                        >
                            Show less
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}


function AutoCheckoutConfirmModal({
    onClose,
    onConfirm,
    loading,
}) {
    return createPortal(
        <div
            className="fixed inset-0 z-[99999] flex items-center justify-center overflow-y-auto bg-black/60 p-4 backdrop-blur-[2px]"
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="auto-checkout-title"
                onClick={(event) => event.stopPropagation()}
                className="relative my-auto w-full max-w-md rounded-2xl border border-(--border) bg-(--surface) p-5 shadow-2xl"
            >
                <div className="flex items-start gap-3">
                    <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-700">
                        <AlertTriangle size={21} />
                    </div>

                    <div className="min-w-0">
                        <h2
                            id="auto-checkout-title"
                            className="text-base font-bold text-(--text-primary)"
                        >
                            Run Auto Check-out?
                        </h2>

                        <p className="mt-2 text-xs leading-relaxed text-(--text-secondary)">
                            The system will process checked-in bookings whose
                            checkout date has arrived. Only fully settled
                            bookings will be checked out.
                        </p>
                    </div>
                </div>

                <div className="mt-4 rounded-xl border border-(--border) bg-(--surface-muted) p-3">
                    <p className="text-xs font-semibold text-(--text-primary)">
                        What will happen?
                    </p>

                    <ul className="mt-2 space-y-1.5 text-[11px] text-(--text-secondary)">
                        <li>• Fully paid bookings will become CheckedOut.</li>
                        <li>• Their rooms will move to Cleaning.</li>
                        <li>• Unpaid bookings will be skipped.</li>
                        <li>• Eligible rooms will get a departure cleaning task.</li>
                    </ul>
                </div>

                <div className="mt-5 flex justify-end gap-2">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={loading}
                        className="h-10 rounded-xl border border-(--border) px-4 text-xs font-bold text-(--text-secondary) transition hover:bg-(--surface-muted) disabled:opacity-50"
                    >
                        Cancel
                    </button>

                    <button
                        type="button"
                        onClick={onConfirm}
                        disabled={loading}
                        className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand-600 px-4 text-xs font-bold text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                        {loading && (
                            <LoaderCircle size={14} className="animate-spin" />
                        )}

                        {loading ? "Processing..." : "Confirm & Run"}
                    </button>
                </div>
            </div>
        </div>,
        document.body
    );
}


export default function CheckOut() {
    const { role } = useAuth();

    const normalizedRole = String(role || "").toLowerCase();
    const canRunAutoCheckout =
        normalizedRole === "admin" || normalizedRole === "manager";

    const [activeTab, setActiveTab] = useState("departures");
    const [search, setSearch] = useState("");
    const [openId, setOpenId] = useState(null);
    const [notice, setNotice] = useState("");
    const [showAutoCheckoutConfirm, setShowAutoCheckoutConfirm] = useState(false);
    const [autoCheckoutLoading, setAutoCheckoutLoading] = useState(false);
    const [autoCheckoutError, setAutoCheckoutError] = useState("");
    const [autoCheckoutResult, setAutoCheckoutResult] = useState(null);

    const todayResource = useResource("/bookings/today");
    const inHouseResource = useResource(
        "/bookings?status=CheckedIn&limit=100"
    );

    const today = getLocalToday();

    const departures = getRows(todayResource.data?.departures);
    const inHouse = getRows(inHouseResource.data);

    const overdue = inHouse.filter((booking) => {
        const checkoutDate = String(booking.check_out || "").slice(0, 10);
        return checkoutDate && checkoutDate < today;
    });

    const tabs = [
        {
            id: "departures",
            label: "Today's Departures",
            count: departures.length,
            rows: departures,
            overdue: false,
            emptyTitle: "No departures scheduled for today",
            emptyDescription:
                "Guests expected to check out today will appear here.",
        },
        {
            id: "inhouse",
            label: "In-house Guests",
            count: inHouse.length,
            rows: inHouse,
            overdue: false,
            emptyTitle: "No in-house guests",
            emptyDescription:
                "Currently checked-in guests will appear here.",
        },
        {
            id: "overdue",
            label: "Overdue Check-outs",
            count: overdue.length,
            rows: overdue,
            overdue: true,
            emptyTitle: "No overdue check-outs",
            emptyDescription:
                "There are no checked-in bookings with a past check-out date.",
        },
    ];

    const currentTab = tabs.find((tab) => tab.id === activeTab) || tabs[0];

    const visibleRows = useMemo(() => {
        const term = search.trim().toLowerCase();

        if (!term) return currentTab.rows;

        return currentTab.rows.filter((booking) => {
            const values = [
                booking.display_booking_number,
                booking.booking_id,
                booking.guest_name,
                booking.full_name,
                booking.guest_phone,
                booking.guest_email,
                booking.room_number,
            ];

            return values.some((value) =>
                String(value ?? "").toLowerCase().includes(term)
            );
        });
    }, [currentTab.rows, search]);

    const refreshAll = () => {
        todayResource.reload();
        inHouseResource.reload();
    };

    async function runAutoCheckout() {
        if (!canRunAutoCheckout || autoCheckoutLoading) return;

        setAutoCheckoutLoading(true);
        setAutoCheckoutError("");
        setAutoCheckoutResult(null);
        setNotice("");
        setShowAutoCheckoutConfirm(false);

        try {
            const response = await api.post("/bookings/auto-check-out");
            const payload = response?.data ?? response;

            if (!payload?.summary) {
                throw new Error("The server returned an unexpected auto check-out response.");
            }

            setAutoCheckoutResult(payload);
            refreshAll();

            const count = payload.summary.checked_out ?? 0;

            setNotice(
                count > 0
                    ? `${count} booking(s) successfully checked out.`
                    : "Auto check-out completed. No bookings were checked out."
            );
        } catch (error) {
            setAutoCheckoutError(getErrorMessage(error));
        } finally {
            setAutoCheckoutLoading(false);
        }
    }

    const listResource =
        activeTab === "departures" ? todayResource : inHouseResource;

    return (
        <div className="space-y-6">
            {/* Page heading */}
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <div>
                    <div className="flex items-center gap-2 text-xs font-semibold text-(--text-secondary)">
                        <span>Front Office</span>
                        <span>/</span>
                        <span className="text-brand-700">Check-out</span>
                    </div>

                    <h1 className="mt-2 text-2xl font-bold tracking-tight text-(--text-primary) sm:text-3xl">
                        Check-out Management
                    </h1>

                    <p className="mt-1 text-sm text-(--text-secondary)">
                        Manage guest departures, active stays and overdue check-outs.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {canRunAutoCheckout && (
                        <button
                            type="button"
                            onClick={() => {
                                setAutoCheckoutError("");
                                setShowAutoCheckoutConfirm(true);
                            }}
                            disabled={autoCheckoutLoading}
                            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 text-xs font-bold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                            {autoCheckoutLoading ? (
                                <LoaderCircle size={15} className="animate-spin" />
                            ) : (
                                <Play size={15} />
                            )}
                            Run Auto Check-out
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={refreshAll}
                        className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-(--border) bg-(--surface) px-4 text-xs font-bold text-(--text-secondary) transition hover:bg-(--surface-muted)"
                    >
                        <RefreshCw size={15} />
                        Refresh
                    </button>
                </div>
            </div>

            {/* Summary cards */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                <StatCard
                    icon={LogOut}
                    label="Today's Departures"
                    value={todayResource.loading ? "—" : departures.length}
                    description="Expected check-outs today"
                />

                <StatCard
                    icon={BedDouble}
                    label="In-house Guests"
                    value={inHouseResource.loading ? "—" : inHouse.length}
                    description="Currently active stays"
                />

                <StatCard
                    icon={Clock3}
                    label="Overdue Check-outs"
                    value={inHouseResource.loading ? "—" : overdue.length}
                    description="Past check-out date, still checked in"
                />
            </div>

            {notice && (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
                    <CheckCircle2 size={17} />
                    {notice}
                </div>
            )}

            {autoCheckoutError && (
                <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                    <AlertCircle size={17} className="mt-0.5 shrink-0" />
                    <div>
                        <p className="font-bold">Auto check-out failed</p>
                        <p className="mt-1 text-xs">{autoCheckoutError}</p>
                    </div>
                </div>
            )}

            {autoCheckoutResult && (
                <AutoCheckoutResult
                    result={autoCheckoutResult}
                    bookings={inHouse}
                    onClose={() => setAutoCheckoutResult(null)}
                />
            )}

            {/* Guest movements */}
            <div className="w-full">
                <section className="min-w-0 overflow-hidden rounded-2xl border border-(--border) bg-(--surface) shadow-(--shadow-card)">
                    <div className="border-b border-(--border) p-4 sm:p-5">
                        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
                            <div>
                                <h2 className="text-base font-bold text-(--text-primary)">
                                    Guest movements
                                </h2>

                                <p className="mt-1 text-xs text-(--text-secondary)">
                                    Select a stay to view its details and available checkout action.
                                </p>
                            </div>

                            <div className="relative w-full lg:max-w-64">
                                <Search
                                    size={16}
                                    className="absolute left-3 top-1/2 -translate-y-1/2 text-(--text-muted)"
                                />

                                <input
                                    value={search}
                                    onChange={(event) => setSearch(event.target.value)}
                                    placeholder="Search guest, room or booking..."
                                    className="h-10 w-full rounded-xl border border-(--border) bg-(--surface) pl-9 pr-3 text-xs text-(--text-primary) outline-none transition placeholder:text-(--text-muted) focus:border-brand-500 focus:ring-2 focus:ring-brand-500/10"
                                />
                            </div>
                        </div>

                        {/* Tabs */}
                        <div className="mt-5 flex gap-1 overflow-x-auto border-b border-(--border)">
                            {tabs.map((tab) => (
                                <button
                                    key={tab.id}
                                    type="button"
                                    onClick={() => {
                                        setActiveTab(tab.id);
                                        setSearch("");
                                        setNotice("");
                                    }}
                                    className={`relative flex shrink-0 items-center gap-2 px-3 pb-3 text-xs font-bold transition ${activeTab === tab.id
                                        ? "text-brand-700"
                                        : "text-(--text-secondary) hover:text-(--text-primary)"
                                        }`}
                                >
                                    {tab.label}

                                    <span
                                        className={`rounded-full px-2 py-0.5 text-[10px] ${activeTab === tab.id
                                            ? "bg-brand-100 text-brand-700"
                                            : "bg-(--surface-muted) text-(--text-muted)"
                                            }`}
                                    >
                                        {tab.count}
                                    </span>

                                    {activeTab === tab.id && (
                                        <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-brand-600" />
                                    )}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Booking list */}
                    <div>
                        {listResource.error ? (
                            <div className="p-4">
                                <ErrorState
                                    message={listResource.error}
                                    onRetry={listResource.reload}
                                />
                            </div>
                        ) : listResource.loading ? (
                            <LoadingState />
                        ) : visibleRows.length === 0 ? (
                            <EmptyState
                                title={
                                    search
                                        ? "No matching bookings"
                                        : currentTab.emptyTitle
                                }
                                description={
                                    search
                                        ? "Try another guest name, booking number or room number."
                                        : currentTab.emptyDescription
                                }
                            />
                        ) : (
                            <>
                                <div className="hidden grid-cols-[1.5fr_1fr_1fr_1fr_auto] gap-3 border-b border-(--border) bg-(--surface-muted) px-4 py-3 text-[10px] font-bold uppercase tracking-wider text-(--text-muted) sm:grid">
                                    <span>Guest / Booking</span>
                                    <span>Room</span>
                                    <span>Check-out</span>
                                    <span>Status</span>
                                    <span>Action</span>
                                </div>

                                {visibleRows.map((booking) => (
                                    <BookingRow
                                        key={booking.booking_id}
                                        booking={booking}
                                        overdue={currentTab.overdue}
                                        onSelect={() => {
                                            setOpenId(booking.booking_id);
                                            setNotice("");
                                        }}
                                    />
                                ))}
                            </>
                        )}
                    </div>

                    {!listResource.loading && !listResource.error && (
                        <div className="border-t border-(--border) px-4 py-3 text-[11px] text-(--text-muted)">
                            Showing {visibleRows.length} of {currentTab.count} bookings
                        </div>
                    )}
                </section>
            </div>

            {/* Auto Check-out Confirmation Portal */}
            {showAutoCheckoutConfirm && (
                <AutoCheckoutConfirmModal
                    onClose={() => setShowAutoCheckoutConfirm(false)}
                    onConfirm={runAutoCheckout}
                    loading={autoCheckoutLoading}
                />
            )}
            {/* Existing individual booking detail and checkout workflow */}
            {openId && (
                <BookingDetail
                    bookingId={openId}
                    onClose={() => setOpenId(null)}
                    onChanged={refreshAll}
                />
            )}
        </div>
    );
}
