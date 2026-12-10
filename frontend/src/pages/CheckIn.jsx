import { useMemo, useState } from "react";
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

import { useResource } from "../hooks/useResource.js";
import { useAuth } from "../context/useAuth.js";
import BookingDetail from "../components/BookingDetail.jsx";
import { BookingForm } from "../pages/Bookings.jsx";

const CHECK_IN_ROLES = ["Admin", "Manager", "Receptionist"];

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
        Confirmed: "border-amber-200 bg-amber-50 text-amber-700",
        CheckedIn: "border-emerald-200 bg-emerald-50 text-emerald-700",
        CheckedOut: "border-slate-200 bg-slate-100 text-slate-600",
        Cancelled: "border-red-200 bg-red-50 text-red-700",
    };

    return (
        <span
            className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-bold ${styles[status] || "border-(--border) bg-(--surface-muted) text-(--text-secondary)"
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
            Loading check-in information...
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

function BookingRow({ booking, selected, onSelect, canCheckIn }) {
    const status = booking.booking_status;

    return (
        <button
            type="button"
            onClick={onSelect}
            className={`grid w-full grid-cols-1 gap-3 border-b border-(--border) px-4 py-4 text-left transition-colors last:border-b-0 hover:bg-(--surface-muted) sm:grid-cols-[1.5fr_1fr_1fr_1fr_auto] sm:items-center ${selected ? "bg-brand-50/60" : "bg-transparent"
                }`}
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
                <p className="text-[11px] text-(--text-muted)">Check-in</p>
                <p className="mt-1 text-xs font-semibold text-(--text-primary)">
                    {formatDate(booking.check_in)}
                </p>
            </div>

            <div className="flex items-center gap-2">
                <StatusBadge status={status} />
            </div>

            <div className="flex items-center justify-between gap-3 sm:justify-end">
                {status === "Confirmed" && canCheckIn && (
                    <span className="text-[11px] font-bold text-brand-700">
                        Check in
                    </span>
                )}
                <span className="text-xs text-(--text-muted)">View details →</span>
            </div>
        </button>
    );
}



export default function CheckIn() {
    const { user } = useAuth();
    const canCheckIn = CHECK_IN_ROLES.includes(user?.role);

    const [activeTab, setActiveTab] = useState("arrivals");
    const [search, setSearch] = useState("");
    const [openId, setOpenId] = useState(null);
    const [creating, setCreating] = useState(false);
    const [notice, setNotice] = useState("");

    const todayResource = useResource("/bookings/today");
    const pendingResource = useResource("/bookings?status=Confirmed&limit=100");
    const inHouseResource = useResource("/bookings?status=CheckedIn&limit=100");


    const arrivals = getRows(todayResource.data?.arrivals);
    const pending = getRows(pendingResource.data);
    const inHouse = getRows(inHouseResource.data);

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
            count: pending.length,
            rows: pending,
            emptyTitle: "No pending check-ins",
            emptyDescription: "Confirmed reservations will appear here.",
        },
        {
            id: "inhouse",
            label: "In-house Guests",
            count: inHouse.length,
            rows: inHouse,
            emptyTitle: "No in-house guests",
            emptyDescription: "Guests with an active CheckedIn booking will appear here.",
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
        pendingResource.reload();
        inHouseResource.reload();
    };


    const listResource =
        activeTab === "arrivals"
            ? todayResource
            : activeTab === "pending"
                ? pendingResource
                : inHouseResource;

    // const selectedBooking = detailResource.data?.booking ||
    //     detailResource.data?.data ||
    //     detailResource.data;

    return (
        <div className="space-y-6">
            {/* Page heading */}
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <div>
                    <div className="flex items-center gap-2 text-xs font-semibold text-(--text-secondary)">
                        <span>Front Office</span>
                        <span>/</span>
                        <span className="text-brand-700">Check-in</span>
                    </div>
                    <h1 className="mt-2 text-2xl font-bold tracking-tight text-(--text-primary) sm:text-3xl">
                        Check-in Management
                    </h1>
                    <p className="mt-1 text-sm text-(--text-secondary)">
                        Manage today's arrivals, pending check-ins and in-house guests.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {canCheckIn && (
                        <button
                            type="button"
                            onClick={() => setCreating(true)}
                            className="
        inline-flex h-10 items-center justify-center gap-2
        rounded-xl bg-brand-600 px-4
        text-xs font-bold text-white
        shadow-sm transition
        hover:bg-brand-700 active:scale-[0.98]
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
      inline-flex h-10 items-center justify-center gap-2
      rounded-xl border border-(--border)
      bg-(--surface) px-4
      text-xs font-bold text-(--text-secondary)
      transition hover:bg-(--surface-muted)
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
                    value={pendingResource.loading ? "—" : pending.length}
                    description="Reservations awaiting check-in"
                />
                <StatCard
                    icon={BedDouble}
                    label="In-house Guests"
                    value={inHouseResource.loading ? "—" : inHouse.length}
                    description="Currently checked-in bookings"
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
                                <h2 className="text-base font-bold text-(--text-primary)">
                                    Guest movements
                                </h2>
                                <p className="mt-1 text-xs text-(--text-secondary)">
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
                                    className="h-10 w-full rounded-xl border border-(--border) bg-(--surface) pl-9 pr-3 text-xs text-(--text-primary) outline-none transition placeholder:text-(--text-muted) focus:border-brand-500 focus:ring-2 focus:ring-brand-500/10"
                                />
                            </div>
                        </div>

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
