/**
 * HMS — Bookings
 *
 * Presentation update only.
 * Existing booking endpoints, validation, room availability checks,
 * permissions and booking creation flow are preserved.
 */

import { useEffect, useState } from "react";
import { useResource, useMutation } from "../hooks/useResource.js";
import { useAuth } from "../context/useAuth.js";
import { api } from "../lib/api.js";
import { date, money, nights, today } from "../lib/format.js";
import Spinner from "../components/Spinner.jsx";
import ErrorBanner from "../components/ErrorBanner.jsx";
import BookingDetail from "../components/BookingDetail.jsx";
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
  EmptyState,
} from "../components/ui.jsx";

import { motion } from "framer-motion";

import { useToast } from "../components/common/ToastProvider";

import {
  Plus
} from "lucide-react";

const STATUSES = ["", "Confirmed", "CheckedIn", "CheckedOut", "Cancelled"];

function getStayDates(checkIn, checkOut) {
  if (!checkIn || !checkOut || checkOut <= checkIn) return [];

  const dates = [];
  const current = new Date(`${checkIn}T00:00:00Z`);
  const end = new Date(`${checkOut}T00:00:00Z`);

  while (current < end) {
    dates.push(current.toISOString().slice(0, 10));
    current.setUTCDate(current.getUTCDate() + 1);
  }

  return dates;
}

function getRoomBatchSize() {
  if (typeof window === "undefined") return 12;

  if (window.matchMedia("(max-width: 639px)").matches) return 5;
  if (window.matchMedia("(max-width: 1023px)").matches) return 8;

  return 12;
}

export default function Bookings() {
  const { role } = useAuth();
  const { showToast } = useToast();

  const frontDesk = ["Admin", "Manager", "Receptionist"].includes(role);

  const [status, setStatus] = useState("");
  const list = useResource(`/bookings?limit=50${status ? `&status=${status}` : ""}`);

  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState(null);

  function refresh() {
    list.reload();
  }

  const columns = [
    {
      key: "booking_id",
      header: "Booking ID",
      nowrap: true,
      render: (b) =>
        `BKG-${String(b.display_booking_number).padStart(3, "0")}`,
    },
    {
      key: "guest_name",
      header: "Guest",
      nowrap: true,
      render: (b) => (
        <span>
          <span className="font-semibold text-slate-900">{b.guest_name}</span>
          <span className="mt-0.5 block text-xs text-slate-400">{b.guest_phone}</span>
        </span>
      ),
    },
    { key: "room_number", header: "Room", nowrap: true },
    { key: "check_in", header: "Check in", nowrap: true, render: (b) => date(b.check_in) },
    { key: "check_out", header: "Check out", nowrap: true, render: (b) => date(b.check_out) },
    { key: "nights", header: "Nights", align: "right" },
    { key: "room_charge", header: "Room charge", align: "right", render: (b) => money(b.room_charge) },
    {
      key: "booking_status",
      header: "Status",
      nowrap: true,
      render: (b) => <Badge status={b.booking_status} />,
    },
  ];


  return (
    <div className="space-y-7">

      {/* Page heading */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center"
      >
        <div>
          <div className="mb-2 flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-brand-500" />
            <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-brand-600">
              Front desk · Reservations
            </span>
          </div>

          <h1 className="text-2xl font-bold tracking-[-0.035em] text-(--text-primary) sm:text-3xl">
            Reservations
          </h1>

          <p className="mt-1.5 text-sm leading-relaxed text-(--text-secondary)">
            Manage guest stays, arrivals, departures and reservations.
          </p>
        </div>

        {frontDesk && (
          <motion.div whileHover={{ y: -2 }} whileTap={{ scale: 0.97 }}>
            <Button onClick={() => setCreating(true)}>
              <Plus size={17} strokeWidth={2.2} />
              New reservation
            </Button>
          </motion.div>
        )}
      </motion.div>

      {/* All bookings */}
      <motion.section
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, delay: 0.1 }}
      >
        <Card
          title="All bookings"
          actions={
            <div className="flex items-center gap-2">
              <span className="hidden text-xs font-medium text-(--text-secondary) sm:inline">
                Status
              </span>

              <Select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-36 sm:w-44"
                aria-label="Filter bookings by status"
              >
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s || "Every status"}
                  </option>
                ))}
              </Select>
            </div>
          }
        >
          <ErrorBanner message={list.error} onRetry={list.reload} />

          {list.loading ? (
            <Spinner label="Loading bookings..." />
          ) : (
            <Table
              columns={columns}
              rows={list.data?.data ?? []}
              keyOf={(b) => b.booking_id}
              onRowClick={(b) => setOpenId(b.booking_id)}
              empty={status ? `No ${status} bookings.` : "No bookings yet."}
            />
          )}
        </Card>
      </motion.section>

      {/* Create booking */}

      {creating && (
        <BookingForm
          onClose={() => setCreating(false)}
          onSaved={(id, action, checkinError) => {
            // Close the booking modal.
            setCreating(false);

            // Refresh the booking and movement data.
            refresh();

            // Open the newly created booking.
            setOpenId(id);

            // Show the correct result.
            if (action === "checked_in") {
              showToast({
                title: "Booking Confirmed & Checked In!",
                message:
                  "The reservation has been created and the guest has been successfully checked in.",
                type: "success",
              });
            } else if (action === "checkin_failed") {
              showToast({
                title: "Booking Created — Check-in Incomplete",
                message: checkinError || "The reservation was created, but check-in could not be completed. Please open the booking and retry.",
                type: "error",
              });
            } else {
              showToast({
                title: "Reservation Confirmed!",
                message:
                  "The booking has been successfully created and the room has been reserved.",
                type: "success",
              });
            }
          }}
        />
      )}

      {/* Booking details */}
      {openId && (
        <BookingDetail
          bookingId={openId}
          onClose={() => setOpenId(null)}
          onChanged={refresh}
        />
      )}
    </div>
  );

}


/* ---------------------------------------
   New booking form
---------------------------------------- */

export function BookingForm({
  onClose,
  checkIn = false,
  onSaved,
  initialRoomId = null,
  initialCheckIn = today(),
  initialCheckOut = today(1),
  initialRoomType = "",
}) {
  const { run, busy, error } = useMutation();
  const guestCreate = useMutation();
  const { showToast } = useToast();

  const [guest, setGuest] = useState(null);
  const [guestSearch, setGuestSearch] = useState("");
  const [guestResults, setGuestResults] = useState([]);
  const [showGuestCreate, setShowGuestCreate] = useState(false);
  const [guestDraft, setGuestDraft] = useState({
    full_name: "", phone: "", email: "", address: "", id_type: "Aadhaar", id_number: "",
  });
  const [submitMode, setSubmitMode] = useState("reserve");

  const [dates, setDates] = useState({
    check_in: initialCheckIn,
    check_out: initialCheckOut,
  });

  const [roomType, setRoomType] = useState(initialRoomType);

  const [party, setParty] = useState({ adults: 1, children: 0 });
  const [roomId, setRoomId] = useState(initialRoomId);
  const [request, setRequest] = useState("");

  // Rate plan and custom pricing
  const [ratePlans, setRatePlans] = useState([]);
  const [ratePlansLoading, setRatePlansLoading] = useState(false);
  const [ratePlansError, setRatePlansError] = useState("");

  const [selectedPlanId, setSelectedPlanId] = useState("");

  const [pricingMode, setPricingMode] = useState("none");
  const [nightlyRates, setNightlyRates] = useState({});
  const [customRoomTotal, setCustomRoomTotal] = useState("");

  const [pricingReason, setPricingReason] = useState("");
  const [discountType, setDiscountType] = useState("");
  const [discountValue, setDiscountValue] = useState("");

  const [planDailyRates, setPlanDailyRates] = useState([]);
  const [dailyRatesLoading, setDailyRatesLoading] = useState(false);
  const [dailyRatesError, setDailyRatesError] = useState("");

  const [rooms, setRooms] = useState(null);
  const [roomsError, setRoomsError] = useState("");
  const [loadedFor, setLoadedFor] = useState(null);

  const [roomSearch, setRoomSearch] = useState("");
  const [roomTypeFilter, setRoomTypeFilter] = useState("all");

  const [roomBatchSize, setRoomBatchSize] = useState(getRoomBatchSize);
  const [visibleRoomCount, setVisibleRoomCount] = useState(getRoomBatchSize);





  // Responsive batch size: mobile 5, tablet 8, desktop 12.
  useEffect(() => {
    const handleResize = () => {
      setRoomBatchSize(getRoomBatchSize());
    };

    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
    };
  }, []);


  // load rate plans
  useEffect(() => {
    let cancelled = false;

    async function loadRatePlans() {
      setRatePlansLoading(true);
      setRatePlansError("");

      try {
        const res = await api.get("/rate-plans");

        if (!cancelled) {
          setRatePlans(Array.isArray(res.data) ? res.data : []);
        }
      } catch (err) {
        if (!cancelled) {
          setRatePlans([]);
          setRatePlansError(
            err.response?.data?.message || "Could not load rate plans."
          );
        }
      } finally {
        if (!cancelled) setRatePlansLoading(false);
      }
    }

    loadRatePlans();

    return () => {
      cancelled = true;
    };
  }, []);


  // Guest search — existing debounced API lookup.
  useEffect(() => {
    const term = guestSearch.trim();
    let cancelled = false;

    const timer = setTimeout(() => {
      if (cancelled) return;

      if (term.length < 2) {
        setGuestResults([]);
        return;
      }

      api.get(`/guests?search=${encodeURIComponent(term)}&limit=8`)
        .then((res) => {
          if (!cancelled) setGuestResults(res.data?.data ?? []);
        })
        .catch(() => {
          if (!cancelled) setGuestResults([]);
        });
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [guestSearch]);

  // Date validation — same rules as the original implementation.
  const checkInPast = Boolean(dates.check_in) && dates.check_in < today();

  const datesValid =
    Boolean(dates.check_in) &&
    Boolean(dates.check_out) &&
    !checkInPast &&
    dates.check_out > dates.check_in;

  const partySize = Number(party.adults) + Number(party.children);

  const query = datesValid
    ? new URLSearchParams({
      check_in: dates.check_in,
      check_out: dates.check_out,
      capacity: String(partySize),
      ...(roomType ? { room_type: roomType } : {}),
    }).toString()
    : null;

  // Reset visible count when screen size or availability query changes.
  useEffect(() => {
    setVisibleRoomCount(roomBatchSize);
  }, [roomBatchSize, query]);

  const roomsLoading = datesValid && loadedFor !== query;

  // Availability is always checked by the server for the selected dates.
  useEffect(() => {
    if (!query) return undefined;
    setRooms(null);
    setRoomsError("");

    let cancelled = false;

    api.get(`/rooms/available?${query}`)
      .then((res) => {
        if (cancelled) return;

        setRooms(res.data ?? []);
        setLoadedFor(query);
        setRoomsError("");

        setRoomId((current) =>
          res.data?.some((r) => r.room_id === current) ? current : null
        );
      })
      .catch((err) => {
        if (cancelled) return;

        setRooms(null);
        setRoomsError(
          err.response?.data?.message ?? "Could not load availability."
        );
        setLoadedFor(query);
      });

    return () => {
      cancelled = true;
    };
  }, [query]);

  const stayLength = nights(dates.check_in, dates.check_out);
  const chosen = rooms?.find((r) => r.room_id === roomId);

  const stayDates = getStayDates(dates.check_in, dates.check_out);

  const selectedPlan = ratePlans.find(
    (plan) => String(plan.rate_plan_id) === String(selectedPlanId)
  );

  const matchingRatePlans = ratePlans.filter(
    (plan) =>
      plan.is_active !== false &&
      (!chosen || plan.room_type === chosen.room_type)
  );

  useEffect(() => {
    if (!selectedPlanId || !datesValid) {
      setPlanDailyRates([]);
      setDailyRatesError("");
      setDailyRatesLoading(false);
      return undefined;
    }

    let cancelled = false;

    async function loadDailyRates() {
      setDailyRatesLoading(true);
      setDailyRatesError("");
      setPlanDailyRates([]);

      try {
        const params = new URLSearchParams({
          from: dates.check_in,
          to: dates.check_out,
        });

        const res = await api.get(
          `/rate-plans/${selectedPlanId}/daily-rates?${params}`
        );

        if (!cancelled) {
          setPlanDailyRates(Array.isArray(res.data) ? res.data : []);
        }
      } catch (err) {
        if (!cancelled) {
          setDailyRatesError(
            err.response?.data?.message || "Could not load daily rates."
          );
        }
      } finally {
        if (!cancelled) setDailyRatesLoading(false);
      }
    }

    loadDailyRates();

    return () => {
      cancelled = true;
    };
  }, [selectedPlanId, dates.check_in, dates.check_out, datesValid]);


  useEffect(() => {
    if (!stayDates.length) {
      setNightlyRates({});
      return;
    }

    const dailyRateMap = Object.fromEntries(
      planDailyRates.map((item) => [
        item.stay_date,
        Number(item.rate),
      ])
    );

    const fallbackRate = Number(chosen?.price_per_night ?? 0);

    setNightlyRates((current) => {
      const next = {};

      stayDates.forEach((stayDate) => {
        next[stayDate] =
          dailyRateMap[stayDate] ??
          current[stayDate] ??
          fallbackRate;
      });

      return next;
    });
  }, [
    dates.check_in,
    dates.check_out,
    chosen?.room_id,
    chosen?.price_per_night,
    selectedPlan?.base_rate,
    planDailyRates,
  ]);

  function handleRatePlanChange(value) {
    setSelectedPlanId(value);
    setPlanDailyRates([]);
    setNightlyRates({});
    setPricingMode("none");
    setCustomRoomTotal("");
    setPricingReason("");
    setDiscountType("");
    setDiscountValue("");
  }


  useEffect(() => {
    if (
      selectedPlanId &&
      chosen &&
      selectedPlan &&
      selectedPlan.room_type !== chosen.room_type
    ) {
      handleRatePlanChange("");
    }
  }, [chosen?.room_id, selectedPlanId]);


  async function createGuest() {
    if (guestCreate.busy) return;

    const fullName = guestDraft.full_name.trim();
    const phone = guestDraft.phone.trim();
    const idNumber = guestDraft.id_number.trim();

    if (!fullName || !phone || !idNumber) return;

    const result = await guestCreate.run((api) =>
      api.post("/guests", {
        ...guestDraft,
        full_name: fullName,
        phone,
        id_number: idNumber,
        email: guestDraft.email.trim() || undefined,
        address: guestDraft.address.trim() || undefined,
      })
    );

    if (!result.ok) return;

    const createdGuest = result.data?.data ?? result.data;

    if (!createdGuest?.guest_id) {
      return;
    }

    setGuest(createdGuest);
    setGuestSearch("");
    setGuestResults([]);
    setShowGuestCreate(false);

    setGuestDraft({
      full_name: "",
      phone: "",
      email: "",
      address: "",
      id_type: "Aadhaar",
      id_number: "",
    });

    showToast({
      title: "Guest created successfully!",
      message: `${createdGuest.full_name} has been selected for this reservation.`,
      type: "success",
    });
  }


  async function submit(event, mode = submitMode) {
    event?.preventDefault();

    if (busy || !ready) return;

    setSubmitMode(mode);

    const result = await run(async (api) => {
      // Step 1: Create the reservation.
      const bookingPayload = {
        guest_id: guest.guest_id,
        room_id: roomId,
        check_in: dates.check_in,
        check_out: dates.check_out,
        adults: Number(party.adults),
        children: Number(party.children),
        special_request: request.trim() || undefined,

        ...(selectedPlanId
          ? { rate_plan_id: Number(selectedPlanId) }
          : {}),

        ...(pricingMode === "Nightly"
          ? {
            pricing_override: {
              pricing_mode: "Nightly",
              nightly_rates: stayDates.map((stayDate) => ({
                stay_date: stayDate,
                rate: Number(nightlyRates[stayDate]),
              })),
              reason: pricingReason.trim(),
              ...(discountType
                ? {
                  discount_type: discountType,
                  discount_value: Number(discountValue),
                }
                : {}),
            },
          }
          : pricingMode === "FullStay"
            ? {
              pricing_override: {
                pricing_mode: "FullStay",
                custom_room_total: Number(customRoomTotal),
                reason: pricingReason.trim(),
                ...(discountType
                  ? {
                    discount_type: discountType,
                    discount_value: Number(discountValue),
                  }
                  : {}),
              },
            }
            : {}),
      };

      const created = await api.post("/bookings", bookingPayload);

      let booking = created.data;

      // Step 2: Check in immediately, only when requested.
      if (mode === "checkin") {
        try {
          await api.post(
            `/bookings/${booking.booking_id}/check-in`
          );

          booking = {
            ...booking,
            front_desk_action: "checked_in",
          };
        } catch (checkInError) {
          booking = {
            ...booking,
            front_desk_action: "checkin_failed",
            checkin_error:
              checkInError.response?.data?.message ||
              "The reservation was created, but check-in could not be completed.",
          };
        }
      }

      // Important: useMutation expects an object containing `data`.
      return { data: booking };
    });

    if (!result.ok) return;

    const booking = result.data;

    if (!booking?.booking_id) {
      return;
    }

    onSaved(
      booking.booking_id,
      booking.front_desk_action,
      booking.checkin_error
    );
  }


  const availableRoomTypes = [
    ...new Set((rooms ?? []).map((room) => room.room_type).filter(Boolean)),
  ];

  const filteredRooms = (rooms ?? []).filter((room) => {
    const search = roomSearch.trim().toLowerCase();

    const matchesRoomNumber = String(room.room_number ?? "")
      .toLowerCase()
      .includes(search);

    const matchesType =
      roomTypeFilter === "all" ||
      String(room.room_type ?? "").toLowerCase() ===
      roomTypeFilter.toLowerCase();

    return matchesRoomNumber && matchesType;
  });

  const isRoomSearchActive = Boolean(roomSearch.trim());

  // Keep a preselected room visible even if it is beyond the initial limit.
  const selectedRoomIndex = filteredRooms.findIndex(
    (room) => room.room_id === roomId
  );

  const effectiveVisibleCount = Math.max(
    visibleRoomCount,
    selectedRoomIndex >= 0 && !isRoomSearchActive
      ? selectedRoomIndex + 1
      : 0
  );

  // Searching immediately displays all matching results.
  const visibleRooms = isRoomSearchActive
    ? filteredRooms
    : filteredRooms.slice(0, effectiveVisibleCount);

  const canShowMore =
    !isRoomSearchActive &&
    effectiveVisibleCount < filteredRooms.length;

  const canShowLess =
    !isRoomSearchActive &&
    visibleRoomCount > roomBatchSize;

  const discountValid =
    !discountType ||
    (
      discountValue !== "" &&
      Number.isFinite(Number(discountValue)) &&
      Number(discountValue) >= 0 &&
      (discountType !== "Percentage" || Number(discountValue) <= 100)
    );

  const nightlyRatesValid =
    stayDates.length > 0 &&
    stayDates.every(
      (stayDate) =>
        nightlyRates[stayDate] !== "" &&
        Number.isFinite(Number(nightlyRates[stayDate])) &&
        Number(nightlyRates[stayDate]) >= 0
    );

  const customPricingValid =
    pricingMode === "none" ||
    (
      pricingReason.trim().length >= 3 &&
      discountValid &&
      (
        pricingMode === "Nightly"
          ? nightlyRatesValid
          : customRoomTotal !== "" &&
          Number.isFinite(Number(customRoomTotal)) &&
          Number(customRoomTotal) >= 0
      )
    );

  const selectedPlanValid =
    !selectedPlanId ||
    Boolean(
      selectedPlan &&
      chosen &&
      selectedPlan.room_type === chosen.room_type
    );

  const ready =
    Boolean(guest) &&
    Boolean(roomId) &&
    Boolean(chosen) &&
    loadedFor === query &&
    !roomsLoading &&
    stayLength > 0 &&
    datesValid &&
    customPricingValid &&
    selectedPlanValid &&
    !dailyRatesLoading;

  // room calculation
  // Indicative room subtotal before discount
  const indicativeRoomTotal = (() => {
    if (pricingMode === "FullStay") {
      return Number(customRoomTotal || 0);
    }

    if (pricingMode === "Nightly") {
      return stayDates.reduce(
        (total, stayDate) =>
          total + Number(nightlyRates[stayDate] || 0),
        0
      );
    }

    if (selectedPlan) {
      const dailyRateMap = Object.fromEntries(
        planDailyRates.map((item) => [
          item.stay_date,
          Number(item.rate),
        ])
      );

      return stayDates.reduce(
        (total, stayDate) =>
          total +
          Number(
            dailyRateMap[stayDate] ??
            selectedPlan.base_rate ??
            chosen?.price_per_night ??
            0
          ),
        0
      );
    }

    return Number(chosen?.price_per_night || 0) * stayLength;
  })();

  // Discount amount
  const indicativeDiscount = !discountType
    ? 0
    : discountType === "Percentage"
      ? indicativeRoomTotal * Number(discountValue || 0) / 100
      : Number(discountValue || 0);

  // Final room amount after discount
  const indicativeFinalRoomTotal = Math.max(
    0,
    indicativeRoomTotal - indicativeDiscount
  );

  return (
    <Modal
      open
      title="Create a new booking"
      onClose={onClose}
      wide
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>

          {checkIn ? (<Button onClick={() => submit(null, "checkin")} disabled={busy || !ready || dates.check_in !== today()}>
            {busy && submitMode === "checkin" ? "Checking in..." : "Check-In"}
          </Button>) : (
            <>
              <Button variant="secondary" onClick={() => submit(null, "checkin")} disabled={busy || !ready || dates.check_in !== today()}>
                {busy && submitMode === "checkin" ? "Checking in..." : "Confirm & check-in"}
              </Button>
              <Button onClick={() => submit(null, "reserve")} disabled={busy || !ready}>
                {busy && submitMode === "reserve" ? "Booking..." : "Confirm reservation"}
              </Button>
            </>
          )}

        </>
      }
    >
      <form onSubmit={submit} className="space-y-6">
        <ErrorBanner message={error || guestCreate.error} />

        {/* Booking progress */}
        <div className="rounded-2xl border border-(--border) bg-(--surface-muted) p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-(--text-primary)">
                Booking details
              </p>
              <p className="mt-1 text-[11px] text-(--text-secondary)">
                Complete the details below to create a reservation.
              </p>
            </div>

            <span
              className="rounded-lg px-2.5 py-1 text-[10px] font-bold"
              style={{
                backgroundColor: "color-mix(in srgb, var(--hotel-primary) 12%, var(--surface))",
                color: "var(--hotel-primary)",
              }}
            >
              {Number(Boolean(guest)) + Number(datesValid) + Number(Boolean(roomId))}/3 completed
            </span>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2">
            {[
              { label: "Guest", done: Boolean(guest) },
              { label: "Stay details", done: datesValid },
              { label: "Room", done: Boolean(roomId) },
            ].map((step, index) => (
              <div key={step.label} className="space-y-2">
                <div
                  className={`h-1.5 rounded-full transition-colors duration-300 ${step.done ? "bg-brand-500" : "bg-(--border-strong)"
                    }`}
                />
                <p
                  className={`text-[10px] font-semibold ${step.done
                    ? "text-brand-700"
                    : "text-(--text-muted)"
                    }`}
                >
                  0{index + 1} · {step.label}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Step 1: Guest */}
        <section className="space-y-4">
          <StepHeading
            number="01"
            title="Select guest"
            description="Find an existing guest using their name or phone number."
          />

          {guest ? (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4"
            >
              <div className="flex min-w-0 items-center gap-3">
                <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white text-sm font-bold text-emerald-700 shadow-sm">
                  {guest.full_name?.charAt(0)?.toUpperCase() || "G"}
                </div>

                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-(--text-primary)">
                    {guest.full_name}
                  </p>
                  <p className="mt-1 text-xs text-(--text-secondary)">
                    {guest.phone}
                  </p>
                </div>
              </div>

              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setGuest(null);
                  setGuestSearch("");
                }}
              >
                Change guest
              </Button>
            </motion.div>
          ) : (
            <div className="space-y-3">
              <Input
                placeholder="Search guest name or phone number..."
                value={guestSearch}
                onChange={(e) => setGuestSearch(e.target.value)}
              />

              {guestResults.length > 0 && (
                <motion.ul
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="overflow-hidden rounded-xl border border-(--border) bg-(--surface)"
                >
                  {guestResults.map((g) => (
                    <li key={g.guest_id}>
                      <button
                        type="button"
                        onClick={() => setGuest(g)}
                        className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left transition-colors duration-200 hover:bg-brand-50/60"
                      >
                        <span className="text-sm font-semibold text-(--text-primary)">
                          {g.full_name}
                        </span>

                        <span className="text-xs text-(--text-secondary)">
                          {g.phone}
                        </span>
                      </button>
                    </li>
                  ))}
                </motion.ul>
              )}

              {guestSearch.trim().length >= 2 && guestResults.length === 0 && (
                <p className="rounded-xl border border-dashed border-(--border-strong) bg-(--surface-muted) px-4 py-3 text-xs text-(--text-secondary)">
                  No matching guest found. You can create a guest without leaving this reservation.
                </p>
              )}
              <Button type="button" variant="secondary" size="sm" onClick={() => setShowGuestCreate((v) => !v)}>
                {showGuestCreate ? "Close guest form" : "+ Create new guest"}
              </Button>
              {showGuestCreate && (
                <div className="space-y-3 rounded-2xl border border-(--border) bg-(--surface-muted) p-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Full name" required>
                      <Input value={guestDraft.full_name} onChange={(e) => setGuestDraft((v) => ({ ...v, full_name: e.target.value }))} required maxLength={100} />
                    </Field>
                    <Field label="Phone number" required>
                      <Input value={guestDraft.phone} onChange={(e) => setGuestDraft((v) => ({ ...v, phone: e.target.value }))} required />
                    </Field>
                    <Field label="Email">
                      <Input type="email" value={guestDraft.email} onChange={(e) => setGuestDraft((v) => ({ ...v, email: e.target.value }))} />
                    </Field>
                    <Field label="Address">
                      <Input value={guestDraft.address} onChange={(e) => setGuestDraft((v) => ({ ...v, address: e.target.value }))} />
                    </Field>
                    <Field label="ID type" required>
                      <Select value={guestDraft.id_type} onChange={(e) => setGuestDraft((v) => ({ ...v, id_type: e.target.value }))}>
                        {['Aadhaar', 'PAN', 'Passport', 'DrivingLicence', 'VoterID'].map((type) => <option key={type} value={type}>{type}</option>)}
                      </Select>
                    </Field>
                    <Field label="ID number" required>
                      <Input value={guestDraft.id_number} onChange={(e) => setGuestDraft((v) => ({ ...v, id_number: e.target.value }))} required />
                    </Field>
                  </div>
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      size="sm"
                      onClick={createGuest}
                      disabled={
                        guestCreate.busy ||
                        !guestDraft.full_name.trim() ||
                        !guestDraft.phone.trim() ||
                        !guestDraft.id_number.trim()
                      }
                    >
                      {guestCreate.busy ? "Creating guest..." : "Save & select guest"}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        <div className="border-t border-(--border)" />

        {/* Step 2: Stay details */}
        <section className="space-y-4">
          <StepHeading
            number="02"
            title="Stay details"
            description="Choose the stay dates and the number of guests."
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Check in"
              required
              error={checkInPast ? "Check-in cannot be in the past." : undefined}
            >
              <Input
                type="date"
                value={dates.check_in}
                min={today()}
                onChange={(e) =>
                  setDates((d) => ({ ...d, check_in: e.target.value }))
                }
              />
            </Field>

            <Field
              label="Check out"
              required
              error={stayLength <= 0 ? "Must be after check-in." : undefined}
            >
              <Input
                type="date"
                value={dates.check_out}
                min={dates.check_in}
                onChange={(e) =>
                  setDates((d) => ({ ...d, check_out: e.target.value }))
                }
              />
            </Field>

            <Field label="Adults" required>
              <Input
                type="number"
                min="1"
                max="20"
                value={party.adults}
                onChange={(e) =>
                  setParty((p) => ({ ...p, adults: e.target.value }))
                }
              />
            </Field>

            <Field label="Children">
              <Input
                type="number"
                min="0"
                max="20"
                value={party.children}
                onChange={(e) =>
                  setParty((p) => ({ ...p, children: e.target.value }))
                }
              />
            </Field>
          </div>

          {stayLength > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 5 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex items-center justify-between gap-3 rounded-xl border border-brand-100 bg-brand-50/60 px-4 py-3"
            >
              <span className="text-xs font-semibold text-brand-700">
                Total stay duration
              </span>

              <span className="text-sm font-bold tabular-nums text-brand-800">
                {stayLength} night{stayLength === 1 ? "" : "s"}
              </span>
            </motion.div>
          )}
        </section>

        <div className="border-t border-(--border)" />


        {/* Step 3: Available rooms */}
        <section className="space-y-4">
          <StepHeading
            number="03"
            title="Choose a room"
            description="Search by room number or filter by room type to find an available room."
          />

          <ErrorBanner message={roomsError} />

          {roomsLoading ? (
            <div className="rounded-2xl border border-(--border) bg-(--surface-muted) p-7">
              <Spinner label="Checking room availability..." />
            </div>
          ) : !datesValid || !rooms ? (
            <EmptyState message="Choose valid dates to see available rooms." />
          ) : rooms.length === 0 ? (
            <EmptyState message="No room is free for those dates and that many guests." />
          ) : (
            <div className="space-y-4">
              {/* Room filters */}
              <div className="grid grid-cols-1 gap-3 rounded-2xl border border-(--border) bg-(--surface-muted) p-3 sm:grid-cols-[1fr_220px_auto] sm:items-end">
                <Field label="Search room number">
                  <Input
                    value={roomSearch}
                    onChange={(e) => {
                      setRoomSearch(e.target.value);
                      setVisibleRoomCount(roomBatchSize);
                    }}
                    placeholder="Search room e.g. 101..."
                  />
                </Field>

                <Field label="Room type">
                  <Select
                    value={roomTypeFilter}
                    onChange={(e) => {
                      setRoomTypeFilter(e.target.value);
                      setVisibleRoomCount(roomBatchSize);
                    }}
                  >
                    <option value="all">All room types</option>

                    {availableRoomTypes.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </Select>
                </Field>

                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setRoomSearch("");
                    setRoomTypeFilter("all");
                    setVisibleRoomCount(roomBatchSize);
                  }}
                >
                  Reset filters
                </Button>
              </div>
              {/* Available room count */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-(--text-secondary)">
                  Showing {visibleRooms.length} of {filteredRooms.length} matching rooms
                  <span className="ml-1 font-normal text-(--text-muted)">
                    ({rooms.length} total available)
                  </span>
                </p>

                {roomId && (
                  <span className="text-xs font-semibold text-brand-700">
                    Selected room:{" "}
                    {rooms.find((r) => r.room_id === roomId)?.room_number}
                  </span>
                )}
              </div>

              {/* Room cards */}
              {filteredRooms.length === 0 ? (
                <EmptyState message="No available rooms match your search or selected room type." />
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                    {visibleRooms.map((r, index) => {
                      const selected = roomId === r.room_id;

                      return (
                        <motion.button
                          key={r.room_id}
                          type="button"
                          onClick={() => setRoomId(r.room_id)}
                          aria-pressed={selected}
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{
                            duration: 0.2,
                            delay: index * 0.02,
                          }}
                          whileHover={{ y: -2 }}
                          whileTap={{ scale: 0.985 }}
                          className={`
              min-w-0 rounded-xl border p-2.5 text-left
              transition-all duration-200
              ${selected
                              ? "border-brand-500 bg-brand-50/70 ring-2 ring-brand-100 shadow-sm"
                              : "border-(--border) bg-(--surface) hover:border-brand-200 hover:shadow-sm"
                            }
            `}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-sm font-bold text-(--text-primary)">
                              Room {r.room_number}
                            </span>

                            {selected ? (
                              <Badge tone="green">Selected</Badge>
                            ) : (
                              <span className="shrink-0 rounded-lg bg-(--surface-muted) px-2 py-1 text-[10px] font-semibold text-(--text-secondary)">
                                Available
                              </span>
                            )}
                          </div>

                          <p className="mt-1.5 text-base font-bold tabular-nums text-brand-700">
                            {money(r.price_per_night)}
                            <span className="ml-1 text-[10px] font-medium text-(--text-secondary)">
                              / night
                            </span>
                          </p>

                          <div className="mt-2 flex flex-wrap gap-1">
                            <span className="rounded-md bg-(--surface-muted) px-1.5 py-1 text-[10px] font-medium text-(--text-secondary)">
                              {r.room_type}
                            </span>

                            <span className="rounded-md bg-(--surface-muted) px-1.5 py-1 text-[10px] font-medium text-(--text-secondary)">
                              Floor {r.floor}
                            </span>

                            <span className="rounded-md bg-(--surface-muted) px-1.5 py-1 text-[10px] font-medium text-(--text-secondary)">
                              Sleeps {r.capacity}
                            </span>
                          </div>
                        </motion.button>
                      );
                    })}
                  </div>

                  {/* Show More / Show Less */}
                  {!isRoomSearchActive && (
                    <div className="flex flex-wrap items-center justify-center gap-3 border-t border-(--border) pt-4">
                      {canShowMore && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setVisibleRoomCount((current) =>
                              Math.min(
                                Math.max(current, effectiveVisibleCount) + roomBatchSize,
                                filteredRooms.length
                              )
                            );
                          }}
                        >
                          Show More Available Rooms
                          <span className="ml-1 text-(--text-muted)">
                            (+{Math.min(roomBatchSize, filteredRooms.length - effectiveVisibleCount)})
                          </span>
                        </Button>
                      )}

                      {canShowLess && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => setVisibleRoomCount(roomBatchSize)}
                        >
                          Show Less
                        </Button>
                      )}

                      {!canShowMore && !canShowLess && filteredRooms.length > roomBatchSize && (
                        <p className="text-xs text-(--text-muted)">
                          All available rooms are displayed.
                        </p>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </section>


        {/* Rate plan and custom pricing */}
        <section className="space-y-4 border-t border-(--border) pt-5">
          <StepHeading
            number="04"
            title="Rate plan & pricing"
            description="Optionally apply a hotel rate plan or enter an approved custom room price."
          />

          <div className="space-y-4 rounded-2xl border border-(--border) bg-(--surface-muted) p-4">
            <Field label="Rate plan">
              <Select
                value={selectedPlanId}
                onChange={(e) => handleRatePlanChange(e.target.value)}
                disabled={ratePlansLoading || !chosen}
              >
                <option value="">Standard room pricing</option>

                {matchingRatePlans.map((plan) => (
                  <option
                    key={plan.rate_plan_id}
                    value={plan.rate_plan_id}
                  >
                    {plan.name} · {plan.meal_plan}
                  </option>
                ))}
              </Select>
            </Field>

            {ratePlansLoading && (
              <p className="text-xs text-(--text-secondary)">
                Loading rate plans...
              </p>
            )}

            <ErrorBanner message={ratePlansError} />

            {selectedPlan && (
              <div className="rounded-xl border border-(--border) bg-(--surface) p-3">
                <p className="text-sm font-bold text-(--text-primary)">
                  {selectedPlan.name}
                </p>

                <div className="mt-2 flex flex-wrap gap-2 text-xs text-(--text-secondary)">
                  <span>{selectedPlan.meal_plan}</span>
                  <span>·</span>
                  <span>{selectedPlan.cancellation_type}</span>
                  <span>·</span>
                  <span>Base rate: {money(selectedPlan.base_rate)}</span>
                </div>
              </div>
            )}

            <div className="border-t border-(--border) pt-4">
              <Field label="Pricing adjustment">
                <Select
                  value={pricingMode}
                  onChange={(e) => {
                    setPricingMode(e.target.value);
                    setPricingReason("");
                    setDiscountType("");
                    setDiscountValue("");
                    setCustomRoomTotal("");
                  }}
                >
                  <option value="none">Use selected rate plan / standard pricing</option>
                  <option value="Nightly">Custom price for each night</option>
                  <option value="FullStay">Custom total for entire stay</option>
                </Select>
              </Field>
            </div>

            {pricingMode === "Nightly" && (
              <div className="space-y-3">
                <div>
                  <p className="text-sm font-semibold text-(--text-primary)">
                    Night-wise room rates
                  </p>
                  <p className="mt-1 text-xs text-(--text-secondary)">
                    Enter the room price for each night of this booking.
                  </p>
                </div>

                {dailyRatesLoading ? (
                  <Spinner label="Loading daily rates..." />
                ) : (
                  <div className="space-y-2">
                    {stayDates.map((stayDate) => (
                      <div
                        key={stayDate}
                        className="grid grid-cols-1 items-center gap-2 rounded-xl border border-(--border) bg-(--surface) p-3 sm:grid-cols-[1fr_180px]"
                      >
                        <p className="text-sm font-medium text-(--text-primary)">
                          {date(stayDate)}
                        </p>

                        <Field label="Room rate">
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            value={nightlyRates[stayDate] ?? ""}
                            onChange={(e) =>
                              setNightlyRates((current) => ({
                                ...current,
                                [stayDate]: e.target.value,
                              }))
                            }
                          />
                        </Field>
                      </div>
                    ))}
                  </div>
                )}

                <ErrorBanner message={dailyRatesError} />
              </div>
            )}

            {pricingMode === "FullStay" && (
              <Field label="Custom room total for entire stay" required>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={customRoomTotal}
                  onChange={(e) => setCustomRoomTotal(e.target.value)}
                  placeholder="Enter total room amount"
                />
              </Field>
            )}

            {pricingMode !== "none" && (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Discount type">
                    <Select
                      value={discountType}
                      onChange={(e) => {
                        setDiscountType(e.target.value);
                        setDiscountValue("");
                      }}
                    >
                      <option value="">No discount</option>
                      <option value="Fixed">Fixed amount</option>
                      <option value="Percentage">Percentage</option>
                    </Select>
                  </Field>

                  {discountType && (
                    <Field
                      label={
                        discountType === "Percentage"
                          ? "Discount percentage"
                          : "Discount amount"
                      }
                    >
                      <Input
                        type="number"
                        min="0"
                        max={discountType === "Percentage" ? "100" : undefined}
                        step="0.01"
                        value={discountValue}
                        onChange={(e) => setDiscountValue(e.target.value)}
                        placeholder={
                          discountType === "Percentage" ? "e.g. 10" : "e.g. 500"
                        }
                      />
                    </Field>
                  )}
                </div>

                <Field label="Reason for custom pricing" required>
                  <Textarea
                    value={pricingReason}
                    onChange={(e) => setPricingReason(e.target.value)}
                    rows={2}
                    maxLength={500}
                    placeholder="e.g. Corporate rate approved by manager..."
                  />
                </Field>

                {pricingReason.trim().length > 0 &&
                  pricingReason.trim().length < 3 && (
                    <p className="text-xs text-red-600">
                      Please enter a reason with at least 3 characters.
                    </p>
                  )}
              </>
            )}
          </div>
        </section>

        {/* Special request */}
        <section className="border-t border-(--border) pt-5">
          <StepHeading
            number="05"
            title="Additional preferences"
            description="Optional requests from the guest."
          />

          <div className="mt-4">
            <Field label="Special request">
              <Textarea
                value={request}
                onChange={(e) => setRequest(e.target.value)}
                rows={2}
                placeholder="High floor, late arrival, extra pillows..."
              />
            </Field>
          </div>
        </section>

        {/* Booking estimate */}
        {/* Booking estimate */}
        {chosen && stayLength > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="overflow-hidden rounded-2xl border border-(--border) bg-(--surface)"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 border-b border-(--border) bg-(--surface-muted) px-4 py-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-(--text-secondary)">
                  Booking estimate
                </p>
                <p className="mt-1 text-xs text-(--text-muted)">
                  Room {chosen.room_number} · {stayLength} night
                  {stayLength === 1 ? "" : "s"}
                </p>
              </div>

              {indicativeDiscount > 0 && (
                <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700">
                  Discount applied
                </span>
              )}
            </div>

            {/* Amount breakdown */}
            <div className="space-y-3 p-4">

              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-(--text-secondary)">
                  Room subtotal
                </span>

                <span className="text-sm font-semibold tabular-nums text-(--text-primary)">
                  {money(indicativeRoomTotal)}
                </span>
              </div>

              {indicativeDiscount > 0 && (
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-emerald-700">
                      Discount
                    </p>

                    <p className="mt-0.5 text-[11px] text-(--text-muted)">
                      {discountType === "Percentage"
                        ? `${discountValue}% discount`
                        : "Fixed discount"}
                    </p>
                  </div>

                  <span className="text-sm font-bold tabular-nums text-emerald-700">
                    − {money(indicativeDiscount)}
                  </span>
                </div>
              )}

              <div className="border-t border-dashed border-(--border) pt-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-(--text-primary)">
                      Room total
                    </p>

                    <p className="mt-0.5 text-[11px] text-(--text-muted)">
                      {indicativeDiscount > 0
                        ? "After discount"
                        : "Before taxes and extras"}
                    </p>
                  </div>

                  <p className="text-xl font-extrabold tabular-nums text-(--hotel-primary)">
                    {money(indicativeFinalRoomTotal)}
                  </p>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="border-t border-(--border) bg-(--surface-muted) px-4 py-3">
              <p className="text-[11px] leading-relaxed text-(--text-secondary)">
                {pricingMode === "Nightly"
                  ? "Based on custom nightly room rates."
                  : pricingMode === "FullStay"
                    ? "Based on the custom full-stay room amount."
                    : selectedPlan
                      ? `Based on the ${selectedPlan.name} rate plan.`
                      : "Based on the standard room rate."}
                {" "}This is an estimate before tax and additional charges.
                The final invoice amount is calculated by the server.
              </p>
            </div>
          </motion.div>
        )}

        <button type="submit" className="hidden" aria-hidden />
      </form>
    </Modal >
  );

}


function StepHeading({ number, title, description }) {
  return (
    <div className="flex items-start gap-3">
      <div
        className="
          grid h-9 w-9 shrink-0 place-items-center
          rounded-xl border text-[11px] font-extrabold
          shadow-sm
        "
        style={{
          borderColor: "color-mix(in srgb, var(--hotel-primary) 25%, var(--border))",
          backgroundColor: "color-mix(in srgb, var(--hotel-primary) 10%, var(--surface))",
          color: "var(--hotel-primary)",
        }}
      >
        {number}
      </div>

      <div className="min-w-0 pt-0.5">
        <h3 className="text-sm font-bold tracking-tight text-(--text-primary)">
          {title}
        </h3>

        <p className="mt-1 text-xs leading-relaxed text-(--text-secondary)">
          {description}
        </p>
      </div>
    </div>
  );
}
