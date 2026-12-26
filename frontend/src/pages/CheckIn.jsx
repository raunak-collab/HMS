import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    AlertCircle,
    BedDouble,
    CalendarCheck,
    CheckCircle2,
    Clock3,
    LoaderCircle,
    Plus,
    RefreshCw,
    Search,
} from "lucide-react";
import { useNavigate } from "react-router-dom";

import { useResource } from "../hooks/useResource.js";
import { useAuth } from "../context/useAuth.js";
import BookingDetail from "../components/BookingDetail.jsx";
import { BookingForm } from "../components/BookingForm.jsx";
import { api, errorMessage } from "../lib/api.js";

const CHECK_IN_ROLES = ["Admin", "Manager", "Receptionist"];



const CHECKIN_PAGE_SIZE = 20;

function usePagedBookings(status, search = "") {
    const [data, setData] = useState([]);
    const [meta, setMeta] = useState({
        page: 1,
        limit: CHECKIN_PAGE_SIZE,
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
    const queryKey = `${refreshKey}::${status}::${normalizedSearch}`;

    const makeParams = useCallback((page) => {
        const params = new URLSearchParams({
            status,
            page: String(page),
            limit: String(CHECKIN_PAGE_SIZE),
        });

        if (normalizedSearch) {
            params.set("search", normalizedSearch);
        }

        return params;
    }, [status, normalizedSearch]);

    // Load page 1 while preserving the currently visible rows.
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
                        limit: CHECKIN_PAGE_SIZE,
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
    }, [queryKey, makeParams, normalizedSearch]);

    // Prefetch the next page silently.
    useEffect(() => {
        if (
            !hasLoaded.current ||
            loading ||
            meta.page >= meta.pages
        ) {
            return;
        }

        const nextPage = meta.page + 1;
        const cacheKey = `${queryKey}:${nextPage}`;

        if (pageCache.current.has(cacheKey)) {
            return;
        }

        const currentRequest = requestId.current;

        const request = api.get(
            `/bookings?${makeParams(nextPage)}`
        ).then((response) => {
            if (currentRequest !== requestId.current) {
                return null;
            }

            const result = {
                data: response.data?.data ?? [],
                meta: response.data?.meta ?? meta,
            };

            pageCache.current.set(cacheKey, result);
            return result;
        }).catch(() => {
            // Prefetch failure should not interrupt the visible list.
            pageCache.current.delete(cacheKey);
            return null;
        });

        pageCache.current.set(cacheKey, request);
    }, [
        queryKey,
        meta.page,
        meta.pages,
        loading,
        makeParams,
    ]);

    const loadMore = useCallback(async () => {
        if (
            loading ||
            loadingMore ||
            meta.page >= meta.pages
        ) {
            return;
        }

        const currentRequest = requestId.current;
        const nextPage = meta.page + 1;
        const cacheKey = `${queryKey}:${nextPage}`;

        setLoadingMore(true);
        setError("");

        try {
            let result = pageCache.current.get(cacheKey);

            // Wait for an existing background prefetch.
            if (result && typeof result.then === "function") {
                result = await result;
            }

            // If prefetch failed or was unavailable, fetch normally.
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

                const newRows = result.data.filter(
                    (booking) => !existingIds.has(booking.booking_id)
                );

                return [...previous, ...newRows];
            });

            setMeta(result.meta);
        } catch (err) {
            if (currentRequest === requestId.current) {
                setError(errorMessage(err));
            }
        } finally {
            if (currentRequest === requestId.current) {
                setLoadingMore(false);
            }
        }
    }, [
        loading,
        loadingMore,
        meta,
        queryKey,
        makeParams,
    ]);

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


function getRows(response) {
    if (Array.isArray(response)) return response;
    if (Array.isArray(response?.data)) return response.data;
    if (Array.isArray(response?.bookings)) return response.bookings;
    return [];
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


function StatusBadge({ status }) {
    const styles = {
        Confirmed: "hms-checkin-status-confirmed",
        CheckedIn: "hms-checkin-status-inhouse",
        CheckedOut: "hms-checkin-status-closed",
        Cancelled: "hms-checkin-status-cancelled",
    };

    return (
        <span
            className={`
                inline-flex items-center gap-1.5 rounded-full border
                px-2.5 py-1 text-[10px] font-bold tracking-wide
                ${styles[status] || "hms-checkin-status-closed"}
            `}
        >
            <span className="h-1.5 w-1.5 rounded-full bg-current" />
            {status || "Unknown"}
        </span>
    );
}

function StatCard({ icon: Icon, label, value, description }) {
    return (
        <div className="
            hms-checkin-panel hms-checkin-hover group
            rounded-2xl p-4 sm:p-5.5
        ">
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <p className="text-sm font-semibold text-(--text-secondary)">
                        {label}
                    </p>

                    <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums text-(--text-primary)">
                        {value}
                    </p>

                    <p className="mt-1 text-xs text-(--text-muted)">
                        {description}
                    </p>
                </div>

                <div className="
                    hms-checkin-brand grid h-11 w-11 shrink-0
                    place-items-center rounded-xl
                    transition-transform duration-200
                    group-hover:scale-105
                ">
                    <Icon size={23} strokeWidth={2} />
                </div>
            </div>
        </div>
    );
}

function LoadingState() {
    return (
        <div className="flex min-h-48 flex-col items-center justify-center gap-3">
            <LoaderCircle
                size={25}
                className="animate-spin text-(--hotel-primary)"
            />
            <p className="text-xs font-medium text-(--text-secondary)">
                Loading check-in information...
            </p>
        </div>
    );
}

function ErrorState({ message, onRetry }) {
    return (
        <div className="
            hms-checkin-error flex flex-col items-center
            justify-center rounded-2xl border px-5 py-8 text-center
        ">
            <div className="
                grid h-11 w-11 place-items-center rounded-xl
                bg-red-500/10 text-red-500
            ">
                <AlertCircle size={23} />
            </div>

            <p className="mt-3 text-sm font-bold text-(--text-primary)">
                Unable to load information
            </p>

            <p className="mt-1 max-w-lg text-xs leading-relaxed text-(--text-secondary)">
                {message || "Something went wrong while loading the bookings."}
            </p>

            <button
                type="button"
                onClick={onRetry}
                className="
                    hms-checkin-focus mt-4 inline-flex items-center gap-2
                    rounded-xl border border-(--border)
                    bg-(--surface-raised) px-4 py-2.5
                    text-xs font-bold text-(--text-primary)
                    transition hover:border-red-400 hover:text-red-500
                "
            >
                <RefreshCw size={13} />
                Try again
            </button>
        </div>
    );
}

function EmptyState({ title, description }) {
    return (
        <div className="flex flex-col items-center justify-center px-5 py-14 text-center">
            <div className="hms-checkin-brand grid h-14 w-14 place-items-center rounded-2xl">
                <CalendarCheck size={24} />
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

function BookingRow({ booking, selected, onSelect, canCheckIn }) {
    const status = booking.booking_status;

    return (
        <button
            type="button"
            onClick={onSelect}
            className={`
                hms-checkin-focus group grid w-full grid-cols-1
                gap-3 border-b border-(--border) px-4 py-4
                text-left transition-colors last:border-b-0
                hover:bg-(--surface-muted)
                sm:grid-cols-[1.5fr_1fr_1fr_1fr_auto]
                sm:items-center
                ${selected ? "hms-checkin-selected" : "bg-transparent"}
            `}
        >
            <div className="min-w-0">
                <p className="truncate text-sm font-bold text-(--text-primary)">
                    {getGuestName(booking)}
                </p>

                <p className="mt-1 text-xs text-(--text-secondary)">
                    <span className="font-semibold text-(--hotel-primary)">
                        {getBookingNumber(booking)}
                    </span>
                    {booking.guest_phone ? ` · ${booking.guest_phone}` : ""}
                </p>
            </div>

            <div>
                <p className="text-[10px] font-medium uppercase tracking-wide text-(--text-muted)">
                    Room
                </p>
                <p className="mt-1 text-xs font-semibold text-(--text-primary)">
                    {getRoomNumber(booking)}
                </p>
            </div>

            <div>
                <p className="text-[10px] font-medium uppercase tracking-wide text-(--text-muted)">
                    Check-in
                </p>
                <p className="mt-1 text-xs font-semibold text-(--text-primary)">
                    {formatDate(booking.check_in)}
                </p>
            </div>

            <div>
                <StatusBadge status={status} />
            </div>

            <div className="flex items-center justify-between gap-3 sm:justify-end">
                {status === "Confirmed" && canCheckIn && (
                    <span className="text-[11px] font-bold text-(--hotel-primary)">
                        Check in
                    </span>
                )}

                <span className="
                    text-[11px] font-medium text-(--text-muted)
                    transition-colors group-hover:text-(--hotel-primary)
                ">
                    View details →
                </span>
            </div>
        </button>
    );
}


export default function CheckIn() {
    const { user } = useAuth();
    const navigate = useNavigate();
    
    const canCheckIn = CHECK_IN_ROLES.includes(user?.role);

    const [activeTab, setActiveTab] = useState("arrivals");
    const [search, setSearch] = useState("");
    const [openId, setOpenId] = useState(null);
    const [creating, setCreating] = useState(false);
    const [notice, setNotice] = useState("");

    const todayResource = useResource("/bookings/today");

    const pendingResource = usePagedBookings(
        "Confirmed",
        activeTab === "pending" ? search : ""
    );

    const inHouseResource = usePagedBookings(
        "CheckedIn",
        activeTab === "inhouse" ? search : ""
    );

    const arrivals = getRows(todayResource.data?.arrivals);
    const pending = pendingResource.data;
    const inHouse = inHouseResource.data;

    const tabs = [
        {
            id: "arrivals",
            label: "Today's Arrivals",
            count: arrivals.length,
            rows: arrivals,
            emptyTitle: "No arrivals scheduled for today",
            emptyDescription: "Today's expected arrivals will appear here.",
        },
        {
            id: "pending",
            label: "Pending Check-ins",
            count: pendingResource.meta.total,
            rows: pending,
            emptyTitle: "No pending check-ins",
            emptyDescription: "Confirmed reservations will appear here.",
        },
        {
            id: "inhouse",
            label: "In-house Guests",
            count: inHouseResource.meta.total,
            rows: inHouse,
            emptyTitle: "No in-house guests",
            emptyDescription: "Guests with an active CheckedIn booking will appear here.",
        },
    ];

    const currentTab = tabs.find((tab) => tab.id === activeTab) || tabs[0];

    const visibleRows = useMemo(() => {
        const term = search.trim().toLowerCase();

        // Pending aur In-house ka search backend database par hota hai.
        if (activeTab !== "arrivals") {
            return currentTab.rows;
        }

        // Today's Arrivals ka existing client-side search preserve.
        if (!term) return currentTab.rows;

        return currentTab.rows.filter((booking) => {
            const values = [
                booking.display_booking_number,
                booking.booking_id,
                booking.guest_name,
                booking.guest_phone,
                booking.guest_email,
                booking.room_number,
            ];

            return values.some((value) =>
                String(value ?? "").toLowerCase().includes(term)
            );
        });
    }, [activeTab, currentTab.rows, search]);

    const refreshAll = () => {
        todayResource.reload();
        pendingResource.reload();
        inHouseResource.reload();
    };


    const listResource =
        activeTab === "arrivals"
            ? todayResource
            : activeTab === "pending"
                ? pendingResource
                : inHouseResource;

    return (
        <div className="space-y-6">

            {/* Page heading */}
            <div className="
    relative isolate overflow-hidden
    flex flex-col justify-between gap-4
    rounded-3xl border border-(--border)
    bg-(--surface-raised) p-5 shadow-sm
    sm:flex-row sm:items-center sm:p-7
">
                {/* Primary decorative glow */}
                <div
                    className="
            pointer-events-none absolute -right-16 -top-24
            -z-10 h-64 w-64 rounded-full blur-3xl
        "
                    style={{
                        background:
                            "color-mix(in srgb, var(--hotel-primary) 18%, transparent)",
                    }}
                />

                {/* Accent decorative glow */}
                <div
                    className="
            pointer-events-none absolute -bottom-24 right-1/4
            -z-10 h-48 w-48 rounded-full blur-3xl
        "
                    style={{
                        background:
                            "color-mix(in srgb, var(--hotel-accent) 15%, transparent)",
                    }}
                />

                {/* Yahan apna existing heading content aur buttons rakho */}
                <div className="relative z-10 min-w-0">
                    <div className="flex items-center gap-2 text-xs font-semibold text-(--text-secondary)">
                        <span>Front Office</span>
                        <span>/</span>
                        <span className="text-(--hotel-primary)">Check-in</span>
                    </div>

                    <h1 className="mt-2 text-2xl font-bold tracking-tight text-(--text-primary) sm:text-[32px]">
                        Check-in Management
                    </h1>

                    <p className="mt-1 text-sm sm:text-[15px] text-(--text-secondary)">
                        Manage today's arrivals, pending check-ins and in-house guests.
                    </p>
                </div>

                <div className="relative z-10 flex shrink-0 flex-wrap items-center gap-2">
                    {canCheckIn && (
                        <button
                            type="button"
                            onClick={() => navigate("/front-office/check-in-guest")}
                            className="
                    inline-flex h-10 items-center justify-center gap-2
                    rounded-xl border border-(--border)
                    bg-(--hotel-primary) px-4
                    text-xs font-bold text-white
                    shadow-sm transition-all duration-200
                    hover:brightness-110 hover:shadow-md
                    active:scale-[0.98]
                "
                        >
                            <Plus size={16} />
                            Check-In
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={refreshAll}
                        className="
                hms-checkin-hover hms-checkin-focus
                inline-flex h-10 items-center justify-center gap-2
                rounded-xl border border-(--border)
                bg-(--surface-raised) px-4
                text-xs font-bold text-(--text-secondary)
                hover:text-(--hotel-primary)
            "
                    >
                        <RefreshCw size={15} />
                        Refresh
                    </button>
                </div>
            </div>

            {/* Summary cards */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                <StatCard
                    icon={CalendarCheck}
                    label="Today's Arrivals"
                    value={todayResource.loading ? "—" : arrivals.length}
                    description="Confirmed stays arriving today"
                />

                <StatCard
                    icon={Clock3}
                    label="Pending Check-ins"
                    value={pendingResource.isUpdating ? "—" : pendingResource.meta.total}
                    description="Total reservations awaiting check-in"
                />

                <StatCard
                    icon={BedDouble}
                    label="In-house Guests"
                    value={inHouseResource.isUpdating ? "—" : inHouseResource.meta.total}
                    description="Total currently checked-in bookings"
                />
            </div>

            {notice && (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
                    <CheckCircle2 size={17} />
                    {notice}
                </div>
            )}

            {/* Main content */}
            <div className="w-full">
                <section className="min-w-0 overflow-hidden rounded-2xl border border-(--border) bg-(--surface) shadow-(--shadow-card)">
                    <div className="border-b border-(--border) p-4 sm:p-5">
                        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
                            <div>
                                <h2 className="text-[17px] font-bold text-(--text-primary)">
                                    Guest movements
                                </h2>
                                <p className="mt-1 text-[13px] text-(--text-secondary)">
                                    Select a booking to view its details and available action.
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
                                    className="
                                    bg-(--surface-raised) pl-9 pr-3
                                    text-xs text-(--text-primary)
                                    outline-none transition-all
                                    placeholder:text-(--text-muted)
                                    focus:border-(--hotel-primary)
                                    focus:ring-2 focus:ring-(--hotel-primary)/15
                                    h-10 w-full rounded-xl border border-(--border)
                                    "
                                />
                            </div>
                        </div>

                        {activeTab !== "arrivals" && listResource.isUpdating && (
                            <div className="mt-2 flex items-center gap-2 text-[11px] text-(--text-muted)">
                                <LoaderCircle
                                    size={12}
                                    className="animate-spin text-(--hotel-primary)"
                                />
                                Updating booking results...
                            </div>
                        )}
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
                                    className={`
                        px-3 pb-3 text-xs font-bold transition-colors
                        relative flex shrink-0 items-center gap-2
              ${activeTab === tab.id
                                            ? "hms-checkin-tab-active"
                                            : "text-(--text-secondary) hover:text-(--text-primary)"
                                        }
                         `}

                                >
                                    {tab.label}
                                    <span

                                        className={`
    rounded-full border px-2 py-0.5 text-[10px] font-bold
    ${activeTab === tab.id
                                                ? "hms-checkin-brand"
                                                : "border-(--border) bg-(--surface-muted) text-(--text-muted)"
                                            }
`}

                                    >
                                        {tab.count}
                                    </span>
                                    <span className={`absolute inset-x-3 bottom-0 h-0.5 rounded-full ${activeTab === tab.id ? "bg-(--hotel-primary)" : "bg-transparent"
                                        }`} />
                                </button>
                            ))}
                        </div>
                    </div>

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
                                title={search ? "No matching bookings" : currentTab.emptyTitle}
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
                                    <span>Arrival</span>
                                    <span>Status</span>
                                    <span>Action</span>
                                </div>
                                {visibleRows.map((booking) => (
                                    <BookingRow
                                        key={booking.booking_id}
                                        booking={booking}
                                        selected={false}
                                        onSelect={() => {
                                            setOpenId(booking.booking_id);
                                            setNotice("");
                                        }}
                                        canCheckIn={canCheckIn}
                                    />
                                ))}

                                {activeTab !== "arrivals" && listResource.hasMore && (
                                    <div className="flex flex-col items-center gap-2 border-t border-(--border) p-4">
                                        <button
                                            type="button"
                                            onClick={listResource.loadMore}
                                            disabled={listResource.loadingMore}
                                            className="
                hms-checkin-focus hms-checkin-hover
                inline-flex h-10 min-w-40 items-center justify-center gap-2
                rounded-xl border border-(--border)
                bg-(--surface-raised) px-5
                text-xs font-bold text-(--hotel-primary)
                disabled:cursor-not-allowed disabled:opacity-50
            "
                                        >
                                            {listResource.loadingMore ? (
                                                <>
                                                    <LoaderCircle size={15} className="animate-spin" />
                                                    Loading...
                                                </>
                                            ) : (
                                                "Load More"
                                            )}
                                        </button>

                                        <span className="text-[10px] text-(--text-muted)">
                                            {visibleRows.length} of {currentTab.count} bookings loaded
                                        </span>
                                    </div>
                                )}

                                {activeTab !== "arrivals" && listResource.error && !listResource.loading && (
                                    <div className="px-4 pb-4 text-center text-xs text-red-500">
                                        {listResource.error}
                                    </div>
                                )}
                            </>
                        )}
                    </div>

                    {!listResource.loading && !listResource.error && (
                        <div className="border-t border-(--border) px-4 py-3 text-xs text-(--text-muted)">
                            Showing {visibleRows.length} of {currentTab.count} bookings
                        </div>
                    )}
                </section>
            </div>
            {/* Existing Reservations booking detail modal */}
            {openId && (
                <BookingDetail
                    bookingId={openId}
                    onClose={() => setOpenId(null)}
                    onChanged={refreshAll}
                />
            )}

            {/* Existing booking creation form */}
            {creating && (
                <BookingForm
                    onClose={() => setCreating(false)}
                    checkIn={true}
                    onSaved={(id, action, checkinError) => {
                        setCreating(false);
                        refreshAll();
                        setOpenId(id);

                        if (checkinError) {
                            setNotice(
                                `Booking created, but check-in could not be completed: ${checkinError}`
                            );
                        } else {
                            setNotice("Booking created successfully.");
                        }
                    }}
                />
            )}
        </div>
    );
}
