import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
    ArrowRight,
    CalendarDays,
    CheckCircle2,
    Clock3,
    Hotel,
    MapPin,
    Minus,
    Plus,
    Search,
    ShieldCheck,
    Users,
} from "lucide-react";

import {
    formatPrice,
    getNights,
    getPublicAvailability,
    getPublicError,
    getPublicHotel,
    createPublicReservation
} from "../../lib/publicBooking.js";

function localDate(offset = 0) {
    const date = new Date();
    date.setDate(date.getDate() + offset);

    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
}


function normalizeHotel(data) {
    const hotel = data?.hotel ?? data ?? {};

    const policy =
        data?.booking_policy ??
        hotel?.booking_policy ??
        {};

    return {
        name: hotel.hotel_name || hotel.name || "Welcome",
        slug: hotel.slug || "",
        logo: hotel.logo_url || "",
        address: hotel.hotel_address || hotel.address || "",
        phone: hotel.hotel_phone || hotel.phone || "",
        state: hotel.state || "",
        primary: hotel.primary_color || "#358D8C",
        accent: hotel.accent_color || "#50AAA7",

        bookingPolicy: {
            confirmation_mode:
                policy.confirmation_mode ??
                hotel.public_confirmation_mode ??
                null,

            payment_mode:
                policy.payment_mode ??
                hotel.public_payment_mode ??
                null,

            deposit_percent:
                policy.deposit_percent ??
                hotel.public_deposit_percent ??
                0,

            booking_window_days:
                policy.booking_window_days ??
                hotel.public_booking_window_days ??
                null,

            max_rooms_per_booking: Number(
                policy.max_rooms_per_booking ??
                hotel.public_max_rooms_per_booking ??
                10
            ),
        },
    };
}


function Counter({ label, value, min = 0, max = 20, onChange }) {
    return (
        <div className="flex items-center justify-between gap-4 py-3">
            <span className="text-sm font-medium text-slate-700">{label}</span>

            <div className="flex items-center gap-3">
                <button
                    type="button"
                    disabled={value <= min}
                    onClick={() => onChange(Math.max(min, value - 1))}
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-30"
                    aria-label={`Decrease ${label}`}
                >
                    <Minus size={14} />
                </button>

                <span className="w-5 text-center text-sm font-semibold tabular-nums">
                    {value}
                </span>

                <button
                    type="button"
                    disabled={value >= max}
                    onClick={() => onChange(Math.min(max, value + 1))}
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-30"
                    aria-label={`Increase ${label}`}
                >
                    <Plus size={14} />
                </button>
            </div>
        </div>
    );
}


function RoomTypeCard({
    item,
    nights,
    selectedRoomItems,
    onSelectRate,
    remainingSlots,
}) {
    const plans = item.rate_plans || [];

    const available = Number(item.available_rooms ?? 0);

    const selectedForType = selectedRoomItems.filter(
        (room) => room.room_type === item.room_type
    ).length;

    return (
        <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
            <div className="flex h-40 items-center justify-center bg-linear-to-br from-slate-100 to-slate-200">
                <Hotel size={42} className="text-slate-400" />
            </div>

            <div className="p-5">
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <h3 className="text-lg font-semibold text-slate-900">
                            {item.room_type}
                        </h3>
                        <p className="mt-1 text-sm text-slate-500">
                            {available} rooms available
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                            Maximum {item.maximum_capacity} guests per room
                        </p>
                    </div>

                    <span className="rounded-lg bg-slate-50 p-2 text-slate-500">
                        <Users size={19} />
                    </span>
                </div>

                <div className="my-4 border-t border-slate-100" />

                {plans.length > 0 ? (
                    <div className="space-y-3">
                        {plans.map((plan) => {
                            const planCount = selectedRoomItems.filter(
                                (room) => room.rate_plan_id === plan.rate_plan_id
                            ).length;

                            const canAdd =
                                remainingSlots > 0 &&
                                selectedForType < available;

                            return (
                                <div
                                    key={plan.rate_plan_id}
                                    className="rounded-xl border border-slate-200 p-3"
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <div>
                                            <p className="text-sm font-semibold text-slate-800">
                                                {plan.name}
                                            </p>

                                            <p className="mt-1 text-xs text-slate-500">
                                                {(plan.meal_plan || "RoomOnly").replaceAll("_", " ")}
                                            </p>

                                            <p className="mt-1 text-xs text-slate-500">
                                                {plan.cancellation_type}
                                                {plan.cancellation_hours > 0
                                                    ? ` · ${plan.cancellation_hours} hours`
                                                    : ""}
                                            </p>
                                        </div>

                                        <div className="text-right">
                                            <p className="text-base font-bold text-slate-900">
                                                {formatPrice(plan.room_total)}
                                            </p>
                                            <p className="text-xs text-slate-500">
                                                {nights} night{nights === 1 ? "" : "s"}
                                            </p>
                                        </div>
                                    </div>

                                    <button
                                        type="button"
                                        disabled={!canAdd}
                                        onClick={() => onSelectRate(item, plan)}
                                        className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white transition disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
                                        style={
                                            canAdd
                                                ? { background: "var(--public-primary)" }
                                                : undefined
                                        }
                                    >
                                        <Plus size={15} />
                                        {planCount > 0
                                            ? `Add another (${planCount} selected)`
                                            : "Select this rate"}
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                ) : (
                    <p className="text-sm text-slate-500">
                        No public rates are currently available.
                    </p>
                )}
            </div>
        </article>
    );
}


export default function PublicHotel() {
    const { slug } = useParams();
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();

    const [hotel, setHotel] = useState(null);
    const [hotelLoading, setHotelLoading] = useState(true);
    const [hotelError, setHotelError] = useState("");
    const [selectedRoomItems, setSelectedRoomItems] = useState([]);

    const [checkIn, setCheckIn] = useState(
        searchParams.get("check_in") || localDate(1)
    );
    const [checkOut, setCheckOut] = useState(
        searchParams.get("check_out") || localDate(2)
    );
    const [adults, setAdults] = useState(
        Number(searchParams.get("adults") || 2)
    );
    const [children, setChildren] = useState(
        Number(searchParams.get("children") || 0)
    );
    const [rooms, setRooms] = useState(
        Number(searchParams.get("rooms") || 1)
    );

    const [availability, setAvailability] = useState(null);
    const [availabilityLoading, setAvailabilityLoading] = useState(false);
    const [availabilityError, setAvailabilityError] = useState("");
    const [searched, setSearched] = useState(false);

    const [bookingStep, setBookingStep] = useState("selection");

    const [guestDetails, setGuestDetails] = useState({
        full_name: "",
        phone: "",
        email: "",
        address: "",
    });

    const [submitting, setSubmitting] = useState(false);
    const [bookingError, setBookingError] = useState("");
    const [confirmedReservation, setConfirmedReservation] = useState(null);

    const nights = useMemo(
        () => getNights(checkIn, checkOut),
        [checkIn, checkOut]
    );

    const bookingPolicy = hotel?.bookingPolicy || {};

    const maxRoomsAllowed = Math.min(
        20,
        Math.max(
            1,
            Number(bookingPolicy.max_rooms_per_booking) || 10
        )
    );

    const onlineBookingAllowed =
        bookingPolicy.confirmation_mode === "Instant" &&
        bookingPolicy.payment_mode === "None";


    useEffect(() => {
        let active = true;

        async function loadHotel() {
            setHotelLoading(true);
            setHotelError("");

            try {
                const data = await getPublicHotel(slug);

                if (active) {
                    setHotel(normalizeHotel(data));
                }
            } catch (error) {
                if (active) {
                    setHotelError(getPublicError(error));
                }
            } finally {
                if (active) {
                    setHotelLoading(false);
                }
            }
        }

        loadHotel();

        return () => {
            active = false;
        };
    }, [slug]);

    useEffect(() => {
        const queryCheckIn = searchParams.get("check_in");
        const queryCheckOut = searchParams.get("check_out");

        if (!queryCheckIn || !queryCheckOut) return;

        setCheckIn(queryCheckIn);
        setCheckOut(queryCheckOut);
        setAdults(Number(searchParams.get("adults") || 2));
        setChildren(Number(searchParams.get("children") || 0));
        setRooms(Number(searchParams.get("rooms") || 1));

        // Old selections must not carry over to a new search.
        setSelectedRoomItems([]);
        setBookingStep("selection");
        setConfirmedReservation(null);
        setBookingError("");
        setAvailabilityError("");
    }, [searchParams]);

    useEffect(() => {
        const queryCheckIn = searchParams.get("check_in");
        const queryCheckOut = searchParams.get("check_out");

        if (!queryCheckIn || !queryCheckOut) return;

        let active = true;

        async function loadAvailability() {
            setAvailabilityLoading(true);
            setAvailabilityError("");
            setSearched(true);

            try {
                const data = await getPublicAvailability(slug, {
                    check_in: queryCheckIn,
                    check_out: queryCheckOut,
                    adults: Number(searchParams.get("adults") || 2),
                    children: Number(searchParams.get("children") || 0),
                    rooms: Number(searchParams.get("rooms") || 1),
                });

                if (active) {
                    setAvailability(data);
                }
            } catch (error) {
                if (active) {
                    setAvailability(null);
                    setAvailabilityError(getPublicError(error));
                }
            } finally {
                if (active) {
                    setAvailabilityLoading(false);
                }
            }
        }

        loadAvailability();

        return () => {
            active = false;
        };
    }, [slug, searchParams]);

    function handleSearch(event) {
        event.preventDefault();

        if (!checkIn || !checkOut) {
            setAvailabilityError("Please select your check-in and check-out dates.");
            return;
        }

        if (getNights(checkIn, checkOut) <= 0) {
            setAvailabilityError("Check-out must be after check-in.");
            return;
        }


        if (adults < rooms) {
            setAvailabilityError("At least one adult is required per room.");
            return;
        }


        if (rooms > maxRoomsAllowed) {
            setAvailabilityError(
                `This hotel accepts a maximum of ${maxRoomsAllowed} rooms per booking.`
            );
            return;
        }

        if (!onlineBookingAllowed) {
            setAvailabilityError(
                "Online reservations are currently unavailable. Please contact the hotel directly."
            );
            return;
        }

        const params = new URLSearchParams({
            check_in: checkIn,
            check_out: checkOut,
            adults: String(adults),
            children: String(children),
            rooms: String(rooms),
        });

        navigate(`/book/${encodeURIComponent(slug)}/rooms?${params.toString()}`);
    }

    function handleSelectRate(item, plan) {
        if (selectedRoomItems.length >= rooms) return;

        const selectedForType = selectedRoomItems.filter(
            (room) => room.room_type === item.room_type
        ).length;

        if (selectedForType >= Number(item.available_rooms || 0)) return;

        setSelectedRoomItems((previous) => [
            ...previous,
            {
                room_type: item.room_type,
                rate_plan_id: plan.rate_plan_id,
                rate_plan_name: plan.name,
                meal_plan: plan.meal_plan,
                cancellation_type: plan.cancellation_type,
                room_total: Number(plan.room_total),
                maximum_capacity: Number(item.maximum_capacity || 1),
                room_capacities: (item.room_capacities || []).map(Number),
            },
        ]);
    }

    function handleRemoveRoom(index) {
        setSelectedRoomItems((previous) =>
            previous.filter((_, i) => i !== index)
        );
    }

    const remainingSlots = Math.max(0, rooms - selectedRoomItems.length);

    const selectedTotal = selectedRoomItems.reduce(
        (total, room) => total + room.room_total,
        0
    );


    function distributeGuests() {
        if (selectedRoomItems.length !== rooms) {
            throw new Error(`Please select all ${rooms} rooms.`);
        }

        if (adults < rooms) {
            throw new Error("At least one adult is required per room.");
        }

        // Build capacity slots for each selected room type.
        const capacitySlots = [];

        selectedRoomItems.forEach((room, index) => {
            const capacities = room.room_capacities || [];

            const capacity = capacities.length
                ? capacities.shift()
                : room.maximum_capacity;

            if (!Number.isFinite(capacity) || capacity < 1) {
                throw new Error(
                    `Valid room capacity is unavailable for ${room.room_type}. Please search again.`
                );
            }

            capacitySlots.push({
                originalIndex: index,
                capacity,
                adults: 1,
                children: 0,
            });
        });

        // Allocate remaining guests into the largest eligible capacities.
        const allocationOrder = [...capacitySlots].sort(
            (a, b) => b.capacity - a.capacity
        );

        let remainingAdults = adults - rooms;

        for (const slot of allocationOrder) {
            const available = slot.capacity - slot.adults;
            const assigned = Math.min(available, remainingAdults);

            slot.adults += assigned;
            remainingAdults -= assigned;
        }

        if (remainingAdults > 0) {
            throw new Error(
                "Selected rooms do not have enough adult capacity."
            );
        }

        let remainingChildren = children;

        for (const slot of allocationOrder) {
            const available =
                slot.capacity - slot.adults - slot.children;

            const assigned = Math.min(available, remainingChildren);

            slot.children += assigned;
            remainingChildren -= assigned;
        }

        if (remainingChildren > 0) {
            throw new Error(
                "Selected rooms do not have enough total guest capacity."
            );
        }

        // Preserve selected room indexes.
        return capacitySlots
            .sort((a, b) => a.originalIndex - b.originalIndex)
            .map((slot) => ({
                adults: slot.adults,
                children: slot.children,
                totalGuests: slot.adults + slot.children,
                capacity: slot.capacity,
            }));
    }


    async function handleConfirmBooking(event) {
        event.preventDefault();
        setBookingError("");

        if (!onlineBookingAllowed) {
            setBookingError(
                "Online reservations are currently unavailable. Please contact the hotel directly."
            );
            return;
        }

        if (rooms > maxRoomsAllowed) {
            setBookingError(
                `This hotel accepts a maximum of ${maxRoomsAllowed} rooms per booking.`
            );
            return;
        }

        try {
            const allocations = distributeGuests();

            setSubmitting(true);

            const payload = {
                guest: {
                    full_name: guestDetails.full_name.trim(),
                    phone: guestDetails.phone.trim(),
                    email: guestDetails.email.trim(),
                    address: guestDetails.address.trim(),
                },

                check_in: checkIn,
                check_out: checkOut,


                rooms: selectedRoomItems
                    .map((room, index) => ({
                        room_type: room.room_type,
                        rate_plan_id: room.rate_plan_id,
                        adults: allocations[index].adults,
                        children: allocations[index].children,
                        special_request: "",
                        totalGuests: allocations[index].totalGuests,
                    }))
                    // Backend allocates the smallest suitable room first.
                    // Therefore allocate higher-capacity requirements first.
                    .sort((a, b) => b.totalGuests - a.totalGuests)
                    .map(({ totalGuests, ...room }) => room),
            };

            const response = await createPublicReservation(slug, payload);

            const reservation = response.reservation ?? response;

            setConfirmedReservation(reservation);
            setBookingStep("success");
        } catch (error) {
            setBookingError(
                error.response?.data?.message ||
                error.message ||
                getPublicError(error)
            );
        } finally {
            setSubmitting(false);
        }
    }

    const primary = hotel?.primary || "#358D8C";
    const accent = hotel?.accent || "#50AAA7";

    if (hotelLoading) {
        return (
            <main className="flex min-h-screen items-center justify-center bg-slate-50">
                <div className="text-center">
                    <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-teal-700" />
                    <p className="mt-4 text-sm text-slate-500">Loading hotel...</p>
                </div>
            </main>
        );
    }

    if (hotelError || !hotel) {
        return (
            <main className="flex min-h-screen items-center justify-center bg-slate-50 px-5">
                <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
                    <Hotel className="mx-auto text-slate-400" size={38} />
                    <h1 className="mt-4 text-xl font-semibold text-slate-900">
                        Hotel unavailable
                    </h1>
                    <p className="mt-2 text-sm text-slate-500">
                        {hotelError || "This hotel booking page is not available."}
                    </p>
                </div>
            </main>
        );
    }

    const roomTypes = availability?.room_types || [];

    return (
        <div
            className="min-h-screen bg-[#f7f8fa] text-slate-900"
            style={{
                "--public-primary": primary,
                "--public-accent": accent,
            }}
        >
            <header className="border-b border-slate-200 bg-white">
                <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-4 lg:px-8">
                    <div className="flex min-w-0 items-center gap-3">
                        {hotel.logo ? (
                            <img
                                src={hotel.logo}
                                alt={`${hotel.name} logo`}
                                className="h-12 w-12 rounded-xl border border-slate-100 object-contain"
                            />
                        ) : (
                            <div
                                className="flex h-12 w-12 items-center justify-center rounded-xl text-lg font-bold text-white"
                                style={{ background: primary }}
                            >
                                {hotel.name.slice(0, 1).toUpperCase()}
                            </div>
                        )}

                        <div className="min-w-0">
                            <p className="truncate text-base font-bold text-slate-900">
                                {hotel.name}
                            </p>
                            <p className="text-xs text-slate-500">
                                Official hotel booking
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-col gap-2 sm:flex-row">
                        {hotel.phone && (
                            <a
                                href={`tel:${hotel.phone}`}
                                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                            >
                                Contact hotel
                            </a>
                        )}

                        <a
                            href={`/book/${encodeURIComponent(slug)}/lookup`}
                            className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                        >
                            Find my booking
                        </a>
                    </div>

                </div>
            </header>

            <main>
                <section
                    className="relative overflow-hidden"
                    style={{
                        background: `linear-gradient(115deg, ${primary}, ${accent})`,
                    }}
                >
                    <div className="absolute -right-20 -top-28 h-80 w-80 rounded-full border-45 border-white/10" />
                    <div className="absolute -bottom-36 left-1/3 h-80 w-80 rounded-full border-55 border-white/10" />

                    <div className="relative mx-auto max-w-7xl px-5 py-16 lg:px-8 lg:py-24">
                        <div className="max-w-2xl">
                            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-white/75">
                                Welcome to {hotel.name}
                            </p>

                            <h1 className="mt-4 text-4xl font-bold tracking-tight text-white sm:text-5xl lg:text-6xl">
                                Your next stay starts here.
                            </h1>

                            <p className="mt-5 max-w-xl text-base leading-7 text-white/85">
                                Discover your perfect room, explore available rates and book
                                your stay directly with the hotel.
                            </p>

                            <div className="mt-8 flex flex-wrap gap-5 text-sm text-white/90">
                                <span className="flex items-center gap-2">
                                    <ShieldCheck size={18} /> Direct booking
                                </span>
                                <span className="flex items-center gap-2">
                                    <CheckCircle2 size={18} /> Live availability
                                </span>

                                <span className="flex items-center gap-2">
                                    <Clock3 size={18} />
                                    {onlineBookingAllowed
                                        ? "Instant confirmation"
                                        : "Online booking currently unavailable"}
                                </span>
                            </div>
                        </div>
                    </div>
                </section>

                <section className="relative z-10 mx-auto -mt-8 max-w-7xl px-5 lg:px-8">
                    <form
                        onSubmit={handleSearch}
                        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xl shadow-slate-900/5 lg:p-6"
                    >
                        <div className="mb-5 flex items-center gap-2">
                            <Search size={19} style={{ color: primary }} />
                            <h2 className="text-base font-semibold text-slate-900">
                                Find your stay
                            </h2>
                        </div>

                        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                            <label className="block">
                                <span className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                                    <CalendarDays size={15} /> Check-in
                                </span>
                                <input
                                    type="date"
                                    min={localDate(0)}
                                    value={checkIn}
                                    onChange={(event) => setCheckIn(event.target.value)}
                                    required
                                    className="h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-medium outline-none transition focus:border-teal-600 focus:bg-white"
                                />
                            </label>

                            <label className="block">
                                <span className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                                    <CalendarDays size={15} /> Check-out
                                </span>
                                <input
                                    type="date"
                                    min={checkIn || localDate(0)}
                                    value={checkOut}
                                    onChange={(event) => setCheckOut(event.target.value)}
                                    required
                                    className="h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-medium outline-none transition focus:border-teal-600 focus:bg-white"
                                />
                            </label>

                            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3">
                                <Counter
                                    label="Adults"
                                    value={adults}
                                    min={1}
                                    max={100}
                                    onChange={setAdults}
                                />
                            </div>

                            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3">
                                <Counter
                                    label="Children"
                                    value={children}
                                    min={0}
                                    max={100}
                                    onChange={setChildren}
                                />
                            </div>

                            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3">
                                <Counter
                                    label="Rooms"
                                    value={rooms}
                                    min={1}
                                    max={maxRoomsAllowed}
                                    onChange={setRooms}
                                />
                            </div>
                        </div>

                        <div className="mt-5 flex flex-col items-start justify-between gap-4 border-t border-slate-100 pt-5 sm:flex-row sm:items-center">
                            <p className="text-sm text-slate-500">
                                {nights > 0
                                    ? `${nights} night${nights === 1 ? "" : "s"} · ${rooms} room${rooms === 1 ? "" : "s"} · ${adults + children} guest${adults + children === 1 ? "" : "s"}`
                                    : "Choose your dates to continue"}
                            </p>

                            <button
                                type="submit"
                                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl px-7 text-sm font-semibold text-white shadow-sm transition hover:brightness-95 sm:w-auto"
                                style={{ background: primary }}
                            >
                                <Search size={17} />
                                Search availability
                                <ArrowRight size={16} />
                            </button>
                        </div>

                        {availabilityError && (
                            <p className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
                                {availabilityError}
                            </p>
                        )}
                    </form>
                </section>

                <section className="mx-auto max-w-7xl px-5 py-14 lg:px-8">
                    <div className="flex flex-wrap items-end justify-between gap-4">
                        <div>
                            <p
                                className="text-xs font-bold uppercase tracking-[0.18em]"
                                style={{ color: primary }}
                            >
                                Explore your options
                            </p>
                            <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                                Available rooms
                            </h2>
                            <p className="mt-2 text-sm text-slate-500">
                                Choose your dates to discover available rooms and rates.
                            </p>
                        </div>

                        {hotel.address && (
                            <p className="flex items-center gap-2 text-sm text-slate-500">
                                <MapPin size={16} />
                                {hotel.address}
                            </p>
                        )}
                    </div>

                    {availabilityLoading && (
                        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                            {[1, 2, 3].map((item) => (
                                <div
                                    key={item}
                                    className="h-80 animate-pulse rounded-2xl bg-slate-200"
                                />
                            ))}
                        </div>
                    )}

                    {!availabilityLoading && availabilityError && (
                        <div className="mt-8 rounded-2xl border border-red-100 bg-red-50 p-6 text-sm text-red-700">
                            {availabilityError}
                        </div>
                    )}

                    {!availabilityLoading && searched && !availabilityError && (
                        roomTypes.length > 0 ? (
                            <>
                                <p className="mt-6 text-sm text-slate-500">
                                    {roomTypes.length} room type{roomTypes.length === 1 ? "" : "s"} found
                                    {availability?.nights ? ` · ${availability.nights} nights` : ""}
                                </p>

                                <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                                    {roomTypes.map((item) => (
                                        <RoomTypeCard
                                            key={item.room_type}
                                            item={item}
                                            nights={availability?.nights || nights}
                                            selectedRoomItems={selectedRoomItems}
                                            onSelectRate={handleSelectRate}
                                            remainingSlots={remainingSlots}
                                        />
                                    ))}
                                </div>
                                {selectedRoomItems.length > 0 && (
                                    <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                                        <div className="flex flex-wrap items-center justify-between gap-3">
                                            <div>
                                                <h3 className="text-lg font-bold text-slate-900">
                                                    Your selected rooms
                                                </h3>
                                                <p className="mt-1 text-sm text-slate-500">
                                                    {selectedRoomItems.length} of {rooms} rooms selected
                                                </p>
                                            </div>

                                            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
                                                {remainingSlots} remaining
                                            </span>
                                        </div>

                                        <div className="mt-5 divide-y divide-slate-100">
                                            {selectedRoomItems.map((room, index) => (
                                                <div
                                                    key={`${room.rate_plan_id}-${index}`}
                                                    className="flex flex-wrap items-center justify-between gap-3 py-4"
                                                >
                                                    <div>
                                                        <p className="text-sm font-semibold text-slate-800">
                                                            Room {index + 1} · {room.room_type}
                                                        </p>
                                                        <p className="mt-1 text-xs text-slate-500">
                                                            {room.rate_plan_name} · {room.meal_plan}
                                                        </p>
                                                    </div>

                                                    <div className="flex items-center gap-4">
                                                        <span className="text-sm font-bold text-slate-900">
                                                            {formatPrice(room.room_total)}
                                                        </span>

                                                        <button
                                                            type="button"
                                                            onClick={() => handleRemoveRoom(index)}
                                                            className="rounded-lg px-3 py-2 text-xs font-semibold text-red-600 transition hover:bg-red-50"
                                                        >
                                                            Remove
                                                        </button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>

                                        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-5">
                                            <div>
                                                <p className="text-xs text-slate-500">Total room amount</p>
                                                <p className="mt-1 text-2xl font-bold text-slate-900">
                                                    {formatPrice(selectedTotal)}
                                                </p>
                                            </div>

                                            <button
                                                type="button"
                                                disabled={selectedRoomItems.length !== rooms}
                                                onClick={() => {
                                                    setBookingError("");
                                                    setBookingStep("guest");
                                                }}
                                                className="flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-semibold text-white transition disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
                                                style={
                                                    selectedRoomItems.length === rooms
                                                        ? { background: primary }
                                                        : undefined
                                                }
                                            >
                                                Continue <ArrowRight size={16} />
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </>
                        ) : (
                            <div className="mt-8 rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center">
                                <Hotel className="mx-auto text-slate-300" size={38} />
                                <h3 className="mt-4 text-lg font-semibold text-slate-800">
                                    No rooms available
                                </h3>
                                <p className="mt-2 text-sm text-slate-500">
                                    Try different dates or reduce the number of guests or rooms.
                                </p>
                            </div>
                        )
                    )}

                    {!availabilityLoading && !searched && (
                        <div className="mt-8 grid gap-4 sm:grid-cols-3">
                            {[
                                ["Live availability", "Check available rooms for your dates."],
                                ["Flexible rate choices", "Compare available public rate plans."],
                                ["Direct reservations", "Book directly with the hotel."],
                            ].map(([title, description]) => (
                                <div
                                    key={title}
                                    className="rounded-2xl border border-slate-200 bg-white p-5"
                                >
                                    <CheckCircle2 size={21} style={{ color: primary }} />
                                    <h3 className="mt-3 font-semibold text-slate-800">{title}</h3>
                                    <p className="mt-1 text-sm leading-6 text-slate-500">
                                        {description}
                                    </p>
                                </div>
                            ))}
                        </div>
                    )}
                </section>

                {bookingStep === "guest" && (
                    <section className="mx-auto max-w-7xl px-5 pb-14 lg:px-8">
                        <div className="grid gap-6 lg:grid-cols-[1.3fr_0.7fr]">

                            <form
                                onSubmit={handleConfirmBooking}
                                className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
                            >
                                <h2 className="text-2xl font-bold text-slate-900">
                                    Guest details
                                </h2>

                                <p className="mt-2 text-sm text-slate-500">
                                    Enter the primary guest details for your reservation.
                                </p>

                                <div className="mt-6 space-y-4">

                                    <label className="block">
                                        <span className="mb-2 block text-sm font-medium text-slate-700">
                                            Full name *
                                        </span>

                                        <input
                                            type="text"
                                            required
                                            maxLength={100}
                                            value={guestDetails.full_name}
                                            onChange={(e) =>
                                                setGuestDetails((prev) => ({
                                                    ...prev,
                                                    full_name: e.target.value,
                                                }))
                                            }
                                            placeholder="Enter full name"
                                            className="h-12 w-full rounded-xl border border-slate-200 px-4 text-sm outline-none focus:border-teal-600"
                                        />
                                    </label>

                                    <label className="block">
                                        <span className="mb-2 block text-sm font-medium text-slate-700">
                                            Phone number *
                                        </span>

                                        <input
                                            type="tel"
                                            required
                                            maxLength={25}
                                            value={guestDetails.phone}
                                            onChange={(e) =>
                                                setGuestDetails((prev) => ({
                                                    ...prev,
                                                    phone: e.target.value,
                                                }))
                                            }
                                            placeholder="+91 9876543210"
                                            className="h-12 w-full rounded-xl border border-slate-200 px-4 text-sm outline-none focus:border-teal-600"
                                        />
                                    </label>

                                    <label className="block">
                                        <span className="mb-2 block text-sm font-medium text-slate-700">
                                            Email address
                                        </span>

                                        <input
                                            type="email"
                                            maxLength={150}
                                            value={guestDetails.email}
                                            onChange={(e) =>
                                                setGuestDetails((prev) => ({
                                                    ...prev,
                                                    email: e.target.value,
                                                }))
                                            }
                                            placeholder="guest@example.com"
                                            className="h-12 w-full rounded-xl border border-slate-200 px-4 text-sm outline-none focus:border-teal-600"
                                        />
                                    </label>

                                    <label className="block">
                                        <span className="mb-2 block text-sm font-medium text-slate-700">
                                            Address
                                        </span>

                                        <textarea
                                            rows={3}
                                            maxLength={500}
                                            value={guestDetails.address}
                                            onChange={(e) =>
                                                setGuestDetails((prev) => ({
                                                    ...prev,
                                                    address: e.target.value,
                                                }))
                                            }
                                            placeholder="Enter your address"
                                            className="w-full rounded-xl border border-slate-200 p-4 text-sm outline-none focus:border-teal-600"
                                        />
                                    </label>
                                </div>

                                {bookingError && (
                                    <div className="mt-5 rounded-xl border border-red-100 bg-red-50 p-4 text-sm text-red-700">
                                        {bookingError}
                                    </div>
                                )}

                                <div className="mt-6 flex flex-wrap gap-3">
                                    <button
                                        type="button"
                                        onClick={() => setBookingStep("selection")}
                                        disabled={submitting}
                                        className="rounded-xl border border-slate-200 px-5 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                                    >
                                        Back
                                    </button>

                                    <button
                                        type="submit"
                                        disabled={submitting}
                                        className="flex flex-1 items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold text-white disabled:opacity-60"
                                        style={{ background: primary }}
                                    >
                                        {submitting ? "Confirming reservation..." : "Confirm booking"}
                                        {!submitting && <ArrowRight size={16} />}
                                    </button>
                                </div>
                            </form>

                            <aside className="h-fit rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                                <h3 className="text-lg font-bold text-slate-900">
                                    Booking summary
                                </h3>

                                <div className="mt-4 space-y-3 text-sm">
                                    <div className="flex justify-between gap-3">
                                        <span className="text-slate-500">Check-in</span>
                                        <strong>{checkIn}</strong>
                                    </div>

                                    <div className="flex justify-between gap-3">
                                        <span className="text-slate-500">Check-out</span>
                                        <strong>{checkOut}</strong>
                                    </div>

                                    <div className="flex justify-between gap-3">
                                        <span className="text-slate-500">Nights</span>
                                        <strong>{nights}</strong>
                                    </div>

                                    <div className="flex justify-between gap-3">
                                        <span className="text-slate-500">Guests</span>
                                        <strong>{adults + children}</strong>
                                    </div>
                                </div>

                                <div className="my-5 border-t border-slate-100" />

                                {selectedRoomItems.map((room, index) => (
                                    <div key={index} className="mb-3">
                                        <p className="text-sm font-semibold text-slate-800">
                                            Room {index + 1} · {room.room_type}
                                        </p>
                                        <p className="mt-1 text-xs text-slate-500">
                                            {room.rate_plan_name}
                                        </p>
                                        <p className="mt-1 text-sm font-semibold text-slate-900">
                                            {formatPrice(room.room_total)}
                                        </p>
                                    </div>
                                ))}

                                <div className="mt-5 border-t border-slate-100 pt-4">
                                    <p className="text-sm text-slate-500">Total room amount</p>
                                    <p className="mt-1 text-2xl font-bold text-slate-900">
                                        {formatPrice(selectedTotal)}
                                    </p>
                                </div>
                            </aside>
                        </div>
                    </section>
                )}

                {bookingStep === "success" && confirmedReservation && (
                    <section className="mx-auto max-w-4xl px-5 py-12">
                        <style>{`
      @media print {
        @page {
          size: A4;
          margin: 15mm;
        }

        body * {
          visibility: hidden !important;
        }

        #booking-voucher,
        #booking-voucher * {
          visibility: visible !important;
        }

        #booking-voucher {
          position: absolute;
          left: 0;
          top: 0;
          width: 100%;
          max-width: none;
          margin: 0;
          padding: 20px;
          border: none;
          box-shadow: none;
        }

        .voucher-no-print {
          display: none !important;
        }
      }
    `}</style>

                        <div
                            id="booking-voucher"
                            className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10"
                        >
                            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-6">
                                <div className="flex items-center gap-3">
                                    {hotel.logo ? (
                                        <img
                                            src={hotel.logo}
                                            alt="Hotel logo"
                                            className="h-14 w-14 rounded-xl object-contain"
                                        />
                                    ) : (
                                        <div
                                            className="flex h-14 w-14 items-center justify-center rounded-xl text-xl font-bold text-white"
                                            style={{ background: primary }}
                                        >
                                            {hotel.name.slice(0, 1).toUpperCase()}
                                        </div>
                                    )}

                                    <div>
                                        <h1 className="text-xl font-bold text-slate-900">
                                            {hotel.name}
                                        </h1>
                                        <p className="mt-1 text-xs text-slate-500">
                                            Official Reservation Confirmation
                                        </p>
                                    </div>
                                </div>

                                <div className="text-right">
                                    <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
                                        Booking Confirmed
                                    </p>
                                    <p className="mt-1 text-xs text-slate-500">
                                        Source: Website
                                    </p>
                                </div>
                            </div>

                            <div className="py-7 text-center">
                                <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">
                                    Reservation Reference
                                </p>

                                <h2 className="mt-2 text-3xl font-bold tracking-wide text-slate-900">
                                    {confirmedReservation.reservation_reference}
                                </h2>

                                <p className="mt-2 text-sm text-emerald-700">
                                    Your reservation has been successfully confirmed.
                                </p>
                            </div>

                            <div className="grid gap-6 border-y border-slate-200 py-6 sm:grid-cols-2">
                                <div>
                                    <p className="text-xs text-slate-500">Guest name</p>
                                    <p className="mt-1 font-semibold text-slate-900">
                                        {guestDetails.full_name}
                                    </p>
                                </div>

                                <div>
                                    <p className="text-xs text-slate-500">Phone number</p>
                                    <p className="mt-1 font-semibold text-slate-900">
                                        {guestDetails.phone}
                                    </p>
                                </div>

                                {guestDetails.email && (
                                    <div>
                                        <p className="text-xs text-slate-500">Email address</p>
                                        <p className="mt-1 font-semibold text-slate-900">
                                            {guestDetails.email}
                                        </p>
                                    </div>
                                )}

                                {guestDetails.address && (
                                    <div>
                                        <p className="text-xs text-slate-500">Address</p>
                                        <p className="mt-1 font-semibold text-slate-900">
                                            {guestDetails.address}
                                        </p>
                                    </div>
                                )}
                            </div>

                            <div className="grid grid-cols-2 gap-5 py-6">
                                <div className="rounded-xl bg-slate-50 p-4">
                                    <p className="text-xs text-slate-500">Check-in</p>
                                    <p className="mt-2 text-lg font-bold text-slate-900">
                                        {confirmedReservation.check_in || checkIn}
                                    </p>
                                </div>

                                <div className="rounded-xl bg-slate-50 p-4">
                                    <p className="text-xs text-slate-500">Check-out</p>
                                    <p className="mt-2 text-lg font-bold text-slate-900">
                                        {confirmedReservation.check_out || checkOut}
                                    </p>
                                </div>

                                <div>
                                    <p className="text-xs text-slate-500">Number of nights</p>
                                    <p className="mt-1 font-semibold text-slate-900">
                                        {confirmedReservation.nights ?? nights}
                                    </p>
                                </div>

                                <div>
                                    <p className="text-xs text-slate-500">Number of rooms</p>
                                    <p className="mt-1 font-semibold text-slate-900">
                                        {confirmedReservation.room_count ?? selectedRoomItems.length}
                                    </p>
                                </div>
                            </div>

                            <div className="border-t border-slate-200 pt-6">
                                <h3 className="text-base font-bold text-slate-900">
                                    Room details
                                </h3>

                                <div className="mt-4 space-y-3">
                                    {selectedRoomItems.map((room, index) => (
                                        <div
                                            key={`${room.rate_plan_id}-${index}`}
                                            className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-100 p-4"
                                        >
                                            <div>
                                                <p className="font-semibold text-slate-900">
                                                    Room {index + 1} · {room.room_type}
                                                </p>

                                                <p className="mt-1 text-sm text-slate-500">
                                                    {room.rate_plan_name}
                                                </p>

                                                <p className="mt-1 text-xs text-slate-500">
                                                    {room.meal_plan} · {room.cancellation_type}
                                                </p>
                                            </div>

                                            <p className="font-bold text-slate-900">
                                                {formatPrice(room.room_total)}
                                            </p>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            <div className="mt-6 flex items-center justify-between border-t border-slate-200 pt-6">
                                <div>
                                    <p className="text-sm text-slate-500">
                                        Total room amount
                                    </p>
                                    <p className="mt-1 text-xs text-slate-400">
                                        As confirmed by the hotel
                                    </p>
                                </div>

                                <p className="text-2xl font-bold text-slate-900">
                                    {formatPrice(
                                        confirmedReservation.total_room_amount ?? selectedTotal
                                    )}
                                </p>
                            </div>

                            <div className="mt-8 border-t border-slate-200 pt-5 text-center">
                                {hotel.address && (
                                    <p className="text-sm text-slate-600">{hotel.address}</p>
                                )}

                                {hotel.phone && (
                                    <p className="mt-1 text-sm text-slate-600">
                                        Contact: {hotel.phone}
                                    </p>
                                )}

                                <p className="mt-4 text-xs text-slate-400">
                                    Thank you for choosing {hotel.name}.
                                    Please present this confirmation at check-in.
                                </p>
                            </div>
                        </div>

                        <div className="voucher-no-print mt-6 flex flex-wrap justify-center gap-3">
                            <button
                                type="button"
                                onClick={() => window.print()}
                                className="flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-semibold text-white"
                                style={{ background: primary }}
                            >
                                Print / Save as PDF
                            </button>

                            <button
                                type="button"
                                onClick={() => window.location.assign(`/book/${encodeURIComponent(slug)}`)}
                                className="rounded-xl border border-slate-200 px-6 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                            >
                                Back to hotel
                            </button>
                        </div>
                    </section>
                )}

            </main>

            <footer className="border-t border-slate-200 bg-white">
                <div className="mx-auto flex max-w-7xl flex-col justify-between gap-3 px-5 py-6 text-xs text-slate-500 sm:flex-row lg:px-8">
                    <p>© {new Date().getFullYear()} {hotel.name}. All rights reserved.</p>
                    <p>Secure direct hotel booking</p>
                </div>
            </footer>
        </div>
    );
}
