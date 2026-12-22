import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
        Confirmed: "border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-300",
        CheckedIn: "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
        CheckedOut: "border-(--border) bg-(--surface-muted) text-(--text-secondary)",
        Cancelled: "border-red-500/20 bg-red-500/10 text-red-700 dark:text-red-300",
    };

    return (
        <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[10px] font-bold tracking-wide ${styles[status] || "border-(--border) bg-(--surface-muted) text-(--text-secondary)"}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${status === "CheckedIn" ? "bg-emerald-500" :
                status === "Confirmed" ? "bg-amber-500" :
                    status === "Cancelled" ? "bg-red-500" :
                        "bg-(--text-muted)"
                }`} />
            {status || "Unknown"}
        </span>
    );
}

function StatCard({ icon: Icon, label, value, description }) {
    return (
        <div className="group relative overflow-hidden rounded-2xl border border-(--border) bg-(--surface) p-5 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-lg">
            <div
                className="pointer-events-none absolute -right-8 -top-8 h-28 w-28 rounded-full opacity-[0.07] blur-2xl transition-opacity duration-300 group-hover:opacity-15"
                style={{ background: "var(--hotel-primary)" }}
            />

            <div className="relative flex items-start justify-between gap-4">
                <div className="min-w-0">
                    <p className="text-xs font-semibold tracking-wide text-(--text-secondary)">
                        {label}
                    </p>

                    <p className="mt-3 text-3xl font-bold tracking-tight text-(--text-primary)">
                        {value}
                    </p>

                    <p className="mt-2 text-[11px] text-(--text-muted)">
                        {description}
                    </p>
                </div>

                <div
                    className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border"
                    style={{
                        color: "var(--hotel-primary)",
                        background: "color-mix(in srgb, var(--hotel-primary) 10%, var(--surface))",
                        borderColor: "color-mix(in srgb, var(--hotel-primary) 18%, var(--border))",
                    }}
                >
                    <Icon size={21} strokeWidth={1.8} />
                </div>
            </div>

            <div
                className="absolute bottom-0 left-5 right-5 h-[2px] origin-left scale-x-0 rounded-full transition-transform duration-300 group-hover:scale-x-100"
                style={{ background: "var(--hotel-primary)" }}
            />
        </div>
    );
}

function LoadingState() {
    return (
        <div className="flex flex-col items-center justify-center py-16">
            <div
                className="grid h-12 w-12 place-items-center rounded-2xl border"
                style={{
                    color: "var(--hotel-primary)",
                    background: "color-mix(in srgb, var(--hotel-primary) 9%, var(--surface))",
                    borderColor: "color-mix(in srgb, var(--hotel-primary) 20%, var(--border))",
                }}
            >
                <LoaderCircle size={22} className="animate-spin" />
            </div>

            <p className="mt-4 text-sm font-semibold text-(--text-primary)">
                Loading check-out information
            </p>
            <p className="mt-1 text-xs text-(--text-muted)">
                Please wait while we fetch your bookings.
            </p>
        </div>
    );
}

function ErrorState({ message, onRetry }) {
    return (
        <div className="flex flex-col items-center justify-center px-5 py-12 text-center">
            <div className="grid h-14 w-14 place-items-center rounded-2xl border border-red-500/20 bg-red-500/10 text-red-600">
                <AlertCircle size={25} />
            </div>

            <p className="mt-4 text-sm font-bold text-(--text-primary)">
                Unable to load bookings
            </p>

            <p className="mt-1 max-w-md text-xs leading-relaxed text-(--text-secondary)">
                {message || "Something went wrong while loading the bookings."}
            </p>

            <button
                type="button"
                onClick={onRetry}
                className="mt-5 inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:brightness-110"
                style={{ background: "var(--hotel-primary)" }}
            >
                <RefreshCw size={14} />
                Try again
            </button>
        </div>
    );
}

function EmptyState({ title, description }) {
    return (
        <div className="flex flex-col items-center justify-center px-5 py-16 text-center">
            <div
                className="grid h-16 w-16 place-items-center rounded-3xl border"
                style={{
                    color: "var(--hotel-primary)",
                    background: "color-mix(in srgb, var(--hotel-primary) 8%, var(--surface))",
                    borderColor: "color-mix(in srgb, var(--hotel-primary) 16%, var(--border))",
                }}
            >
                <CalendarCheck size={27} strokeWidth={1.7} />
            </div>

            <p className="mt-4 text-sm font-bold text-(--text-primary)">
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
            className="group grid w-full grid-cols-1 gap-4 border-b border-(--border) px-4 py-4 text-left transition-all duration-200 last:border-b-0 hover:bg-(--surface-muted) sm:grid-cols-[1.5fr_1fr_1fr_1fr_auto] sm:items-center sm:px-5"
        >
            <div className="flex min-w-0 items-center gap-3">
                <div
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border text-sm font-bold"
                    style={{
                        color: "var(--hotel-primary)",
                        background: "color-mix(in srgb, var(--hotel-primary) 9%, var(--surface))",
                        borderColor: "color-mix(in srgb, var(--hotel-primary) 15%, var(--border))",
                    }}
                >
                    {getGuestName(booking).charAt(0).toUpperCase()}
                </div>

                <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-(--text-primary) transition-colors group-hover:text-(--hotel-primary)">
                        {getGuestName(booking)}
                    </p>

                    <p className="mt-1 truncate text-[11px] text-(--text-muted)">
                        {getBookingNumber(booking)}
                        {booking.guest_phone ? ` · ${booking.guest_phone}` : ""}
                    </p>
                </div>
            </div>

            <div className="flex items-center justify-between sm:block">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-(--text-muted)">
                    Room
                </p>
                <p className="mt-1 text-xs font-bold text-(--text-primary)">
                    {getRoomNumber(booking)}
                </p>
            </div>

            <div className="flex items-center justify-between sm:block">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-(--text-muted)">
                    Check-out
                </p>
                <p className="mt-1 text-xs font-bold text-(--text-primary)">
                    {formatDate(booking.check_out)}
                </p>
            </div>

            <div className="flex items-center justify-between sm:justify-start">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-(--text-muted) sm:hidden">
                    Status
                </span>

                {overdue ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-red-500/20 bg-red-500/10 px-3 py-1.5 text-[10px] font-bold text-red-600! dark:text-red-300">
                        <Clock3 size={12} />
                        Overdue
                    </span>
                ) : (
                    <StatusBadge status={booking.booking_status} />
                )}
            </div>

            <div className="flex items-center justify-end gap-2">
                <span
                    className="text-[11px] font-bold transition-colors"
                    style={{ color: "var(--hotel-primary)" }}
                >
                    View stay
                </span>

                <span className="grid h-7 w-7 place-items-center rounded-lg border border-(--border) text-xs text-(--text-muted) transition-all group-hover:border-(--hotel-primary) group-hover:text-(--hotel-primary)">
                    →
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
    const accent = success
        ? "#16a34a"
        : warning
            ? "#d97706"
            : danger
                ? "#dc2626"
                : "var(--hotel-primary)";

    return (
        <div
            className="relative overflow-hidden rounded-xl border p-3.5 transition-colors"
            style={{
                background: "var(--surface-muted)",
                borderColor: "var(--border)",
            }}
        >
            <div
                className="absolute right-0 top-0 h-16 w-16 rounded-full opacity-[0.08] blur-xl"
                style={{ background: accent }}
            />

            <div className="relative">
                <p className="text-[11px] font-semibold text-(--text-secondary)">
                    {label}
                </p>

                <p
                    className="mt-1.5 text-2xl font-bold tabular-nums"
                    style={{ color: accent }}
                >
                    {value}
                </p>
            </div>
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

    const accent = isError
        ? "var(--color-red-500, #ef4444)"
        : "#d97706";

    return (
        <div className="border-t border-(--border) px-4 py-5 sm:px-5">
            {/* Section heading */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                    <div
                        className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border"
                        style={{
                            color: accent,
                            background: `color-mix(in srgb, ${accent} 10%, var(--surface))`,
                            borderColor: `color-mix(in srgb, ${accent} 22%, var(--border))`,
                        }}
                    >
                        {isError ? (
                            <AlertCircle size={17} />
                        ) : (
                            <AlertTriangle size={17} />
                        )}
                    </div>

                    <div className="min-w-0">
                        <h3 className="text-sm font-bold text-(--text-primary)">
                            {title}
                        </h3>

                        <p className="mt-0.5 text-[11px] text-(--text-muted)">
                            {isError
                                ? "Bookings that could not be processed"
                                : "Bookings requiring attention"}
                        </p>
                    </div>

                    <span
                        className="rounded-full border px-2.5 py-1 text-[10px] font-bold tabular-nums"
                        style={{
                            color: accent,
                            background: `color-mix(in srgb, ${accent} 9%, var(--surface))`,
                            borderColor: `color-mix(in srgb, ${accent} 22%, var(--border))`,
                        }}
                    >
                        {items.length}
                    </span>
                </div>

                {expandable && items.length > INITIAL_COUNT && (
                    <span className="text-[11px] font-medium text-(--text-muted)">
                        Showing {visibleItems.length} of {items.length}
                    </span>
                )}
            </div>

            {/* Booking cards */}
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {visibleItems.map((item, index) => {
                    const itemBookingId = item.booking_id ?? item.id;

                    const booking = bookings.find(
                        (entry) =>
                            String(entry.booking_id) === String(itemBookingId)
                    );

                    const guestName =
                        booking?.guest_name ||
                        booking?.full_name ||
                        item?.guest_name ||
                        item?.full_name ||
                        "Guest";

                    const bookingNumber =
                        booking?.display_booking_number ||
                        item?.display_booking_number ||
                        itemBookingId;

                    const roomNumber =
                        booking?.room_number ||
                        item?.room_number;

                    return (
                        <article
                            key={`${itemBookingId ?? "booking"}-${index}`}
                            className="group relative min-w-0 overflow-hidden rounded-2xl border p-4 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-md"
                            style={{
                                background: "var(--surface)",
                                borderColor: `color-mix(in srgb, ${accent} 25%, var(--border))`,
                                boxShadow: "var(--shadow-card, 0 2px 10px rgb(0 0 0 / 4%))",
                            }}
                        >
                            {/* Subtle accent */}
                            <div
                                className="absolute inset-y-0 left-0 w-[3px]"
                                style={{ background: accent }}
                            />

                            <div
                                className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full opacity-[0.07] blur-2xl transition-opacity duration-300 group-hover:opacity-15"
                                style={{ background: accent }}
                            />

                            <div className="relative">
                                {/* Guest details */}
                                <div className="flex min-w-0 items-center gap-3">
                                    <div
                                        className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border text-sm font-bold"
                                        style={{
                                            color: accent,
                                            background: `color-mix(in srgb, ${accent} 10%, var(--surface))`,
                                            borderColor: `color-mix(in srgb, ${accent} 20%, var(--border))`,
                                        }}
                                    >
                                        {guestName.charAt(0).toUpperCase()}
                                    </div>

                                    <div className="min-w-0 flex-1">
                                        <p className="truncate text-sm font-bold text-(--text-primary)">
                                            {guestName}
                                        </p>

                                        <p className="mt-1 truncate text-[11px] text-(--text-muted)">
                                            Booking #{bookingNumber}
                                        </p>
                                    </div>

                                    <span
                                        className="shrink-0 rounded-lg border px-2 py-1 text-[9px] font-bold uppercase tracking-wide"
                                        style={{
                                            color: accent,
                                            background: `color-mix(in srgb, ${accent} 8%, var(--surface))`,
                                            borderColor: `color-mix(in srgb, ${accent} 20%, var(--border))`,
                                        }}
                                    >
                                        {isError ? "Failed" : "Skipped"}
                                    </span>
                                </div>

                                {/* Room information */}
                                {roomNumber && (
                                    <div className="mt-3 flex items-center gap-2 text-[11px] text-(--text-secondary)">
                                        <BedDouble
                                            size={13}
                                            className="shrink-0 text-(--text-muted)"
                                        />
                                        <span>
                                            Room <strong className="font-semibold text-(--text-primary)">{roomNumber}</strong>
                                        </span>
                                    </div>
                                )}

                                {/* Reason */}
                                <div
                                    className="mt-3 rounded-xl border p-3"
                                    style={{
                                        background: `color-mix(in srgb, ${accent} 6%, var(--surface-muted))`,
                                        borderColor: `color-mix(in srgb, ${accent} 16%, var(--border))`,
                                    }}
                                >
                                    <p className="text-[9px] font-bold uppercase tracking-wider text-(--text-muted)">
                                        Reason
                                    </p>

                                    <p
                                        className="mt-1 text-xs leading-relaxed"
                                        style={{ color: "var(--text-primary)" }}
                                    >
                                        {item.reason || "No reason provided."}
                                    </p>
                                </div>

                                {/* Outstanding balance */}
                                {item.balance != null && (
                                    <div className="mt-3 flex items-center justify-between gap-2">
                                        <span className="text-[11px] text-(--text-muted)">
                                            Outstanding balance
                                        </span>

                                        <span className="text-xs font-bold tabular-nums text-(--text-primary)">
                                            ₹{item.balance}
                                        </span>
                                    </div>
                                )}
                            </div>
                        </article>
                    );
                })}
            </div>

            {/* Expand / collapse */}
            {expandable && (hasMore || canCollapse) && (
                <div className="mt-5 flex justify-center">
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
                            className="inline-flex items-center gap-2 rounded-xl border border-(--border) bg-(--surface) px-5 py-2.5 text-xs font-bold text-(--text-secondary) transition hover:border-(--hotel-primary) hover:bg-(--surface-muted) hover:text-(--hotel-primary)"
                        >
                            Show more skipped bookings
                            <span className="rounded-md bg-(--surface-muted) px-1.5 py-0.5 text-[10px]">
                                {items.length - visibleCount}
                            </span>
                        </button>
                    ) : (
                        <button
                            type="button"
                            onClick={() => setVisibleCount(INITIAL_COUNT)}
                            className="rounded-xl px-5 py-2.5 text-xs font-bold text-(--text-secondary) transition hover:bg-(--surface-muted) hover:text-(--hotel-primary)"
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
            className="fixed inset-0 z-99999 flex items-center justify-center overflow-y-auto bg-black/60 p-4 backdrop-blur-[2px]"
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

const CHECKOUT_PAGE_SIZE = 20;

function usePagedCheckoutBookings(search = "") {
    const [data, setData] = useState([]);
    const [meta, setMeta] = useState({
        page: 1,
        limit: CHECKOUT_PAGE_SIZE,
        total: 0,
        pages: 0,
    });

    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [isUpdating, setIsUpdating] = useState(false);
    const [error, setError] = useState("");
    const [refreshKey, setRefreshKey] = useState(0);

    const requestId = useRef(0);
    const hasLoaded = useRef(false);
    const pageCache = useRef(new Map());

    const normalizedSearch = search.trim();
    const queryKey = `${refreshKey}::CheckedIn::${normalizedSearch}`;

    const makeParams = useCallback((page) => {
        const params = new URLSearchParams({
            status: "CheckedIn",
            page: String(page),
            limit: String(CHECKOUT_PAGE_SIZE),
        });

        if (normalizedSearch) {
            params.set("search", normalizedSearch);
        }

        return params;
    }, [normalizedSearch]);

    useEffect(() => {
        let cancelled = false;
        const currentRequest = ++requestId.current;
        const cacheKey = `${queryKey}:1`;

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
                const response = await api.get(
                    `/bookings?${makeParams(1)}`
                );

                if (cancelled || currentRequest !== requestId.current) {
                    return;
                }

                const result = {
                    data: response.data?.data ?? [],
                    meta: response.data?.meta ?? {
                        page: 1,
                        limit: CHECKOUT_PAGE_SIZE,
                        total: 0,
                        pages: 0,
                    },
                };

                pageCache.current.set(cacheKey, result);
                setData(result.data);
                setMeta(result.meta);
                hasLoaded.current = true;
            } catch (err) {
                if (!cancelled && currentRequest === requestId.current) {
                    setError(getErrorMessage(err));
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
    }, [queryKey, makeParams, normalizedSearch]);

    // Prefetch only the next page.
    useEffect(() => {
        if (!hasLoaded.current || loading || meta.page >= meta.pages) {
            return;
        }

        const nextPage = meta.page + 1;
        const cacheKey = `${queryKey}:${nextPage}`;

        if (pageCache.current.has(cacheKey)) {
            return;
        }

        const currentRequest = requestId.current;

        const request = api.get(`/bookings?${makeParams(nextPage)}`)
            .then((response) => {
                if (currentRequest !== requestId.current) {
                    return null;
                }

                const result = {
                    data: response.data?.data ?? [],
                    meta: response.data?.meta ?? meta,
                };

                pageCache.current.set(cacheKey, result);
                return result;
            })
            .catch(() => {
                pageCache.current.delete(cacheKey);
                return null;
            });

        pageCache.current.set(cacheKey, request);
    }, [queryKey, meta.page, meta.pages, loading, makeParams]);

    const loadMore = useCallback(async () => {
        if (loading || loadingMore || meta.page >= meta.pages) {
            return;
        }

        const currentRequest = requestId.current;
        const nextPage = meta.page + 1;
        const cacheKey = `${queryKey}:${nextPage}`;

        setLoadingMore(true);
        setError("");

        try {
            let result = pageCache.current.get(cacheKey);

            if (result && typeof result.then === "function") {
                result = await result;
            }

            // Retry if background prefetch failed.
            if (!result) {
                const response = await api.get(
                    `/bookings?${makeParams(nextPage)}`
                );

                result = {
                    data: response.data?.data ?? [],
                    meta: response.data?.meta ?? meta,
                };

                pageCache.current.set(cacheKey, result);
            }

            if (!result || currentRequest !== requestId.current) {
                return;
            }

            setData((previous) => {
                const existingIds = new Set(
                    previous.map((booking) => booking.booking_id)
                );

                return [
                    ...previous,
                    ...result.data.filter(
                        (booking) => !existingIds.has(booking.booking_id)
                    ),
                ];
            });

            setMeta(result.meta);
        } catch (err) {
            if (currentRequest === requestId.current) {
                setError(getErrorMessage(err));
            }
        } finally {
            if (currentRequest === requestId.current) {
                setLoadingMore(false);
            }
        }
    }, [loading, loadingMore, meta, queryKey, makeParams]);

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

    const inHouseResource = usePagedCheckoutBookings(
        activeTab === "departures" ? "" : search
    );

    const today = getLocalToday();

    const allDepartures = getRows(todayResource.data?.departures);

    // Only bookings whose checkout date is exactly today.
    const departures = allDepartures.filter((booking) => {
        const checkoutDate = String(booking.check_out || "").slice(0, 10);
        return checkoutDate === today;
    });

    const inHouse = getRows(inHouseResource.data);

    // Checked-in bookings with checkout dates before today.
    const overdue = inHouse.filter((booking) => {
        const checkoutDate = String(booking.check_out || "").slice(0, 10);

        return (
            booking.booking_status === "CheckedIn" &&
            checkoutDate &&
            checkoutDate < today
        );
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
            count: inHouseResource.meta.total,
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

    const [autoCheckoutBookings, setAutoCheckoutBookings] = useState([]);

    async function runAutoCheckout() {
        if (!canRunAutoCheckout || autoCheckoutLoading) return;

        setAutoCheckoutLoading(true);
        setAutoCheckoutError("");
        setAutoCheckoutResult(null);
        setAutoCheckoutBookings([]);
        setNotice("");
        setShowAutoCheckoutConfirm(false);

        try {
            // Fetch ALL checked-in bookings before auto-checkout.
            // This preserves guest names even for bookings beyond page 1.
            const bookingSnapshot = [];

            const firstResponse = await api.get(
                `/bookings?status=CheckedIn&page=1&limit=${CHECKOUT_PAGE_SIZE}`
            );

            const firstData = firstResponse.data?.data ?? [];
            const firstMeta = firstResponse.data?.meta ?? {};

            bookingSnapshot.push(...firstData);

            const totalPages = Math.max(
                1,
                Number(firstMeta.pages) || 1
            );

            for (let page = 2; page <= totalPages; page++) {
                const pageResponse = await api.get(
                    `/bookings?status=CheckedIn&page=${page}&limit=${CHECKOUT_PAGE_SIZE}`
                );

                const pageData = pageResponse.data?.data ?? [];
                bookingSnapshot.push(...pageData);
            }

            // Save booking details before their status changes.
            setAutoCheckoutBookings(bookingSnapshot);

            const response = await api.post("/bookings/auto-check-out");
            const payload = response?.data ?? response;

            if (!payload?.summary) {
                throw new Error(
                    "The server returned an unexpected auto check-out response."
                );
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
            <div className="relative w-full overflow-hidden rounded-2xl border border-(--border) bg-(--surface) p-5 shadow-sm sm:p-6">
                <div
                    className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full opacity-[0.07] blur-3xl"
                    style={{ background: "var(--hotel-primary)" }}
                />

                <div className="relative flex w-full flex-col justify-between gap-5 lg:flex-row lg:items-center">
                    <div className="min-w-0">
                        <div className="flex items-center gap-2 text-[11px] font-semibold text-(--text-muted)">
                            <span>Front Office</span>
                            <span>/</span>
                            <span style={{ color: "var(--hotel-primary)" }}>
                                Check-out
                            </span>
                        </div>

                        <div className="mt-3 flex items-center gap-3">
                            <div
                                className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border"
                                style={{
                                    color: "var(--hotel-primary)",
                                    background: "color-mix(in srgb, var(--hotel-primary) 10%, var(--surface))",
                                    borderColor: "color-mix(in srgb, var(--hotel-primary) 18%, var(--border))",
                                }}
                            >
                                <LogOut size={23} />
                            </div>

                            <div className="min-w-0">
                                <h1 className="text-2xl font-bold tracking-tight text-(--text-primary) sm:text-3xl">
                                    Check-out Management
                                </h1>

                                <p className="mt-1 text-xs text-(--text-secondary) sm:text-sm">
                                    Manage departures, active stays and overdue check-outs.
                                </p>
                            </div>
                        </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {canRunAutoCheckout && (
                            <button
                                type="button"
                                onClick={() => {
                                    setAutoCheckoutError("");
                                    setShowAutoCheckoutConfirm(true);
                                }}
                                disabled={autoCheckoutLoading}
                                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl px-4 text-xs font-bold text-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-60"
                                style={{ background: "var(--hotel-primary)" }}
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
                            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-(--border) bg-(--surface) px-4 text-xs font-bold text-(--text-secondary) transition hover:bg-(--surface-muted)"
                        >
                            <RefreshCw size={15} />
                            Refresh
                        </button>
                    </div>
                </div>
            </div>

            {/* Summary cards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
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
                    bookings={autoCheckoutBookings}
                    onClose={() => {
                        setAutoCheckoutResult(null);
                        setAutoCheckoutBookings([]);
                    }}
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

                        {activeTab !== "departures" && inHouseResource.isUpdating && (
                            <div className="mt-2 flex items-center gap-2 text-[11px] text-(--text-muted)">
                                <LoaderCircle
                                    size={12}
                                    className="animate-spin text-(--hotel-primary)"
                                />
                                Updating booking results...
                            </div>
                        )}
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
                        {listResource.error && visibleRows.length === 0 ? (
                            <div className="p-4">
                                <ErrorState
                                    message={listResource.error}
                                    onRetry={listResource.reload}
                                />
                            </div>
                        ) : listResource.loading && visibleRows.length === 0 ? (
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

                                {activeTab !== "departures" && inHouseResource.hasMore && (
                                    <div className="flex justify-center border-t border-(--border) px-4 py-4">
                                        <button
                                            type="button"
                                            onClick={inHouseResource.loadMore}
                                            disabled={inHouseResource.loadingMore}
                                            className="inline-flex items-center gap-2 rounded-xl border border-(--border) bg-(--surface) px-5 py-2.5 text-xs font-bold text-(--hotel-primary) transition hover:bg-(--surface-muted) disabled:cursor-not-allowed disabled:opacity-60"
                                        >
                                            {inHouseResource.loadingMore ? (
                                                <>
                                                    <LoaderCircle size={14} className="animate-spin" />
                                                    Loading bookings...
                                                </>
                                            ) : (
                                                "Load more bookings"
                                            )}
                                        </button>
                                    </div>
                                )}

                                {listResource.error && (
                                    <div className="border-t border-(--border) px-4 py-3 text-xs text-red-600">
                                        {listResource.error}
                                        <button
                                            type="button"
                                            onClick={listResource.reload}
                                            className="ml-2 font-bold underline"
                                        >
                                            Retry
                                        </button>
                                    </div>
                                )}
                            </>
                        )}
                    </div>

                    {!listResource.loading && (
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-(--border) px-4 py-3 text-[11px] text-(--text-muted)">
                            <span>
                                Showing {visibleRows.length} bookings
                                {activeTab === "inhouse" && ` of ${inHouseResource.meta.total}`}
                            </span>

                            {activeTab !== "departures" && inHouseResource.isUpdating && (
                                <span className="text-(--hotel-primary)">
                                    Updating...
                                </span>
                            )}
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
