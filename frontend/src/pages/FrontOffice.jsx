
import { useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import {
  ArrowUpRight,
  CalendarDays,
  ClipboardList,
  DoorOpen,
  LogIn,
  LogOut,
  Users,
  BedDouble,
} from "lucide-react";
import { useResource } from "../hooks/useResource.js";
import { useAuth } from "../context/useAuth.js";
import { date } from "../lib/format.js";
import {  Button, Card, EmptyState } from "../components/ui.jsx";
import Spinner from "../components/Spinner.jsx";
import ErrorBanner from "../components/ErrorBanner.jsx";
import BookingDetail from "../components/BookingDetail.jsx";

const ACTIONS = [
  {
    title: "Reservations",
    description: "Create, update and manage guest bookings.",
    to: "/front-office/reservations",
    icon: ClipboardList,
    tone: "brand",
  },
  {
    title: "Reservation calendar",
    description: "View room bookings across dates.",
    to: "/front-office/calendar",
    icon: CalendarDays,
    tone: "blue",
  },
  {
    title: "Room rack",
    description: "Monitor room status and room inventory.",
    to: "/front-office/room-rack",
    icon: DoorOpen,
    tone: "violet",
  },
];

const TONES = {
  brand: "bg-brand-50 text-brand-700",
  blue: "bg-blue-50 text-blue-700",
  violet: "bg-violet-50 text-violet-700",
  amber: "bg-amber-50 text-amber-700",
  green: "bg-emerald-50 text-emerald-700",
};

function Metric({ label, value, detail, icon: Icon, tone = "brand" }) {
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-(--text-secondary)">
            {label}
          </p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-(--text-primary)">
            {value}
          </p>
          <p className="mt-1 text-xs text-(--text-muted)">{detail}</p>
        </div>

        <span
          className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${TONES[tone]}`}
        >
          <Icon size={19} />
        </span>
      </div>
    </Card>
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
    <div className="space-y-6 sm:space-y-7">
      {/* Front office hero */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="relative overflow-hidden rounded-3xl px-6 py-7 text-white shadow-xl sm:px-8 sm:py-8"
        style={{
          background:
            "linear-gradient(120deg, var(--hotel-primary), color-mix(in srgb, var(--hotel-primary) 68%, #101827))",
        }}
      >
        <div className="pointer-events-none absolute -right-12 -top-20 h-64 w-64 rounded-full bg-white/10 blur-3xl" />

        <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/65">
              Hotel operations · Front office
            </p>

            <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
              Front Desk
            </h1>

            <p className="mt-2 max-w-xl text-sm leading-relaxed text-white/75">
              Manage reservations, room availability and the guest journey
              from one workspace.
            </p>
          </div>

          <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-3 backdrop-blur-sm">
            <p className="text-xs text-white/65">Current occupancy</p>
            <p className="mt-1 text-2xl font-bold">
              {stats.loading ? "—" : `${occupancy}%`}
            </p>
            <p className="text-xs text-white/65">
              {occupied} of {totalRooms} rooms occupied
            </p>
          </div>
        </div>
      </motion.section>

      <ErrorBanner
        message={stats.error || movements.error}
        onRetry={refresh}
      />

      {/* Overview metrics */}
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {canReadMovements && (
          <Metric
            label="Today's arrivals"
            value={movements.loading ? "—" : arrivals.length}
            detail="Confirmed check-ins scheduled"
            icon={LogIn}
            tone="brand"
          />
        )}

        {canReadMovements && (
          <Metric
            label="Today's departures"
            value={movements.loading ? "—" : departures.length}
            detail="Guests due to check out"
            icon={LogOut}
            tone="amber"
          />
        )}

        <Metric
          label="Occupied rooms"
          value={stats.loading ? "—" : occupied}
          detail={`${occupancy}% occupancy`}
          icon={BedDouble}
          tone="blue"
        />

        <Metric
          label="Available rooms"
          value={stats.loading ? "—" : Number(roomStats.Available || 0)}
          detail={`${Number(roomStats.Reserved || 0)} reserved · ${Number(roomStats.Cleaning || 0)} cleaning`}
          icon={DoorOpen}
          tone="green"
        />
      </section>

      {/* Front desk workspace */}
      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-bold text-(--text-primary)">
            Front desk workspace
          </h2>

          <p className="mt-1 text-sm text-(--text-secondary)">
            Choose an area to continue managing hotel operations.
          </p>
        </div>

        <div className="grid gap-3 lg:grid-cols-3">
          {visibleActions.map(
            ({ title, description, to, icon: Icon, tone }, index) => (
              <motion.div
                key={to}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: index * 0.06 }}
              >
                <Link
                  to={to}
                  className="group block h-full rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                >
                  <Card className="h-full p-5 transition-all duration-200 group-hover:-translate-y-0.5 group-hover:shadow-lg">
                    <div className="flex items-start justify-between">
                      <span
                        className={`grid h-11 w-11 place-items-center rounded-xl ${TONES[tone]}`}
                      >
                        <Icon size={21} />
                      </span>

                      <ArrowUpRight
                        size={18}
                        className="text-(--text-muted) transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                      />
                    </div>

                    <h3 className="mt-4 font-bold text-(--text-primary)">
                      {title}
                    </h3>

                    <p className="mt-1 text-sm leading-relaxed text-(--text-secondary)">
                      {description}
                    </p>
                  </Card>
                </Link>
              </motion.div>
            ),
          )}
        </div>
      </section>

      {/* Arrivals and departures — same design as Reservations */}
      {canReadMovements && (
        <section className="grid items-start gap-4 lg:grid-cols-2">
          <MovementCard
            title="Arriving today"
            empty="Nobody is due to arrive today."
            rows={arrivals}
            loading={movements.loading}
            action={frontDesk ? "Check in" : null}
            onOpen={setOpenId}
          />

          <MovementCard
            title="Departing today"
            empty="Nobody is due to leave today."
            rows={departures}
            loading={movements.loading}
            action={frontDesk ? "Check out" : null}
            onOpen={setOpenId}
          />
        </section>
      )}

      {/* Room status snapshot */}
      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users size={18} className="text-(--text-secondary)" />

            <div>
              <h2 className="font-bold text-(--text-primary)">
                Room status snapshot
              </h2>

              <p className="text-xs text-(--text-muted)">
                Live status from the existing room records
              </p>
            </div>
          </div>

          <Link
            to="/front-office/room-rack"
            className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline"
          >
            Open room rack <ArrowUpRight size={15} />
          </Link>
        </div>

        {stats.loading ? (
          <div className="pt-4">
            <Spinner label="Loading room status..." />
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {[
              ["Available", "green"],
              ["Reserved", "amber"],
              ["Occupied", "blue"],
              ["Cleaning", "violet"],
              ["Maintenance", "red"],
            ].map(([label, color]) => (
              <div
                key={label}
                className="rounded-xl border border-(--border) bg-(--surface-muted) px-3 py-3"
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      {
                        green: "bg-emerald-500",
                        amber: "bg-amber-500",
                        blue: "bg-blue-500",
                        violet: "bg-violet-500",
                        red: "bg-red-500",
                      }[color]
                    }`}
                  />

                  <span className="text-xs font-medium text-(--text-secondary)">
                    {label}
                  </span>
                </div>

                <p className="mt-2 text-xl font-bold text-(--text-primary)">
                  {Number(roomStats[label] || 0)}
                </p>
              </div>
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

function MovementCard({ title, rows, loading, empty, action, onOpen }) {
  const arriving = title === "Arriving today";

  return (
    <Card>
      <div className="relative overflow-hidden">
        {/* Card heading */}
        <div className="mb-4 flex items-center justify-between gap-3 border-b border-(--border) pb-4">
          <div className="flex min-w-0 items-center gap-3">
            <div
              className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl"
              style={{
                backgroundColor: arriving
                  ? "color-mix(in srgb, var(--hotel-primary) 12%, var(--surface))"
                  : "color-mix(in srgb, var(--hotel-accent) 14%, var(--surface))",
                color: "var(--hotel-primary)",
              }}
            >
              {arriving ? (
                <LogIn size={21} strokeWidth={1.8} />
              ) : (
                <LogOut size={21} strokeWidth={1.8} />
              )}
            </div>

            <div className="min-w-0">
              <h3 className="text-sm font-bold tracking-tight text-(--text-primary)">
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

            <span className="grid h-8 min-w-8 place-items-center rounded-xl border border-(--border) bg-(--surface-muted) px-2 text-xs font-bold tabular-nums text-(--text-primary)">
              {rows?.length ?? 0}
            </span>
          </div>
        </div>

        {/* Card content */}
        {loading ? (
          <div className="py-5">
            <Spinner label="Loading..." />
          </div>
        ) : !rows?.length ? (
          <div className="rounded-xl border border-dashed border-(--border-strong) bg-(--surface-muted) px-4 py-6">
            <EmptyState message={empty} />
          </div>
        ) : (
          <ul className="space-y-2">
            {rows.map((b, index) => (
              <motion.li
                key={b.booking_id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25, delay: index * 0.045 }}
                className="
                  group flex items-center justify-between gap-3
                  rounded-xl border border-transparent px-3 py-3
                  transition-[background-color,border-color,transform]
                  duration-300 ease-out
                  hover:-translate-y-0.5
                  hover:border-(--border)
                  hover:bg-(--surface-muted)
                  motion-reduce:transform-none
                  motion-reduce:transition-none
                "
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    className="
                      grid h-10 w-10 shrink-0 place-items-center
                      rounded-xl border text-sm font-bold shadow-sm
                      transition-transform duration-300 group-hover:scale-105
                    "
                    style={{
                      borderColor: "var(--border)",
                      backgroundColor:
                        "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
                      color: "var(--hotel-primary)",
                    }}
                  >
                    {b.guest_name?.charAt(0)?.toUpperCase() || "G"}
                  </div>

                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-(--text-primary)">
                      {b.guest_name}
                    </p>

                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-(--text-secondary)">
                      <span>Room {b.room_number}</span>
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
          </ul>
        )}
      </div>
    </Card>
  );
}
