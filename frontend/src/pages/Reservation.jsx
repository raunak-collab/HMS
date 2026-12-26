/**
 * HMS — Bookings
 *
 * Presentation update only.
 * Existing booking endpoints, validation, room availability checks,
 * permissions and booking creation flow are preserved.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../context/useAuth.js";
import { api } from "../lib/api.js";
import { date, money } from "../lib/format.js";
import Spinner from "../components/Spinner.jsx";
import ErrorBanner from "../components/ErrorBanner.jsx";
import BookingDetail from "../components/BookingDetail.jsx";
import {
  Badge,
  Button,
  Card,
  Input,
  Select,
  Table,
} from "../components/ui.jsx";

import { motion } from "framer-motion";
import { useNavigate } from "react-router-dom";

import {
  CalendarCheck,
  BadgeCheck,
  LogIn,
  LogOut,
  Clock3,
  CalendarX,
  BedDouble,
  BedSingle,
  Wallet,
  Users,
  Plus,
  Search,
  X,
  TicketCheck,
  CircleCheck,
} from "lucide-react";

const STATUSES = ["", "Confirmed", "CheckedIn", "CheckedOut", "Cancelled"];



const BOOKING_PAGE_SIZE = 30;

function usePagedBookingList(status, search, refreshKey) {
  const [allBookings, setAllBookings] = useState([]);
  const [meta, setMeta] = useState({
    page: 1,
    limit: BOOKING_PAGE_SIZE,
    total: 0,
    pages: 0,
  });

  const [bookingsLoading, setBookingsLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [bookingsError, setBookingsError] = useState("");

  const requestId = useRef(0);
  const hasLoaded = useRef(false);

  // Page cache: query + page number
  const pageCache = useRef(new Map());

  const normalizedSearch = search.trim();
  const queryKey = `${refreshKey}::${status}::${normalizedSearch}`;

  const makeParams = useCallback((page) => {
    const params = new URLSearchParams({
      page: String(page),
      limit: String(BOOKING_PAGE_SIZE),
    });

    if (status) params.set("status", status);
    if (normalizedSearch) params.set("search", normalizedSearch);

    return params;
  }, [status, normalizedSearch]);

  // First page: keep existing rows visible while new results load.
  useEffect(() => {
    let cancelled = false;
    const currentRequest = ++requestId.current;
    const cacheKey = `${queryKey}:1`;

    setBookingsError("");
    setIsUpdating(true);

    const cached = pageCache.current.get(cacheKey);

    if (cached) {
      setAllBookings(cached.data);
      setMeta(cached.meta);
      hasLoaded.current = true;
      setBookingsLoading(false);
      setIsUpdating(false);
      return () => {
        cancelled = true;
      };
    }

    if (!hasLoaded.current) {
      setBookingsLoading(true);
    } else {
      setBookingsLoading(false);
    }

    const timer = setTimeout(async () => {
      try {
        const response = await api.get(
          `/bookings?${makeParams(1)}`
        );

        if (cancelled || currentRequest !== requestId.current) return;

        const result = {
          data: response.data?.data ?? [],
          meta: response.data?.meta ?? {
            page: 1,
            limit: BOOKING_PAGE_SIZE,
            total: 0,
            pages: 0,
          },
        };

        pageCache.current.set(cacheKey, result);

        setAllBookings(result.data);
        setMeta(result.meta);
        hasLoaded.current = true;
      } catch (error) {
        if (!cancelled && currentRequest === requestId.current) {
          setBookingsError(
            error.response?.data?.message ||
            "Could not load bookings. Please try again."
          );
        }
      } finally {
        if (!cancelled && currentRequest === requestId.current) {
          setBookingsLoading(false);
          setIsUpdating(false);
        }
      }
    }, normalizedSearch ? 350 : 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [queryKey, makeParams, normalizedSearch]);

  // Silently prefetch the next page without changing visible rows.
  useEffect(() => {
    if (
      !hasLoaded.current ||
      bookingsLoading ||
      meta.page >= meta.pages
    ) {
      return;
    }

    const nextPage = meta.page + 1;
    const cacheKey = `${queryKey}:${nextPage}`;

    if (pageCache.current.has(cacheKey)) return;

    const currentRequest = requestId.current;

    const request = api.get(
      `/bookings?${makeParams(nextPage)}`
    ).then((response) => {
      if (currentRequest !== requestId.current) return null;

      const result = {
        data: response.data?.data ?? [],
        meta: response.data?.meta ?? meta,
      };

      pageCache.current.set(cacheKey, result);
      return result;
    }).catch(() => {
      // Prefetch failure is non-blocking.
      // The user can still load this page manually.
      return null;
    });

    pageCache.current.set(cacheKey, request);
  }, [
    queryKey,
    meta.page,
    meta.pages,
    bookingsLoading,
    makeParams,
  ]);

  const loadMoreBookings = useCallback(async () => {
    if (
      bookingsLoading ||
      loadingMore ||
      meta.page >= meta.pages
    ) {
      return;
    }

    const currentRequest = requestId.current;
    const nextPage = meta.page + 1;
    const cacheKey = `${queryKey}:${nextPage}`;

    setLoadingMore(true);
    setBookingsError("");

    try {
      let result = pageCache.current.get(cacheKey);

      // Use prefetched data if available; otherwise fetch normally.
      if (result && typeof result.then === "function") {
        result = await result;
      }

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

      if (
        !result ||
        currentRequest !== requestId.current
      ) {
        return;
      }

      setAllBookings((previous) => {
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
    } catch (error) {
      if (currentRequest === requestId.current) {
        setBookingsError(
          error.response?.data?.message ||
          "Could not load more bookings."
        );
      }
    } finally {
      if (currentRequest === requestId.current) {
        setLoadingMore(false);
      }
    }
  }, [
    bookingsLoading,
    loadingMore,
    meta,
    queryKey,
    makeParams,
  ]);

  return {
    allBookings,
    bookingsLoading,
    bookingsError,
    loadingMore,
    isUpdating,
    loadMoreBookings,
    meta,
    hasMore: meta.page < meta.pages,
  };
}

export default function Reservation() {
  const { role } = useAuth();
  const navigate = useNavigate();

  const frontDesk = ["Admin", "Manager", "Receptionist"].includes(role);

  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");

  const [refreshKey, setRefreshKey] = useState(0);
  const [openId, setOpenId] = useState(null);

  const {
    allBookings,
    bookingsLoading,
    bookingsError,
    loadingMore,
    isUpdating,
    loadMoreBookings,
    meta,
    hasMore,
  } = usePagedBookingList(status, search, refreshKey);

  function refresh() {
    setRefreshKey((current) => current + 1);
  }

  // Search is performed by the backend across all matching database records.
  const displayedBookings = allBookings;

  const confirmedCount = allBookings.filter(
    (b) => b.booking_status === "Confirmed"
  ).length;

  const checkedInCount = allBookings.filter(
    (b) => b.booking_status === "CheckedIn"
  ).length;

  const checkedOutCount = allBookings.filter(
    (b) => b.booking_status === "CheckedOut"
  ).length;

  const cancelledCount = allBookings.filter(
    (b) => b.booking_status === "Cancelled"
  ).length;

  const columns = [
    {
      key: "booking_id",
      header: "Booking ID",
      nowrap: true,
      render: (b) => (
        <span
          className="font-bold tracking-tight text-(--hotel-primary)"
        >
          BKG-{String(b.display_booking_number).padStart(3, "0")}
        </span>
      ),
    },
    {
      key: "guest_name",
      header: "Guest",
      nowrap: true,
      render: (b) => (
        <div className="min-w-0">
          <span className="block font-semibold text-(--text-primary)">
            {b.guest_name}
          </span>
          <span className="mt-0.5 block text-[13px] text-(--text-muted)">
            {b.guest_phone || "No phone number"}
          </span>
        </div>
      ),
    },
    {
      key: "room_number",
      header: "Room",
      nowrap: true,
      render: (b) => (
        <span className="font-semibold text-(--text-primary)">
          {b.room_number || "—"}
        </span>
      ),
    },
    {
      key: "check_in",
      header: "Check in",
      nowrap: true,
      render: (b) => (
        <span className="text-(--text-secondary)">
          {date(b.check_in)}
        </span>
      ),
    },
    {
      key: "check_out",
      header: "Check out",
      nowrap: true,
      render: (b) => (
        <span className="text-(--text-secondary)">
          {date(b.check_out)}
        </span>
      ),
    },
    {
      key: "nights",
      header: "Nights",
      align: "right",
      render: (b) => (
        <span className="font-medium tabular-nums text-(--text-primary)">
          {b.nights}
        </span>
      ),
    },
    {
      key: "room_charge",
      header: "Room charge",
      align: "right",
      render: (b) => (
        <span className="font-semibold tabular-nums text-(--text-primary)">
          {money(b.room_charge)}
        </span>
      ),
    },
    {
      key: "booking_status",
      header: "Status",
      nowrap: true,
      render: (b) => <Badge status={b.booking_status} />,
    },
  ];

  const summaryCards = [
    {
      label: "Matching bookings",
      value: meta.total,
      description: "Total records matching filters",
      icon: CalendarCheck,
      color: "primary",
    },
    {
      label: "Confirmed loaded",
      value: confirmedCount,
      description: "Confirmed in loaded records",
      icon: CircleCheck,
      color: "accent",
    },
    {
      label: "Currently staying",
      value: checkedInCount,
      description: "Checked-in in loaded records",
      icon: LogIn,
      color: "success",
    },
    {
      label: "Completed loaded",
      value: checkedOutCount,
      description: "Checked-out in loaded records",
      icon: LogOut,
      color: "neutral",
    },
  ];

  const toneStyles = {
    primary: {
      background: "color-mix(in srgb, var(--hotel-primary) 12%, var(--surface-raised))",
      color: "var(--hotel-primary)",
    },
    accent: {
      background: "color-mix(in srgb, var(--hotel-accent) 13%, var(--surface-raised))",
      color: "var(--hotel-accent)",
    },
    success: {
      background: "color-mix(in srgb, #16a34a 12%, var(--surface-raised))",
      color: "var(--status-success, #16a34a)",
    },
    neutral: {
      background: "var(--surface-muted)",
      color: "var(--text-secondary)",
    },
  };

  return (
    <div className="space-y-7 pb-6">

      {/* Premium page header */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="
          relative isolate overflow-hidden rounded-3xl
          border border-(--border)
          bg-(--surface-raised)
          p-5 shadow-sm sm:p-7
        "
      >
        <div
          className="pointer-events-none absolute -right-16 -top-24 -z-10 h-64 w-64 rounded-full blur-3xl"
          style={{
            background:
              "color-mix(in srgb, var(--hotel-primary) 18%, transparent)",
          }}
        />

        <div
          className="pointer-events-none absolute -bottom-24 right-1/4 -z-10 h-48 w-48 rounded-full blur-3xl"
          style={{
            background:
              "color-mix(in srgb, var(--hotel-accent) 15%, transparent)",
          }}
        />

        <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
          <div className="min-w-0">
            <div
              className="mb-3 inline-flex items-center gap-2 rounded-full border px-3 py-1.5"
              style={{
                background:
                  "color-mix(in srgb, var(--hotel-primary) 8%, var(--surface))",
                borderColor:
                  "color-mix(in srgb, var(--hotel-primary) 22%, var(--border))",
              }}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ background: "var(--hotel-primary)" }}
              />
              <span
                className="text-[10px] font-bold uppercase tracking-[0.16em]"
                style={{ color: "var(--hotel-primary)" }}
              >
                Reservation management
              </span>
            </div>

            <h1 className="text-2xl font-bold tracking-tight text-(--text-primary) sm:text-[32px]">
              Bookings & Reservations
            </h1>

            <p className="mt-2 max-w-xl text-sm sm:text-[15px] leading-relaxed text-(--text-secondary)">
              Manage guest reservations, room allocation, arrivals and
              departures from one place.
            </p>
          </div>

          {frontDesk && (
            <motion.div
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.97 }}
              className="shrink-0"
            >
              <Button
                onClick={() => navigate("/front-office/reservation-guest")}
                className="shadow-md text-white"
              >
                <Plus size={17} strokeWidth={2.4} />
                New reservation
              </Button>
            </motion.div>
          )}
        </div>
      </motion.section>

      {/* Booking summary */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.06 }}
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
      >

        {summaryCards.map((item, index) => {
          const Icon = item.icon;
          const tone = toneStyles[item.color];

          return (
            <motion.div
              key={item.label}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                delay: 0.08 + index * 0.05,
                duration: 0.35,
                ease: "easeOut",
              }}
              className="
        group relative overflow-hidden
        rounded-2xl border border-(--border)
        bg-(--surface-raised)
        p-4 sm:p-5
        shadow-sm
        transition-all duration-300
        hover:-translate-y-1
        hover:shadow-lg
      "
            >
              {/* Subtle top accent */}
              <div
                className="absolute inset-x-0 top-0 h-0.5 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
                style={{ background: tone.color }}
              />

              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold tracking-wide text-(--text-secondary)">
                    {item.label}
                  </p>

                  <p className="mt-2.5 text-[26px] font-bold leading-none tracking-tight tabular-nums text-(--text-primary) sm:text-[30px]">
                    {bookingsLoading ? "—" : item.value}
                  </p>

                  <p className="mt-2.5 text-[13px] leading-relaxed text-(--text-muted)">
                    {item.description}
                  </p>
                </div>

                {/* Icon */}
                <div
                  className="
            grid h-11 w-11 shrink-0 place-items-center
            rounded-xl border
            transition-all duration-300
            group-hover:scale-105 group-hover:rotate-3
          "
                  style={{
                    background: tone.background,
                    color: tone.color,
                    borderColor: `color-mix(in srgb, ${tone.color} 16%, transparent)`,
                  }}
                >
                  <Icon size={24} strokeWidth={1.9} />
                </div>
              </div>
            </motion.div>
          );
        })}

      </motion.section>

      {/* Main bookings table */}
      <motion.section
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, delay: 0.12 }}
      >
        <Card
          title="All bookings"
          actions={
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
              <div className="relative w-full sm:min-w-60">
                <Search
                  size={16}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-(--text-muted)"
                />

                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search reservations..."
                  className="w-full pl-9 pr-9"
                  aria-label="Search reservations"
                />

                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    className="
                      absolute right-3 top-1/2 -translate-y-1/2
                      text-(--text-muted) transition
                      hover:text-(--text-primary)
                    "
                    aria-label="Clear search"
                  >
                    <X size={15} />
                  </button>
                )}
              </div>

              <Select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-full sm:w-40"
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
          <ErrorBanner
            message={bookingsError}
            onRetry={refresh}
          />

          {bookingsLoading && allBookings.length === 0 ? (
            <div className="flex min-h-64 items-center justify-center">
              <Spinner label="Loading all bookings..." />
            </div>
          ) : (
            <>
              {/* Table information bar */}
              <div
                className="
                  mb-4 flex flex-wrap items-center justify-between
                  gap-3 rounded-xl border border-(--border)
                  bg-(--surface-muted) px-3.5 py-3
                "
              >
                <div className="flex min-w-0 items-center gap-2">
                  <div
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-lg"
                    style={{
                      background:
                        "color-mix(in srgb, var(--hotel-primary) 12%, var(--surface-raised))",
                      color: "var(--hotel-primary)",
                    }}
                  >
                    <BedDouble size={23} />
                  </div>

                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-(--text-primary)">
                      Reservation records
                    </p>

                    <p className="text-xs text-(--text-muted)">
                      {isUpdating
                        ? "Updating reservation results..."
                        : search.trim()
                          ? `${meta.total} matching bookings found`
                          : `Showing ${displayedBookings.length} of ${meta.total} bookings`}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {cancelledCount > 0 && (
                    <span
                      className="
      rounded-lg border px-2.5 py-1
      text-[10px] font-semibold
    "
                      style={{
                        color: "var(--status-danger, #dc2626)",
                        borderColor:
                          "color-mix(in srgb, #dc2626 25%, var(--border))",
                        background:
                          "color-mix(in srgb, #dc2626 8%, var(--surface-raised))",
                      }}
                    >
                      {cancelledCount} cancelled loaded
                    </span>
                  )}

                  <span
                    className="
                      rounded-lg border border-(--border)
                      bg-(--surface-raised) px-2.5 py-1
                      text-[11px] font-semibold text-(--text-secondary)
                    "
                  >
                    {status || "All statuses"}
                  </span>
                </div>
              </div>

              <Table
                columns={columns}
                rows={displayedBookings}
                keyOf={(b) => b.booking_id}
                onRowClick={(b) => setOpenId(b.booking_id)}
                empty={
                  search.trim()
                    ? `No reservations found for "${search}".`
                    : status
                      ? `No ${status} bookings.`
                      : "No bookings yet."
                }
              />

              {/* Load more */}
              {hasMore && (
                <div className="mt-5 flex flex-col items-center gap-2 border-t border-(--border) pt-5">
                  <Button
                    variant="outline"
                    className="text-white"
                    onClick={loadMoreBookings}
                    disabled={loadingMore || bookingsLoading}
                  >
                    {loadingMore ? (
                      <Spinner label="Loading more..." />
                    ) : (
                      <>
                        <Plus size={16} />
                        Load more bookings
                        <span className="ml-1">
                          (+{Math.min(30, meta.total - displayedBookings.length)})
                        </span>
                      </>
                    )}
                  </Button>

                  <p className="text-xs text-(--text-muted)">
                    Showing {displayedBookings.length} of {meta.total} bookings
                  </p>
                </div>
              )}

              {!hasMore && meta.total > 0 && (
                <p className="mt-5 text-center text-xs text-(--text-muted)">
                  All {meta.total} matching bookings are displayed.
                </p>
              )}
            </>
          )}
        </Card>
      </motion.section>


      {/* Booking details */}
      {openId && (
        <BookingDetail
          bookingId={openId}
          onClose={() => setOpenId(null)}
          onChanged={refresh}
          onNavigateBooking={(nextBookingId) => {
            setOpenId(nextBookingId);
          }}
        />
      )}
    </div>
  );
}

