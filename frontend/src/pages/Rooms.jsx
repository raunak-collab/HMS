/**
 * §31  Rooms.
 *
 * The important design decision here is what the UI does NOT offer.
 *
 * The status dropdown lists only the transitions the SERVER allows from the
 * room's current state - so Occupied and Reserved never appear, because those
 * are consequences of check-in and booking, not things a person asserts. A UI
 * that offers an option the server will refuse is a UI that teaches people the
 * system is broken.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useResource, useMutation } from "../hooks/useResource.js";
import { useAuth } from "../context/useAuth.js";
import { api, errorMessage } from "../lib/api.js";
import { money, STATUS_TONE, today, date } from "../lib/format.js";
import ErrorBanner from "../components/ErrorBanner.jsx";
import {
  Badge,
  Button,
  Card,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
} from "../components/ui.jsx";

import { motion } from "framer-motion";
import {
  BedDouble,
  CalendarDays,
  Search,
  UserRound,
  RefreshCw,
  Plus,
} from "lucide-react";
import { BookingForm } from "../components/BookingForm.jsx";
import BookingDetail from "../components/BookingDetail.jsx";
import { useToast } from "../components/common/ToastProvider";

/**
 * Mirrors MANUAL_TRANSITIONS in the server's lib/room-state.js.
 *
 * This is a convenience copy for the dropdown, NOT the rule. The server
 * refuses anything illegal regardless of what this file says - which is why
 * being out of date here is a cosmetic bug rather than a security one.
 */
const MANUAL_TRANSITIONS = {
  Available: ["Maintenance", "Cleaning"],
  Reserved: ["Maintenance"],
  Occupied: [],
  Cleaning: ["Available", "Maintenance"],
  Maintenance: ["Cleaning"],
};

const ROOM_TYPES = ["Standard", "Deluxe", "Suite"];

const ROOM_PAGE_SIZE = 30;

function usePagedRooms(
  search = "",
  floor = "all",
  status = "",
  checkIn = "",
  checkOut = "",
) {
  const [data, setData] = useState([]);
  const [meta, setMeta] = useState({
    page: 1,
    limit: ROOM_PAGE_SIZE,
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
  const normalizedFloor = floor === "all" ? "" : floor;
  const queryKey = [
    refreshKey,
    normalizedSearch,
    normalizedFloor,
    status,
    checkIn,
    checkOut,
  ].join("::");

  const makeParams = useCallback(
    (page) => {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(ROOM_PAGE_SIZE),
      });

      if (normalizedSearch) params.set("search", normalizedSearch);
      if (normalizedFloor) params.set("floor", normalizedFloor);
      if (status) params.set("status", status);
      if (checkIn && checkOut) {
        params.set("check_in", checkIn);
        params.set("check_out", checkOut);
      }

      return params;
    },
    [normalizedSearch, normalizedFloor, status, checkIn, checkOut],
  );

  // First page: retain old visible rows while new filters load.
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
        const response = await api.get(`/rooms?${makeParams(1)}`);

        if (cancelled || currentRequest !== requestId.current) return;

        const result = {
          data: Array.isArray(response.data)
            ? response.data
            : response.data?.data ?? [],
          meta: response.data?.meta ?? {
            page: 1,
            limit: ROOM_PAGE_SIZE,
            total: Array.isArray(response.data)
              ? response.data.length
              : 0,
            pages: 1,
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

  // Prefetch exactly one next page in the background.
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

    if (pageCache.current.has(cacheKey)) return;

    const currentRequest = requestId.current;

    const request = api
      .get(`/rooms?${makeParams(nextPage)}`)
      .then((response) => {
        if (currentRequest !== requestId.current) return null;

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
      isUpdating ||
      meta.page >= meta.pages
    ) {
      return;
    }

    const nextPage = meta.page + 1;
    const cacheKey = `${queryKey}:${nextPage}`;
    const currentRequest = requestId.current;

    setLoadingMore(true);
    setError("");

    try {
      let result = pageCache.current.get(cacheKey);

      if (result && typeof result.then === "function") {
        result = await result;
      }

      // If prefetch failed, fetch the page normally.
      if (!result) {
        const response = await api.get(`/rooms?${makeParams(nextPage)}`);

        result = {
          data: response.data?.data ?? [],
          meta: response.data?.meta ?? meta,
        };

        pageCache.current.set(cacheKey, result);
      }

      if (currentRequest !== requestId.current) return;

      setData((previous) => {
        const merged = new Map(
          previous.map((room) => [Number(room.room_id), room]),
        );

        for (const room of result.data) {
          merged.set(Number(room.room_id), room);
        }

        return [...merged.values()];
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
    pageCache.current.clear();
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

export default function Rooms() {
  const { role } = useAuth();
  const { showToast } = useToast();
  const canManage = role === "Admin" || role === "Manager";
  const canSetStatus =
    canManage || role === "Receptionist" || role === "Housekeeping";
  const canReserve = ["Admin", "Manager", "Receptionist"].includes(role);

  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");
  const [floorFilter, setFloorFilter] = useState("all");
  const [stay, setStay] = useState({ check_in: today(), check_out: today(1) });
  const [editing, setEditing] = useState(null);
  const [statusFor, setStatusFor] = useState(null);
  const [reservationRoom, setReservationRoom] = useState(null);
  const [openBookingId, setOpenBookingId] = useState(null);

  const rooms = usePagedRooms(
    search,
    floorFilter,
    filter,
    stay.check_in,
    stay.check_out,
  );
  const stats = useResource("/rooms/stats");
  const bookings = useResource("/bookings?limit=100", {
    enabled: canReserve || role === "Restaurant" || role === "Accountant",
  });
  const stayValid = Boolean(
    stay.check_in && stay.check_out && stay.check_out > stay.check_in,
  );
  const availabilityPath = stayValid
    ? `/rooms/available?${new URLSearchParams({ check_in: stay.check_in, check_out: stay.check_out, capacity: "1" }).toString()}`
    : null;
  const availability = useResource(availabilityPath, { enabled: stayValid });


  const [lastAvailabilityData, setLastAvailabilityData] = useState(null);

  useEffect(() => {
    if (
      !availability.loading &&
      Array.isArray(availability.data)
    ) {
      setLastAvailabilityData(availability.data);
    }
  }, [availability.data, availability.loading]);

  const availabilityRows =
    availability.loading && lastAvailabilityData !== null
      ? lastAvailabilityData
      : availability.data ?? lastAvailabilityData ?? [];

  const availabilityReady =
    !availability.loading &&
    !availability.error &&
    lastAvailabilityData !== null;

  const bookingRows = bookings.data?.data ?? [];
  const roomRows = rooms.data ?? [];

  const availableRoomIds = useMemo(
    () => new Set(availabilityRows.map((room) => Number(room.room_id))),
    [availabilityRows]
  );

  const floors = useMemo(
    () =>
      [...new Set(roomRows.map((room) => String(room.floor)))].sort(
        (a, b) => Number(a) - Number(b),
      ),
    [roomRows],
  );

  // Build one lookup for the selected stay dates instead of repeatedly
  // scanning the complete booking list for every room.
  const bookingByRoom = useMemo(() => {
    const map = new Map();

    for (const booking of bookingRows) {
      if (
        !["Confirmed", "CheckedIn"].includes(booking.booking_status) ||
        !(
          booking.check_in < stay.check_out && booking.check_out > stay.check_in
        )
      ) {
        continue;
      }

      const roomId = Number(booking.room_id);
      const existing = map.get(roomId);

      if (!existing || booking.booking_status === "CheckedIn") {
        map.set(roomId, booking);
      }
    }

    return map;
  }, [bookingRows, stay.check_in, stay.check_out]);

  function bookingForRoom(room) {
    return bookingByRoom.get(Number(room.room_id)) || null;
  }

  function roomDisplayStatus(room, booking) {
    if (room.display_status) return room.display_status;


    if (booking?.booking_status === "CheckedIn") return "Occupied";
    if (booking?.booking_status === "Confirmed") return "Reserved";

    if (room.status === "Cleaning" || room.status === "Maintenance") {
      return room.status;
    }

    if (availableRoomIds.has(Number(room.room_id))) {
      return "Available";
    }

    if (room.status === "Available") return "Unavailable";

    return room.status;
  }

  const visibleRooms = roomRows;


  function refresh() {
    rooms.reload();
    stats.reload();
    bookings.reload();
  }


  function openRoom(room, booking, displayStatus) {
    if (displayStatus === "Occupied" || displayStatus === "Reserved") {
      if (booking?.booking_id) setOpenBookingId(booking.booking_id);
      return;
    }

    if (displayStatus === "Cleaning" || displayStatus === "Maintenance") {
      if (canSetStatus) setStatusFor(room);
      return;
    }

    if (!availabilityReady || !stayValid) return;
    if (displayStatus === "Unavailable") return;

    if (canReserve) setReservationRoom(room);
  }


  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-2xl border border-(--border) bg-(--surface) p-5 shadow-sm sm:p-6">
        <div
          className="pointer-events-none absolute -right-10 -top-16 h-44 w-44 rounded-full blur-3xl"
          style={{ background: "var(--hotel-accent)", opacity: 0.16 }}
        />
        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3.5">
            <div
              className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl ring-1"
              style={{
                backgroundColor:
                  "color-mix(in srgb, var(--hotel-accent) 14%, var(--surface))",
                color: "var(--hotel-primary)",
                borderColor:
                  "color-mix(in srgb, var(--hotel-accent) 28%, var(--border))",
              }}
            >
              <BedDouble size={23} />
            </div>
            <div className="min-w-0">
              <PageHeader
                title="Room Rack"
                subtitle="Manage room availability, reservations and in-house stays from one live workspace."
              />
              <p className="-mt-4 text-[11px] font-medium tracking-wide text-(--text-muted)">
                FRONT OFFICE · ROOM CONTROL
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={refresh}>
              <RefreshCw size={15} /> Refresh
            </Button>
            {canManage && (
              <Button onClick={() => setEditing({})}>
                <Plus size={16} /> Add room
              </Button>
            )}
          </div>
        </div>
      </div>

      {stats.data && (
        <motion.div
          initial="hidden"
          animate="visible"
          variants={{
            hidden: {},
            visible: { transition: { staggerChildren: 0.07 } },
          }}
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6"
        >
          <motion.div
            variants={{
              hidden: { opacity: 0, y: 12 },
              visible: { opacity: 1, y: 0 },
            }}
          >
            <StatTile
              label="All rooms"
              value={stats.data.total}
              active={filter === ""}
              onClick={() => setFilter("")}
            />
          </motion.div>
          {["Available", "Reserved", "Occupied", "Cleaning", "Maintenance"].map(
            (status) => (
              <motion.div
                key={status}
                variants={{
                  hidden: { opacity: 0, y: 12 },
                  visible: { opacity: 1, y: 0 },
                }}
              >
                <StatTile
                  label={status}
                  value={stats.data[status]}
                  tone={STATUS_TONE[status]}
                  active={filter === status}
                  onClick={() => setFilter(filter === status ? "" : status)}
                />
              </motion.div>
            ),
          )}
        </motion.div>
      )}

      <ErrorBanner
        message={rooms.error || bookings.error || availability.error}
        onRetry={refresh}
      />

      <Card
        className="relative z-30 overflow-visible"
        title={
          <div className="flex items-center gap-2">
            <CalendarDays size={17} className="text-(--text-secondary)" />
            <span>Stay-date availability</span>
          </div>
        }
      >
        <div className="relative z-20 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1.2fr_0.8fr] lg:items-end">
          <Field label="Check-in date">
            <Input
              type="date"
              min={today()}
              value={stay.check_in}
              onChange={(e) =>
                setStay((v) => ({ ...v, check_in: e.target.value }))
              }
            />
          </Field>
          <Field label="Check-out date">
            <Input
              type="date"
              min={stay.check_in}
              value={stay.check_out}
              onChange={(e) =>
                setStay((v) => ({ ...v, check_out: e.target.value }))
              }
            />
          </Field>
          <Field label="Find a room">
            <div className="relative">
              <Search
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-(--text-muted)"
              />
              <Input
                className="pl-9"
                placeholder="Room number or type..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </Field>
          <Field label="Floor">
            <div className="relative z-50 min-w-0">
              <Select
                value={floorFilter}
                onChange={(e) => setFloorFilter(e.target.value)}
              >
                <option value="all">All floors</option>
                {floors.map((floor) => (
                  <option key={floor} value={floor}>
                    Floor {floor}
                  </option>
                ))}
              </Select>
            </div>
          </Field>
        </div>
        {!stayValid && (
          <p className="mt-2 text-xs text-rose-600">
            Check-out must be after check-in.
          </p>
        )}
        <p className="mt-3 text-[11px] text-(--text-muted)">
          Availability is verified by the server for the selected dates. A room
          may be occupied today but available after the current guest checks
          out.
        </p>
      </Card>

      <Card
        title={
          <div className="flex flex-wrap items-center gap-2">
            <span>Room inventory · selected dates</span>
            <Badge tone="slate">
              {visibleRooms.length} shown · {rooms.meta.total} total
            </Badge>
          </div>
        }
        actions={
          <div className="flex flex-wrap gap-1.5">
            {[
              "",
              "Available",
              "Reserved",
              "Occupied",
              "Cleaning",
              "Maintenance",
              "Unavailable",
            ].map((status) => (
              <button
                key={status || "all"}
                onClick={() => setFilter(status)}
                className={`rounded-lg px-2.5 py-1.5 text-[13px] font-semibold transition ${filter === status ? "bg-brand-600 text-white" : "bg-(--surface-muted) text-(--text-secondary) hover:bg-brand-50"}`}
              >
                {status || "All"}
              </button>
            ))}
          </div>
        }
      >
        {availability.loading && lastAvailabilityData !== null && (
          <div
            className="mb-3 flex items-center gap-2 rounded-lg border px-3 py-2 text-xs"
            style={{
              background: "var(--surface-muted)",
              borderColor: "var(--border)",
              color: "var(--text-secondary)",
            }}
          >
            <RefreshCw size={13} className="animate-spin" />
            Updating room availability...
          </div>
        )}
        {rooms.isUpdating && roomRows.length > 0 && (
          <div
            className="mb-3 flex items-center gap-2 rounded-lg border px-3 py-2 text-xs"
            style={{
              background: "var(--surface-muted)",
              borderColor: "var(--border)",
              color: "var(--text-secondary)",
            }}
          >
            <RefreshCw size={13} className="animate-spin" />
            Updating room inventory...
          </div>
        )}
        {rooms.loading && roomRows.length === 0 && (
          <div className="py-10 text-center text-sm text-(--text-muted)">
            Loading rooms...
          </div>
        )}

        {!rooms.loading && roomRows.length === 0 && !rooms.error && (
          <div className="py-10 text-center text-sm text-(--text-muted)">
            No rooms found.
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {visibleRooms.map((room) => {
            const booking = bookingForRoom(room);
            const displayStatus = roomDisplayStatus(room, booking);
            const tone = {
              Available: "green",
              Reserved: "amber",
              Occupied: "blue",
              Cleaning: "violet",
              Maintenance: "red",
              Unavailable: "slate",
            }[displayStatus];
            const isActionable =
              canReserve &&
              availabilityReady &&
              stayValid &&
              displayStatus === "Available";
            return (
              <motion.div
                key={room.room_id}
                initial={false}
                whileHover={{ y: -2 }}
                transition={{
                  duration: 0.16,
                  ease: "easeOut",
                }}
                className="
    group rounded-2xl border border-(--border)
    bg-(--surface) p-3 shadow-sm
    transition-[border-color,box-shadow,transform] duration-200
    hover:border-(--hotel-accent) hover:shadow-md
  "
              >
                <button
                  type="button"
                  onClick={() => openRoom(room, booking, displayStatus)}
                  className="block w-full rounded-xl p-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="grid h-10 w-10 place-items-center rounded-xl bg-(--surface-muted) text-(--text-secondary)">
                        <BedDouble size={19} />
                      </div>
                      <div>
                        <p className="text-base font-bold text-(--text-primary)">
                          Room {room.room_number}
                        </p>
                        <p className="text-[11px] text-(--text-muted)">
                          Floor {room.floor} · {room.room_type}
                        </p>
                      </div>
                    </div>
                    <Badge tone={tone}>{displayStatus}</Badge>
                  </div>
                  <div className="mt-4 flex items-end justify-between gap-3">
                    <div>
                      <p className="text-lg font-bold tabular-nums text-(--text-primary)">
                        {money(room.price_per_night)}
                      </p>
                      <p className="text-[10px] text-(--text-muted)">
                        per night · Sleeps {room.capacity}
                      </p>
                    </div>
                    <span
                      className={`rounded-lg px-2.5 py-1.5 text-[10px] font-semibold ${isActionable ? "bg-brand-50 text-brand-700" : "bg-(--surface-muted) text-(--text-secondary)"}`}
                    >
                      {isActionable
                        ? "＋ New reservation"
                        : displayStatus === "Occupied"
                          ? "Open in-house stay"
                          : displayStatus === "Reserved"
                            ? "Open reservation"
                            : displayStatus === "Unavailable"
                              ? "Not available for dates"
                              : "Room details"}
                    </span>
                  </div>
                  {booking && (
                    <div className="mt-3 flex items-center gap-2 border-t border-(--border) pt-3">
                      <div className="grid h-7 w-7 place-items-center rounded-full bg-(--surface-muted) text-(--text-secondary)">
                        <UserRound size={13} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-(--text-primary)">
                          {booking.guest_name || "Guest assigned"}
                        </p>
                        <p className="text-[10px] text-(--text-muted)">
                          {date(booking.check_in)} – {date(booking.check_out)}
                        </p>
                      </div>
                    </div>
                  )}
                </button>
                {canSetStatus &&
                  !["Occupied", "Reserved"].includes(room.status) && (
                    <div className="mt-2 flex justify-end border-t border-(--border) pt-2">
                      <button
                        type="button"
                        onClick={() => setStatusFor(room)}
                        className="rounded-lg px-2.5 py-1.5 text-[10px] font-semibold text-(--text-secondary) transition hover:bg-(--surface-muted) hover:text-(--text-primary)"
                      >
                        Update room status
                      </button>
                    </div>
                  )}
              </motion.div>
            );
          })}
        </div>
        {rooms.hasMore && (
          <div className="mt-5 flex flex-col items-center gap-2 border-t border-(--border) pt-4">
            <p className="text-xs text-(--text-muted)">
              Showing {roomRows.length} of {rooms.meta.total} rooms
            </p>

            <Button
              variant="secondary"
              onClick={rooms.loadMore}
              disabled={rooms.loadingMore || rooms.isUpdating}
            >
              {rooms.loadingMore ? (
                <>
                  <RefreshCw size={14} className="animate-spin" />
                  Loading rooms...
                </>
              ) : (
                "Load 30 more rooms"
              )}
            </Button>
          </div>
        )}
      </Card>

      {editing && (
        <RoomForm
          room={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
      {statusFor && (
        <StatusForm
          room={statusFor}
          onClose={() => setStatusFor(null)}
          onSaved={() => {
            setStatusFor(null);
            refresh();
          }}
        />
      )}
      {reservationRoom && (
        <BookingForm
          initialRoomId={reservationRoom.room_id}
          onClose={() => setReservationRoom(null)}
          onSaved={(id, action) => {
            setReservationRoom(null);
            refresh();
            setOpenBookingId(id);
            if (action === "checked_in")
              showToast({
                title: "Guest checked in",
                message: "Reservation confirmed and check-in completed.",
                type: "success",
              });
            else if (action === "checkin_failed")
              showToast({
                title: "Reservation created",
                message:
                  "Check-in could not be completed. Open the reservation to review and retry.",
                type: "error",
              });
            else
              showToast({
                title: "Reservation confirmed",
                message: "The room has been assigned to the guest.",
                type: "success",
              });
          }}
        />
      )}
      {openBookingId && (
        <BookingDetail
          bookingId={openBookingId}
          onClose={() => setOpenBookingId(null)}
          onChanged={refresh}
        />
      )}
    </div>
  );
}

function StatTile({ label, value, tone = "slate", active, onClick }) {
  const tones = {
    green: {
      dot: "bg-emerald-500",
      iconBg: "bg-emerald-50",
      iconText: "text-emerald-600",
      ring: "ring-emerald-500/10",
    },
    amber: {
      dot: "bg-amber-500",
      iconBg: "bg-amber-50",
      iconText: "text-amber-600",
      ring: "ring-amber-500/10",
    },
    blue: {
      dot: "bg-blue-500",
      iconBg: "bg-blue-50",
      iconText: "text-blue-600",
      ring: "ring-blue-500/10",
    },
    violet: {
      dot: "bg-violet-500",
      iconBg: "bg-violet-50",
      iconText: "text-violet-600",
      ring: "ring-violet-500/10",
    },
    red: {
      dot: "bg-red-500",
      iconBg: "bg-red-50",
      iconText: "text-red-600",
      ring: "ring-red-500/10",
    },
    slate: {
      dot: "bg-accent-500",
      iconBg: "bg-accent-50",
      iconText: "text-accent-700",
      ring: "ring-accent-500/15",
    },
  };

  const style = tones[tone] || tones.slate;

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`
        group relative w-full min-w-0 overflow-hidden
        rounded-2xl border bg-(--surface)
        p-4 text-left
        transition-all duration-300 ease-out
        hover:-translate-y-1 hover:shadow-lg
        focus-visible:outline-none focus-visible:ring-2
        focus-visible:ring-brand-400 focus-visible:ring-offset-2
        ${active
          ? "border-accent-300 shadow-md ring-2 ring-accent-500/15"
          : "border-(--border) shadow-sm hover:border-accent-200"
        }
      `}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-semibold tracking-wide text-(--text-secondary)">
          {label}
        </span>

        <span
          className={`
            grid h-9 w-9 shrink-0 place-items-center
            rounded-xl ${style.iconBg} ${style.iconText}
            ring-1 ${style.ring}
            transition-transform duration-300
            group-hover:scale-105
          `}
        >
          <span className={`h-2.5 w-2.5 rounded-full ${style.dot}`} />
        </span>
      </div>

      <div className="mt-4 flex items-end justify-between gap-2">
        <p className="text-[28px] font-bold leading-none tracking-tight tabular-nums text-(--text-primary)">
          {value ?? 0}
        </p>

        <span
          className={`
            mb-0.5 text-[10px] font-bold uppercase tracking-wider
            ${active ? "text-accent-700" : "text-(--text-muted)"}
          `}
        >
          {active ? "Active filter" : "View rooms"}
        </span>
      </div>

      <div
        className={`
  absolute inset-x-0 bottom-0 h-0.75
  origin-left bg-accent-500
  transition-transform duration-300
  ${active ? "scale-x-100" : "scale-x-0 group-hover:scale-x-100"}
`}
      />
    </button>
  );
}

function RoomForm({ room, onClose, onSaved }) {
  const isNew = !room.room_id;
  const { run, busy, error } = useMutation();

  const [form, setForm] = useState({
    room_number: room.room_number ?? "",
    floor: room.floor ?? 1,
    room_type: room.room_type ?? "Standard",
    price_per_night: room.price_per_night ?? "",
    capacity: room.capacity ?? 2,
  });

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(event) {
    event.preventDefault();

    const body = {
      ...form,
      floor: Number(form.floor),
      capacity: Number(form.capacity),
    };

    const result = await run((api) =>
      isNew
        ? api.post("/rooms", body)
        : api.put(`/rooms/${room.room_id}`, body),
    );

    if (result.ok) onSaved();
  }

  return (
    <Modal
      open
      title={isNew ? "Add a room" : `Edit room ${room.room_number}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy}>
            {busy ? "Saving..." : "Save room"}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-5">
        <ErrorBanner message={error} />

        {/* Form introduction */}
        <div className="flex items-start gap-3 rounded-xl border border-brand-100 bg-brand-50/60 p-4">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-(--surface) text-brand-600 shadow-sm ring-1 ring-brand-100">
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 21V8l9-5 9 5v13" />
              <path d="M3 10h18M7 21v-7h10v7" />
            </svg>
          </div>

          <div className="min-w-0">
            <p className="text-sm font-semibold text-(--text-primary)">
              {isNew ? "Room information" : "Update room details"}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-(--text-secondary)">
              {isNew
                ? "Add the room details to make it available in your hotel inventory."
                : "Update the room configuration and pricing details."}
            </p>
          </div>
        </div>

        {/* Room details */}
        <div>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-(--text-secondary)">
              Basic details
            </h3>
            <span className="text-[10px] font-medium text-(--text-muted)">
              * Required fields
            </span>
          </div>

          <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
            <Field label="Room number" required>
              <Input
                value={form.room_number}
                onChange={set("room_number")}
                required
                maxLength={10}
              />
            </Field>

            <Field label="Floor" required>
              <Input
                type="number"
                min="0"
                value={form.floor}
                onChange={set("floor")}
                required
              />
            </Field>

            <Field label="Type" required>
              <Select value={form.room_type} onChange={set("room_type")}>
                {ROOM_TYPES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </Select>
            </Field>

            <Field
              label="Sleeps"
              required
              hint="Maximum number of guests allowed in this room."
            >
              <Input
                type="number"
                min="1"
                max="20"
                value={form.capacity}
                onChange={set("capacity")}
                required
              />
            </Field>
          </div>
        </div>

        {/* Pricing */}
        <div className="rounded-xl border border-(--border) bg-(--surface-muted) p-4">
          <div className="mb-3 flex items-center gap-2">
            <div
              className="grid h-8 w-8 place-items-center rounded-lg"
              style={{
                backgroundColor:
                  "color-mix(in srgb, var(--hotel-accent) 14%, var(--surface))",
                color: "var(--hotel-primary)",
              }}
            >
              <svg
                viewBox="0 0 24 24"
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
              </svg>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-(--text-primary)">
                Room pricing
              </h3>
              <p className="text-[11px] text-(--text-secondary)">
                Set the standard nightly rate.
              </p>
            </div>
          </div>

          <Field label="Price per night" required>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={form.price_per_night}
              onChange={set("price_per_night")}
              required
            />
          </Field>
        </div>

        <button type="submit" className="hidden" aria-hidden />
      </form>
    </Modal>
  );
}

function StatusForm({ room, onClose, onSaved }) {
  const options = MANUAL_TRANSITIONS[room.status] ?? [];
  const { run, busy, error } = useMutation();
  const [status, setStatus] = useState(options[0] ?? "");

  async function submit() {
    const result = await run((api) =>
      api.patch(`/rooms/${room.room_id}/status`, { status }),
    );

    if (result.ok) onSaved();
  }

  return (
    <Modal
      open
      title={`Room ${room.room_number}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy || !status}>
            {busy ? "Saving..." : `Set ${status}`}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <ErrorBanner message={error} />

        {/* Room identity */}
        <div className="flex items-center gap-3 rounded-xl border border-(--border) bg-(--surface-muted) p-4">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 21V8l9-5 9 5v13" />
              <path d="M3 10h18M7 21v-7h10v7" />
            </svg>
          </div>

          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-(--text-muted)">
              Room number
            </p>
            <p className="mt-0.5 text-lg font-bold tracking-tight text-(--text-primary)">
              {room.room_number}
            </p>
          </div>

          <div className="ml-auto text-right">
            <p className="text-[10px] font-medium text-(--text-muted)">
              Current status
            </p>
            <div className="mt-1">
              <Badge status={room.status} />
            </div>
          </div>
        </div>

        {/* Status transition */}
        <div>
          <div className="mb-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-(--text-secondary)">
              Update room status
            </h3>
            <p className="mt-1 text-xs text-(--text-muted)">
              Select an allowed destination status for this room.
            </p>
          </div>

          <div className="rounded-xl border border-(--border) bg-(--surface) p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-(--text-muted)">
                  Current
                </p>
                <div className="rounded-lg bg-(--surface-muted) px-3 py-3">
                  <Badge status={room.status} />
                </div>
              </div>

              <div
                className="mt-5 grid h-8 w-8 shrink-0 place-items-center rounded-full"
                style={{
                  backgroundColor:
                    "color-mix(in srgb, var(--hotel-accent) 15%, var(--surface))",
                  color: "var(--hotel-primary)",
                }}
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </div>

              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-accent-700">
                  New status
                </p>

                <div className="rounded-lg border border-accent-200 bg-accent-50/50 px-3 py-3">
                  <span className="text-sm font-semibold text-accent-800">
                    {status || "Select status"}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <Field
          label="Change to"
          hint="Only the moves a person is allowed to make are listed. Occupied and Reserved follow from check-in and booking."
        >
          <Select value={status} onChange={(e) => setStatus(e.target.value)}>
            {options.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </Select>
        </Field>

        {status === "Available" && (
          <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-4">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-amber-100 text-amber-700">
              <svg
                viewBox="0 0 24 24"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 9v4M12 17h.01" />
                <path d="M10.3 3.9 2.7 17a2 2 0 0 0 1.7 3h15.2a2 2 0 0 0 1.7-3l-7.6-13.1a2 2 0 0 0-3.4 0Z" />
              </svg>
            </div>

            <div>
              <p className="text-sm font-semibold text-amber-900">
                Availability check
              </p>
              <p className="mt-1 text-xs leading-relaxed text-amber-800">
                The server will refuse this if a guest is still checked in, a
                fault is open, or a clean is outstanding.
              </p>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
