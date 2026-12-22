import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowUpRight,
  CalendarDays,
  ClipboardList,
  DoorOpen,
  LogIn,
  LogOut,
  Users,
  BedDouble,
  Sparkles,
  ChevronDown,
} from "lucide-react";

import { useResource } from "../hooks/useResource.js";
import { useAuth } from "../context/useAuth.js";
import { date } from "../lib/format.js";
import { Button, Card, EmptyState } from "../components/ui.jsx";
import Spinner from "../components/Spinner.jsx";
import ErrorBanner from "../components/ErrorBanner.jsx";
import BookingDetail from "../components/BookingDetail.jsx";

const ACTIONS = [
  {
    title: "Reservations",
    description: "Create, update and manage guest bookings.",
    to: "/front-office/reservations",
    icon: ClipboardList,
    tone: "primary",
    eyebrow: "BOOKING MANAGEMENT",
  },
  {
    title: "Reservation calendar",
    description: "View room bookings across dates.",
    to: "/front-office/calendar",
    icon: CalendarDays,
    tone: "accent",
    eyebrow: "SCHEDULE & AVAILABILITY",
  },
  {
    title: "Room rack",
    description: "Monitor room status and room inventory.",
    to: "/front-office/room-rack",
    icon: DoorOpen,
    tone: "secondary",
    eyebrow: "ROOM OPERATIONS",
  },
];

const TONE_STYLES = {
  primary: {
    backgroundColor:
      "color-mix(in srgb, var(--hotel-primary) 14%, var(--surface-raised))",
    color: "var(--hotel-primary)",
    borderColor:
      "color-mix(in srgb, var(--hotel-primary) 24%, var(--border))",
  },
  accent: {
    backgroundColor:
      "color-mix(in srgb, var(--hotel-accent) 16%, var(--surface-raised))",
    color: "var(--hotel-accent)",
    borderColor:
      "color-mix(in srgb, var(--hotel-accent) 28%, var(--border))",
  },
  secondary: {
    backgroundColor:
      "color-mix(in srgb, var(--hotel-primary) 9%, var(--hotel-accent) 9%, var(--surface-raised))",
    color: "var(--hotel-primary)",
    borderColor: "var(--border-accent)",
  },
};

function Metric({ label, value, detail, icon: Icon, tone = "primary" }) {
  return (
    <Card className="group relative overflow-hidden p-4 transition-all duration-300 hover:-translate-y-1 hover:shadow-[var(--shadow-card-hover)] sm:p-5">
      <div
        className="pointer-events-none absolute -right-8 -top-8 h-28 w-28 rounded-full opacity-40 blur-3xl transition-opacity duration-300 group-hover:opacity-75"
        style={{ background: "var(--hotel-primary)" }}
      />

      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-(--text-secondary)">
            {label}
          </p>

          <p className="mt-3 text-3xl font-extrabold tracking-tight text-(--text-primary) tabular-nums">
            {value}
          </p>

          <p className="mt-1.5 text-xs text-(--text-muted)">{detail}</p>
        </div>

        <span
          className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border shadow-sm transition-transform duration-300 group-hover:scale-110"
          style={TONE_STYLES[tone]}
        >
          <Icon size={20} strokeWidth={1.9} />
        </span>
      </div>

      <div
        className="absolute inset-x-0 bottom-0 h-[2px] opacity-0 transition-opacity duration-300 group-hover:opacity-100"
        style={{
          background:
            "linear-gradient(90deg, var(--hotel-primary), var(--hotel-accent))",
        }}
      />
    </Card>
  );
}

function SectionHeading({ eyebrow, title, description, icon: Icon }) {
  return (
    <div className="flex items-start gap-3">
      {Icon && (
        <div
          className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl border"
          style={TONE_STYLES.primary}
        >
          <Icon size={19} />
        </div>
      )}

      <div className="min-w-0">
        {eyebrow && (
          <p className="text-[10px] font-extrabold uppercase tracking-[0.17em] text-(--hotel-primary)">
            {eyebrow}
          </p>
        )}

        <h2 className="mt-0.5 text-lg font-extrabold tracking-tight text-(--text-primary)">
          {title}
        </h2>

        {description && (
          <p className="mt-1 text-sm leading-relaxed text-(--text-secondary)">
            {description}
          </p>
        )}
      </div>
    </div>
  );
}

export default function FrontOffice() {
  const { role } = useAuth();

  const canReadMovements = [
    "Admin",
    "Manager",
    "Receptionist",
    "Accountant",
    "Restaurant",
  ].includes(role);

  const frontDesk = ["Admin", "Manager", "Receptionist"].includes(role);

  const [openId, setOpenId] = useState(null);

  const stats = useResource("/rooms/stats");

  const movements = useResource("/bookings/today", {
    enabled: canReadMovements,
  });

  const roomStats = stats.data || {};
  const arrivals = movements.data?.arrivals || [];
  const departures = movements.data?.departures || [];

  const totalRooms = Number(roomStats.total || 0);
  const occupied = Number(roomStats.Occupied || 0);

  const occupancy = totalRooms
    ? Math.round((occupied / totalRooms) * 100)
    : 0;

  function refresh() {
    stats.reload();
    if (canReadMovements) movements.reload();
  }

  const visibleActions = ACTIONS.filter((action) => {
    if (action.to.endsWith("reservations")) {
      return [
        "Admin",
        "Manager",
        "Receptionist",
        "Accountant",
        "Restaurant",
      ].includes(role);
    }

    if (action.to.endsWith("calendar")) {
      return ["Admin", "Manager", "Receptionist"].includes(role);
    }

    return true;
  });

  return (
    <div className="space-y-7 sm:space-y-9">
      {/* Front office hero */}
      <motion.section
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="relative isolate overflow-hidden rounded-3xl border border-(--border-accent) shadow-[var(--shadow-card)]"
        style={{
          background:
            "linear-gradient(118deg, color-mix(in srgb, var(--hotel-primary) 96%, #101827), color-mix(in srgb, var(--hotel-primary) 68%, var(--hotel-accent) 32%))",
        }}
      >
        {/* Decorative background */}
        <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
          <div
            className="absolute -right-16 -top-28 h-80 w-80 rounded-full opacity-20 blur-3xl"
            style={{ background: "var(--hotel-accent)" }}
          />
          <div
            className="absolute -bottom-36 left-1/3 h-72 w-72 rounded-full opacity-15 blur-3xl"
            style={{ background: "var(--hotel-accent)" }}
          />
          <div className="absolute inset-0 opacity-[0.07] [background-image:linear-gradient(rgba(255,255,255,.3)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.3)_1px,transparent_1px)] [background-size:34px_34px]" />
        </div>

        <div className="relative flex flex-col justify-between gap-7 p-6 sm:p-8 lg:flex-row lg:items-end lg:p-9">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 backdrop-blur-md">
              <Sparkles size={12} className="text-white" />
              <span className="text-[9px] font-bold uppercase tracking-[0.17em] text-white/90">
                Hotel operations · Front office
              </span>
            </div>

            <h1 className="mt-5 text-3xl font-extrabold tracking-tight text-white! sm:text-4xl">
              Front Desk
            </h1>

            <p className="mt-3 max-w-xl text-sm leading-7 text-white/75! sm:text-[15px]">
              Manage reservations, room availability and the complete guest
              journey from one unified workspace.
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-2 text-xs font-semibold text-white/80">
              <span className="rounded-lg border border-white/15 bg-white/10 px-3 py-2">
                Reservations
              </span>
              <span className="rounded-lg border border-white/15 bg-white/10 px-3 py-2">
                Room operations
              </span>
              <span className="rounded-lg border border-white/15 bg-white/10 px-3 py-2">
                Guest movement
              </span>
            </div>
          </div>

          {/* Occupancy panel */}
          <div className="w-full rounded-2xl border border-white/20 bg-white/10 p-5 shadow-lg backdrop-blur-xl lg:max-w-[250px]">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-semibold text-white/75!">
                Current occupancy
              </p>
              <BedDouble size={18} className="text-white/80" />
            </div>

            <div className="mt-3 flex items-end gap-1">
              <span className="text-4xl font-extrabold tracking-tight text-white tabular-nums">
                {stats.loading ? "—" : occupancy}
              </span>
              <span className="mb-1 text-lg font-bold text-white/75">%</span>
            </div>

            <div className="mt-4 h-2 overflow-hidden rounded-full bg-black/15">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${stats.loading ? 0 : occupancy}%` }}
                transition={{ duration: 0.8, ease: "easeOut" }}
                className="h-full rounded-full"
                style={{
                  background:
                    "linear-gradient(90deg, #ffffff, var(--hotel-accent))",
                }}
              />
            </div>

            <p className="mt-3 text-[11px] font-medium text-white/70!">
              {occupied} of {totalRooms} rooms occupied
            </p>
          </div>
        </div>

        <div
          className="absolute inset-x-0 bottom-0 h-[3px]"
          style={{
            background:
              "linear-gradient(90deg, transparent, var(--hotel-accent), white, var(--hotel-primary), transparent)",
          }}
        />
      </motion.section>

      <ErrorBanner
        message={stats.error || movements.error}
        onRetry={refresh}
      />

      {/* Overview metrics */}
      <section className="space-y-4">
        <SectionHeading
          eyebrow="LIVE OVERVIEW"
          title="Today's overview"
          description="A quick snapshot of your hotel's current operations."
          icon={BedDouble}
        />

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {canReadMovements && (
            <Metric
              label="Today's arrivals"
              value={movements.loading ? "—" : arrivals.length}
              detail="Scheduled guest check-ins"
              icon={LogIn}
              tone="primary"
            />
          )}

          {canReadMovements && (
            <Metric
              label="Today's departures"
              value={movements.loading ? "—" : departures.length}
              detail="Scheduled guest check-outs"
              icon={LogOut}
              tone="accent"
            />
          )}

          <Metric
            label="Occupied rooms"
            value={stats.loading ? "—" : occupied}
            detail={`${occupancy}% occupancy`}
            icon={BedDouble}
            tone="secondary"
          />

          <Metric
            label="Available rooms"
            value={stats.loading ? "—" : Number(roomStats.Available || 0)}
            detail={`${Number(roomStats.Reserved || 0)} reserved · ${Number(roomStats.Cleaning || 0)} cleaning`}
            icon={DoorOpen}
            tone="accent"
          />
        </div>
      </section>

      {/* Front desk workspace */}
      <section className="space-y-4">
        <SectionHeading
          eyebrow="QUICK ACCESS"
          title="Front desk workspace"
          description="Choose an area to continue managing hotel operations."
          icon={ClipboardList}
        />

        <div className="grid gap-3 lg:grid-cols-3">
          {visibleActions.map(
            ({ title, description, to, icon: Icon, tone, eyebrow }, index) => (
              <motion.div
                key={to}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: index * 0.07, duration: 0.35 }}
              >
                <Link
                  to={to}
                  className="group block h-full rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-(--hotel-primary) focus-visible:ring-offset-2"
                >
                  <Card className="relative h-full overflow-hidden p-5 transition-all duration-300 group-hover:-translate-y-1 group-hover:shadow-[var(--shadow-card-hover)] sm:p-6">
                    <div
                      className="absolute inset-x-0 top-0 h-[2px] opacity-50 transition-opacity group-hover:opacity-100"
                      style={{
                        background:
                          "linear-gradient(90deg, var(--hotel-primary), var(--hotel-accent))",
                      }}
                    />

                    <div className="flex items-start justify-between gap-3">
                      <span
                        className="grid h-12 w-12 place-items-center rounded-2xl border shadow-sm transition-transform duration-300 group-hover:scale-110"
                        style={TONE_STYLES[tone]}
                      >
                        <Icon size={22} strokeWidth={1.8} />
                      </span>

                      <span className="grid h-9 w-9 place-items-center rounded-xl border border-(--border) bg-(--surface-muted) text-(--text-muted) transition-all duration-300 group-hover:border-(--border-accent) group-hover:text-(--hotel-primary)">
                        <ArrowUpRight
                          size={17}
                          className="transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                        />
                      </span>
                    </div>

                    <p className="mt-5 text-[9px] font-extrabold uppercase tracking-[0.15em] text-(--hotel-primary)">
                      {eyebrow}
                    </p>

                    <h3 className="mt-1.5 text-base font-extrabold tracking-tight text-(--text-primary)">
                      {title}
                    </h3>

                    <p className="mt-2 text-sm leading-relaxed text-(--text-secondary)">
                      {description}
                    </p>

                    <div className="mt-5 flex items-center gap-2 text-xs font-bold text-(--hotel-primary)">
                      Open workspace
                      <ArrowUpRight size={14} />
                    </div>
                  </Card>
                </Link>
              </motion.div>
            ),
          )}
        </div>
      </section>

      {/* Arrivals and departures */}
      {canReadMovements && (
        <section className="space-y-4">
          <SectionHeading
            eyebrow="GUEST MOVEMENT"
            title="Arrivals & departures"
            description="Monitor guests checking in and checking out today."
            icon={Users}
          />

          <div className="grid items-start gap-4 lg:grid-cols-2">
            <MovementCard
              title="Arriving today"
              empty="Nobody is due to arrive today."
              rows={arrivals}
              loading={movements.loading}
              action={frontDesk ? "Check in" : null}
              onOpen={setOpenId}
              showLoadMore
            />

            <MovementCard
              title="Departing today"
              empty="Nobody is due to leave today."
              rows={departures}
              loading={movements.loading}
              action={frontDesk ? "Check out" : null}
              onOpen={setOpenId}
              showLoadMore
            />
          </div>
        </section>
      )}

      {/* Room status snapshot */}
      <Card className="relative overflow-hidden p-5 sm:p-6">
        <div
          className="pointer-events-none absolute -right-12 -top-16 h-44 w-44 rounded-full opacity-30 blur-3xl"
          style={{ background: "var(--hotel-primary)" }}
        />

        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <SectionHeading
            eyebrow="ROOM INVENTORY"
            title="Room status snapshot"
            description="Live status from the existing room records."
            icon={DoorOpen}
          />

          <Link
            to="/front-office/room-rack"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-(--border-accent) bg-(--surface-brand) px-3.5 py-2.5 text-xs font-bold text-(--hotel-primary) transition-all hover:-translate-y-0.5 hover:shadow-sm"
          >
            Open room rack
            <ArrowUpRight size={15} />
          </Link>
        </div>

        {stats.loading ? (
          <div className="relative pt-5">
            <Spinner label="Loading room status..." />
          </div>
        ) : (
          <div className="relative mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
            {[
              {
                label: "Available",
                value: Number(roomStats.Available || 0),
                color: "#16A34A",
                bg: "color-mix(in srgb, #16A34A 10%, var(--surface-raised))",
              },
              {
                label: "Reserved",
                value: Number(roomStats.Reserved || 0),
                color: "#D97706",
                bg: "color-mix(in srgb, #D97706 10%, var(--surface-raised))",
              },
              {
                label: "Occupied",
                value: Number(roomStats.Occupied || 0),
                color: "#2563EB",
                bg: "color-mix(in srgb, #2563EB 10%, var(--surface-raised))",
              },
              {
                label: "Cleaning",
                value: Number(roomStats.Cleaning || 0),
                color: "#7C3AED",
                bg: "color-mix(in srgb, #7C3AED 10%, var(--surface-raised))",
              },
              {
                label: "Maintenance",
                value: Number(roomStats.Maintenance || 0),
                color: "#DC2626",
                bg: "color-mix(in srgb, #DC2626 10%, var(--surface-raised))",
              },
            ].map((item, index) => (
              <motion.div
                key={item.label}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: index * 0.05 }}
                className="rounded-2xl border border-(--border) p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-(--border-accent) hover:shadow-sm"
                style={{ background: item.bg }}
              >
                <div className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full shadow-sm"
                    style={{ backgroundColor: item.color }}
                  />

                  <span className="text-xs font-semibold text-(--text-secondary)">
                    {item.label}
                  </span>
                </div>

                <p className="mt-3 text-2xl font-extrabold tracking-tight text-(--text-primary) tabular-nums">
                  {item.value}
                </p>
              </motion.div>
            ))}
          </div>
        )}
      </Card>

      {/* Booking details modal */}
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
   Arrivals / departures card
---------------------------------------- */

function MovementCard({
  title,
  rows,
  loading,
  empty,
  action,
  onOpen,
  showLoadMore = false,
}) {
  const arriving = title === "Arriving today";

  const [visibleCount, setVisibleCount] = useState(10);

  // Reset visible count when the list size changes.
  useEffect(() => {
    setVisibleCount(10);
  }, [rows?.length]);

  const visibleRows = showLoadMore
    ? rows.slice(0, visibleCount)
    : rows;

  const hasMore = showLoadMore && visibleCount < rows.length;

  function loadMore() {
    setVisibleCount((current) => Math.min(current + 10, rows.length));
  }

  return (
    <Card className="relative overflow-hidden p-4 sm:p-5">
      {/* Decorative brand accent */}
      <div
        className="absolute inset-x-0 top-0 h-[2px]"
        style={{
          background: arriving
            ? "linear-gradient(90deg, var(--hotel-primary), var(--hotel-accent))"
            : "linear-gradient(90deg, var(--hotel-accent), var(--hotel-primary))",
        }}
      />

      {/* Card heading */}
      <div className="mb-4 flex items-center justify-between gap-3 border-b border-(--border) pb-4">
        <div className="flex min-w-0 items-center gap-3">
          <div
            className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border"
            style={TONE_STYLES[arriving ? "primary" : "accent"]}
          >
            {arriving ? (
              <LogIn size={21} strokeWidth={1.8} />
            ) : (
              <LogOut size={21} strokeWidth={1.8} />
            )}
          </div>

          <div className="min-w-0">
            <h3 className="text-sm font-extrabold tracking-tight text-(--text-primary)">
              {title}
            </h3>

            <p className="mt-1 text-[11px] text-(--text-secondary)">
              {arriving ? "Expected check-ins" : "Expected check-outs"}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span className="hidden text-[10px] font-semibold uppercase tracking-wider text-(--text-muted) sm:inline">
            Today
          </span>

          <span
            className="grid h-8 min-w-8 place-items-center rounded-xl border px-2 text-xs font-extrabold tabular-nums"
            style={TONE_STYLES[arriving ? "primary" : "accent"]}
          >
            {rows?.length ?? 0}
          </span>
        </div>
      </div>

      {/* Card content */}
      {loading ? (
        <div className="py-7">
          <Spinner label="Loading..." />
        </div>
      ) : !rows?.length ? (
        <div className="rounded-2xl border border-dashed border-(--border-strong) bg-(--surface-muted) px-4 py-7">
          <EmptyState message={empty} />
        </div>
      ) : (
        <>
          <ul className="space-y-2">
            <AnimatePresence initial={false}>
              {visibleRows.map((b, index) => (
                <motion.li
                  key={b.booking_id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22, delay: index < 10 ? index * 0.025 : 0 }}
                  className="
                    group flex items-center justify-between gap-2
                    rounded-2xl border border-(--border)
                    bg-(--surface-raised) px-3 py-3
                    transition-all duration-200
                    hover:-translate-y-0.5
                    hover:border-(--border-accent)
                    hover:bg-(--surface-muted)
                    hover:shadow-sm
                    motion-reduce:transform-none
                    motion-reduce:transition-none
                  "
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div
                      className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border text-sm font-extrabold shadow-sm transition-transform duration-200 group-hover:scale-105"
                      style={TONE_STYLES[arriving ? "primary" : "accent"]}
                    >
                      {b.guest_name?.charAt(0)?.toUpperCase() || "G"}
                    </div>

                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-(--text-primary)">
                        {b.guest_name}
                      </p>

                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-(--text-secondary)">
                        <span className="font-semibold">
                          Room {b.room_number}
                        </span>

                        <span className="text-(--text-muted)">•</span>

                        <span>
                          {date(b.check_in)} → {date(b.check_out)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <Button
                    size="sm"
                    variant={action ? "primary" : "secondary"}
                    onClick={() => onOpen(b.booking_id)}
                  >
                    {action ?? "Open"}
                  </Button>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>

          {/* Load more — arrivals only */}
          {showLoadMore && (
            <div className="mt-4 border-t border-(--border) pt-4">
              <div className="flex flex-col items-center gap-2 sm:flex-row sm:justify-between">
                <p className="text-[11px] text-(--text-muted)">
                  Showing{" "}
                  <span className="font-bold text-(--text-primary)">
                    {visibleRows.length}
                  </span>{" "}
                  of{" "}
                  <span className="font-bold text-(--text-primary)">
                    {rows.length}
                  </span>{" "}
                  arrivals
                </p>

                {hasMore ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={loadMore}
                  >
                    Load more
                    <ChevronDown size={15} />
                  </Button>
                ) : (
                  <span className="text-[11px] font-semibold text-(--text-muted)">
                    All arrivals displayed
                  </span>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </Card>
  );
}