/**
 
 * HMS Dashboard
 * All dashboard figures come from existing API endpoints.
 * Existing role permissions, calculations and business rules are preserved.
 
 */

import { useResource } from "../hooks/useResource.js";
import { useAuth } from "../context/useAuth.js";
import { date, money } from "../lib/format.js";
import Spinner from "../components/Spinner.jsx";
import ErrorBanner from "../components/ErrorBanner.jsx";
import { Badge, Card, EmptyState } from "../components/ui.jsx";
import {
  motion,
  animate,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from "framer-motion";
import { useEffect, useState } from "react";

const TILES = [
  {
    status: "Available",
    color: "emerald",
    description: "Ready for guests",
  },

  {
    status: "Reserved",
    color: "amber",
    description: "Booked rooms",
  },

  {
    status: "Occupied",
    color: "blue",
    description: "Currently occupied",
  },

  {
    status: "Cleaning",
    color: "violet",
    description: "Housekeeping",
  },

  {
    status: "Maintenance",
    color: "red",
    description: "Under maintenance",
  },
];

const TILE_STYLES = {
  emerald: {
    card: "border-emerald-200/70 bg-emerald-50/70 dark:bg-emerald-500/5",
    number: "text-emerald-700",
    dot: "bg-emerald-500",
  },
  amber: {
    card: "border-amber-200/70 bg-amber-50/70 dark:bg-amber-500/5",
    number: "text-amber-700",
    dot: "bg-amber-500",
  },
  blue: {
    card: "border-blue-200/70 bg-blue-50/70 dark:bg-blue-500/5",
    number: "text-blue-700",
    dot: "bg-blue-500",
  },
  violet: {
    card: "border-violet-200/70 bg-violet-50/70 dark:bg-violet-500/5",
    number: "text-violet-700",
    dot: "bg-violet-500",
  },
  red: {
    card: "border-red-200/70 bg-red-50/70 dark:bg-red-500/5",
    number: "text-red-700",
    dot: "bg-red-500",
  },
};

export default function Dashboard() {
  const { user, role } = useAuth();

  const canSeeBookings = [
    "Admin",
    "Manager",
    "Receptionist",
    "Accountant",
    "Restaurant",
  ].includes(role);

  const canSeeMoney = [
    "Admin",
    "Manager",
    "Accountant",
    "Receptionist",
  ].includes(role);

  const canSeeStock = [
    "Admin",
    "Manager",
    "Housekeeping",
    "Restaurant",
    "Accountant",
  ].includes(role);

  const canSeeTasks = [
    "Admin",
    "Manager",
    "Housekeeping",
    "Receptionist",
  ].includes(role);

  const stats = useResource("/rooms/stats");

  const movements = useResource("/bookings/today", {
    enabled: canSeeBookings,
  });

  const lowStock = useResource("/inventory/low-stock", {
    enabled: canSeeStock,
  });

  const faults = useResource("/maintenance?status=Open");

  const tasks = useResource("/housekeeping?status=Pending", {
    enabled: canSeeTasks,
  });

  const invoices = useResource("/invoices", {
    enabled: canSeeMoney,
  });

  /**

   * Preserve the existing outstanding calculation. 
   * Invoice balances are already calculated by the server.

   */

  const outstanding = (invoices.data ?? [])

    .filter((i) => Number(i.balance) > 0)

    .reduce((sum, i) => sum + Number(i.balance), 0);

  const unpaidCount = (invoices.data ?? []).filter(
    (i) => Number(i.balance) > 0,
  ).length;

  const firstName = user.full_name.split(" ")[0];

  const occupancy = stats.data?.total
    ? Math.round((stats.data.Occupied / stats.data.total) * 100)
    : 0;

  return (
    <div className="space-y-6">
      {/* Page introduction */}

      {/* Premium dashboard welcome */}
      <motion.section
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        style={{
          background:
            "linear-gradient(120deg, var(--hotel-primary), color-mix(in srgb, var(--hotel-primary) 72%, #101827))",
        }}
        className="relative isolate overflow-hidden rounded-3xl px-6 py-7 shadow-xl shadow-black/10 sm:px-8 sm:py-9"
      >
        <div
          className="pointer-events-none absolute -right-16 -top-24 -z-10 h-72 w-72 rounded-full blur-3xl"
          style={{ background: "var(--hotel-accent)", opacity: 0.24 }}
        />

        <div className="pointer-events-none absolute -bottom-32 right-1/3 -z-10 h-64 w-64 rounded-full bg-white/10 blur-3xl" />

        <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
          <div>
            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 backdrop-blur-sm">
              <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
              <span className="text-xs font-semibold tracking-wide text-white/80">
                HOTEL OPERATIONS
              </span>
            </div>

            <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Good day, {firstName}
            </h1>

            <p className="mt-2 max-w-lg text-sm leading-relaxed text-white/75">
              Welcome back! Here's your hotel's operational overview and
              everything happening today.
            </p>
          </div>

          <div className="flex items-center gap-3 self-start rounded-2xl border border-white/15 bg-white/10 px-4 py-3 backdrop-blur-md sm:self-auto">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15">
              <span className="h-3 w-3 rounded-full bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.7)]" />
            </div>

            <div>
              <p className="text-xs font-medium text-white/60">System status</p>
              <p className="mt-0.5 text-sm font-semibold text-white">
                Operations overview
              </p>
            </div>
          </div>
        </div>
      </motion.section>

      <ErrorBanner message={stats.error} onRetry={stats.reload} />

      {/* Room status overview */}

      <section className="space-y-3">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-bold leading-tight tracking-tight text-(--text-primary) sm:text-xl">
              Room status
            </h2>

            <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-100 bg-brand-50/80 px-2.5 py-1 text-[9px] font-bold uppercase tracking-[0.12em] text-brand-700">
              <span className="h-1.5 w-1.5 rounded-full bg-brand-500" />
              Live overview
            </span>
          </div>

          <p className="max-w-xl text-[13px] leading-relaxed tracking-[0.005em] text-(--text-secondary)">
            Monitor room availability and current occupancy across your hotel.
          </p>
        </div>

        {stats.loading ? (
          <Card>
            <Spinner label="Loading room statistics..." />
          </Card>
        ) : stats.data ? (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
              {TILES.map(({ status, color, description }, index) => {
                const style = TILE_STYLES[color];

                return (
                  <motion.div
                    key={status}
                    initial={{ opacity: 0, y: 18 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.4,
                      delay: index * 0.08,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                    className={`
                                group relative overflow-hidden rounded-2xl border p-5
                                shadow-sm transition-all duration-300
                                hover:-translate-y-1 hover:shadow-lg
                               ${style.card}
                              `}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-600">
                        {status}
                      </span>

                      <span className={`h-2 w-2 rounded-full ${style.dot}`} />
                    </div>

                    <p
                      className={`
                                  mt-4 text-4xl font-extrabold leading-none
                                  tracking-tight tabular-nums
                                  ${style.number}
                                `}
                    >
                      <CountUp value={stats.data[status]} />
                    </p>

                    <p className="mt-2 text-xs font-medium tracking-wide text-slate-500">
                      {description}
                    </p>
                  </motion.div>
                );
              })}
            </div>

            {/* Premium occupancy overview */}
            <DashboardSection>
              <Card>
                <div className="space-y-6">
                  <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                    <div>
                      <h3 className="text-base font-bold text-(--text-primary)">
                        Hotel occupancy
                      </h3>
                      <p className="mt-1 text-xs text-(--text-secondary)">
                        Live overview of your room availability
                      </p>
                    </div>

                    <span className="inline-flex w-fit items-center gap-2 rounded-full border border-emerald-100 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      Today's overview
                    </span>
                  </div>

                  <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
                    {/* Occupancy highlight */}
                    <div
                      className="rounded-2xl border border-brand-100 p-5 sm:p-6"
                      style={{
                        background:
                          "linear-gradient(135deg, color-mix(in srgb, var(--hotel-primary) 10%, var(--surface)), var(--surface))",
                      }}
                    >
                      <p className="text-sm font-medium text-slate-600">
                        Current occupancy
                      </p>

                      <div className="mt-3 flex items-end justify-between gap-3">
                        <div>
                          <p className="text-4xl font-bold tracking-tight text-brand-700 tabular-nums">
                            {occupancy}%
                          </p>
                          <p className="mt-1 text-xs text-slate-500">
                            {stats.data.Occupied} of {stats.data.total} rooms
                            occupied
                          </p>
                        </div>

                        <div className="rounded-2xl bg-white p-3 shadow-sm">
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            className="h-8 w-8 text-brand-600"
                            stroke="currentColor"
                            strokeWidth="1.8"
                          >
                            <path
                              d="M3 21V8l9-5 9 5v13M3 11h18M7 21v-5h10v5"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        </div>
                      </div>

                      <div
                        className="mt-5 h-3 overflow-hidden rounded-full bg-white shadow-inner"
                        role="progressbar"
                        aria-label="Room occupancy"
                        aria-valuenow={occupancy}
                        aria-valuemin={0}
                        aria-valuemax={100}
                      >
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${occupancy}%` }}
                          transition={{ duration: 1, ease: "easeOut" }}
                          className="h-full rounded-full bg-linear-to-r from-brand-600 to-indigo-500"
                        />
                      </div>

                      <div className="mt-3 flex justify-between text-[11px] font-medium text-slate-500">
                        <span>0% occupancy</span>
                        <span>100% occupancy</span>
                      </div>
                    </div>

                    {/* Room metrics */}
                    {/* Room metrics */}
                    <div className="grid grid-cols-2 gap-3">
                      {/* Total Rooms */}
                      <motion.div
                        whileHover={{ y: -3 }}
                        transition={{ duration: 0.2 }}
                        className="group relative overflow-hidden rounded-2xl border border-(--border) bg-(--surface) p-4 shadow-sm transition-shadow duration-300 hover:shadow-md sm:p-5"
                      >
                        <div className="flex items-start justify-between">
                          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-600 transition-colors duration-300 group-hover:bg-brand-50 group-hover:text-brand-600">
                            <svg
                              viewBox="0 0 24 24"
                              fill="none"
                              className="h-5 w-5"
                              stroke="currentColor"
                              strokeWidth="1.7"
                            >
                              <path
                                d="M3 21V8l9-5 9 5v13M3 11h18M7 21v-5h10v5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          </div>

                          <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                            Capacity
                          </span>
                        </div>

                        <div className="mt-5">
                          <p className="text-xs font-medium text-(--text-secondary)">
                            Total rooms
                          </p>

                          <p className="mt-1 text-3xl font-bold tracking-tight text-(--text-primary) tabular-nums">
                            {stats.data.total}
                          </p>

                          <p className="mt-1.5 text-[11px] font-medium text-(--text-muted)">
                            Registered hotel rooms
                          </p>
                        </div>

                        <div className="absolute -bottom-8 -right-8 h-24 w-24 rounded-full bg-slate-100/70 blur-2xl transition-colors group-hover:bg-brand-100/70" />
                      </motion.div>

                      {/* Available Rooms */}
                      <motion.div
                        whileHover={{ y: -3 }}
                        transition={{ duration: 0.2 }}
                        className="group relative overflow-hidden rounded-2xl border border-emerald-200/70 bg-emerald-50/50 p-4 shadow-sm hms-transition hover:shadow-md sm:p-5"
                      >
                        <div className="flex items-start justify-between">
                          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 transition-transform duration-300 group-hover:scale-105">
                            <svg
                              viewBox="0 0 24 24"
                              fill="none"
                              className="h-5 w-5"
                              stroke="currentColor"
                              strokeWidth="1.8"
                            >
                              <path
                                d="m5 12 4 4L19 6"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          </div>

                          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/70 bg-white/80 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-700">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            Ready
                          </span>
                        </div>

                        <div className="mt-5">
                          <p className="text-xs font-medium text-emerald-800/80">
                            Available now
                          </p>

                          <p className="mt-1 text-3xl font-bold tracking-tight text-emerald-800 tabular-nums">
                            {stats.data.Available}
                          </p>

                          <p className="mt-1.5 text-[11px] font-medium text-emerald-700/70">
                            Ready for new guests
                          </p>
                        </div>

                        <div className="absolute -bottom-8 -right-8 h-24 w-24 rounded-full bg-emerald-100/60 blur-2xl" />
                      </motion.div>
                    </div>
                  </div>
                </div>
              </Card>
            </DashboardSection>
          </>
        ) : null}
      </section>

      {/* Operational information */}

      <section className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="mb-2 flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-brand-500" />
              <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-brand-600">
                Daily workflow
              </span>
            </div>

            <h2 className="text-xl font-bold tracking-tight text-(--text-primary) sm:text-2xl">
              Operations
            </h2>

            <p className="mt-1 text-sm leading-relaxed text-(--text-secondary)">
              Monitor daily activities, pending tasks and hotel operations
            </p>
          </div>
        </div>

        <div className="grid items-start gap-5 xl:grid-cols-2">
          {/* Today's arrivals and departures */}

          {canSeeBookings && (
            <DashboardSection>
              <Card title="Today's movements">
                {movements.loading ? (
                  <Spinner label="Loading movements..." />
                ) : (
                  <>
                    <ErrorBanner
                      message={movements.error}
                      onRetry={movements.reload}
                    />

                    <MovementList
                      title="Arriving"
                      rows={movements.data?.arrivals}
                      empty="No arrivals due today."
                    />

                    <div className="my-4 border-t border-slate-100" />

                    <MovementList
                      title="Departing"
                      rows={movements.data?.departures}
                      empty="No departures due today."
                    />
                  </>
                )}
              </Card>
            </DashboardSection>
          )}

          {/* Outstanding invoices */}

          {canSeeMoney && (
            <DashboardSection>
              <Card title="Outstanding invoices">
                {invoices.loading ? (
                  <Spinner label="Loading invoices..." />
                ) : (
                  <>
                    <ErrorBanner
                      message={invoices.error}
                      onRetry={invoices.reload}
                    />

                    {unpaidCount === 0 ? (
                      <EmptyState message="Every raised invoice is settled." />
                    ) : (
                      <>
                        <div className="rounded-xl border border-red-200/70 bg-red-50/70 p-4 dark:bg-red-500/5">
                          <p className="text-xs font-medium text-red-600">
                            Total outstanding
                          </p>

                          <p className="mt-1 text-2xl font-bold tabular-nums text-(--text-primary)">
                            {money(outstanding)}
                          </p>

                          <p className="mt-1 text-xs text-slate-500">
                            Across {unpaidCount} unpaid invoice
                            {unpaidCount === 1 ? "" : "s"}
                          </p>
                        </div>

                        <ul className="mt-3 divide-y divide-slate-100">
                          {(invoices.data ?? [])

                            .filter((i) => Number(i.balance) > 0)

                            .slice(0, 5)

                            .map((i) => (
                              <li
                                key={i.invoice_id}
                                className="flex items-center justify-between gap-3 rounded-xl px-3 py-3 transition-colors duration-200 hover:bg-slate-50"
                              >
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-medium text-slate-800">
                                    {i.guest_name}
                                  </p>

                                  <p className="mt-0.5 text-xs text-slate-400">
                                    Room {i.room_number}
                                  </p>
                                </div>

                                <span className="shrink-0 text-sm font-semibold tabular-nums text-red-700">
                                  {money(i.balance)}
                                </span>
                              </li>
                            ))}
                        </ul>

                        <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-500">
                          Covers raised invoices only — stays still in progress
                          are not billed yet.
                        </p>
                      </>
                    )}
                  </>
                )}
              </Card>
            </DashboardSection>
          )}

          {/* Housekeeping */}

          {canSeeTasks && (
            <DashboardSection>
              <Card title="Housekeeping tasks">
                {tasks.loading ? (
                  <Spinner label="Loading housekeeping tasks..." />
                ) : (
                  <>
                    <ErrorBanner message={tasks.error} onRetry={tasks.reload} />

                    {!tasks.data?.length ? (
                      <EmptyState message="Nothing is waiting for housekeeping." />
                    ) : (
                      <ul className="divide-y divide-slate-100">
                        {tasks.data.slice(0, 6).map((task) => (
                          <li
                            key={task.housekeeping_id}
                            className="flex items-center justify-between gap-3 rounded-xl px-3 py-3 transition-colors duration-200 hover:bg-brand-50/60"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-800">
                                Room {task.room_number}
                              </p>

                              {task.employee_name && (
                                <p className="mt-0.5 truncate text-xs text-slate-400">
                                  Assigned to {task.employee_name}
                                </p>
                              )}
                            </div>

                            <Badge status={task.status} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </Card>
            </DashboardSection>
          )}

          {/* Open maintenance faults */}

          <DashboardSection>
            <Card title="Open maintenance faults">
              {faults.loading ? (
                <Spinner label="Loading maintenance faults..." />
              ) : (
                <>
                  <ErrorBanner message={faults.error} onRetry={faults.reload} />

                  {!faults.data?.length ? (
                    <EmptyState message="Nothing is reported broken." />
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {faults.data.slice(0, 6).map((fault) => (
                        <li key={fault.maintenance_id} className="py-3">
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-sm font-semibold text-slate-800">
                              Room {fault.room_number}
                            </span>

                            <Badge status={fault.room_status} />
                          </div>

                          <p className="mt-1 text-xs leading-relaxed text-slate-500">
                            {fault.problem}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </Card>
          </DashboardSection>

          {/* Low inventory */}

          {canSeeStock && (
            <DashboardSection>
              <Card title="Low inventory">
                {lowStock.loading ? (
                  <Spinner label="Loading inventory..." />
                ) : (
                  <>
                    <ErrorBanner
                      message={lowStock.error}
                      onRetry={lowStock.reload}
                    />

                    {!lowStock.data?.length ? (
                      <EmptyState message="Everything is above its reorder level." />
                    ) : (
                      <ul className="divide-y divide-slate-100">
                        {lowStock.data.slice(0, 6).map((item) => (
                          <li
                            key={item.item_id}
                            className="flex items-center justify-between gap-3 rounded-xl px-3 py-3 transition-colors duration-200 hover:bg-amber-50/50"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-slate-800">
                                {item.item_name}
                              </p>

                              <p className="mt-0.5 text-xs text-slate-400">
                                Minimum stock: {Number(item.minimum_stock)}{" "}
                                {item.unit}
                              </p>
                            </div>

                            <span className="shrink-0 rounded-lg bg-red-50 px-2.5 py-1.5 text-xs font-bold tabular-nums text-red-700">
                              {Number(item.quantity)} {item.unit}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </Card>
            </DashboardSection>
          )}
        </div>
      </section>
    </div>
  );
}

function CountUp({ value }) {
  const target = Number(value) || 0;
  const shouldReduceMotion = useReducedMotion();

  const count = useMotionValue(0);
  const rounded = useTransform(count, (latest) => Math.round(latest));

  const [displayValue, setDisplayValue] = useState(0);

  useEffect(() => {
    if (shouldReduceMotion) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDisplayValue(target);
      return;
    }

    const unsubscribe = rounded.on("change", (latest) => {
      setDisplayValue(latest);
    });

    const controls = animate(count, target, {
      duration: 1.2,
      ease: "easeOut",
    });

    return () => {
      controls.stop();
      unsubscribe();
    };
  }, [target, shouldReduceMotion, count, rounded]);

  return <span>{displayValue}</span>;
}

function DashboardSection({ children, className = "" }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: 0.4,
        ease: [0.22, 1, 0.36, 1],
      }}
      className={`min-w-0 ${className}`}
    >
      {children}
    </motion.div>
  );
}

/* ---------------------------------------

   Supporting dashboard components

\---------------------------------------- */

function MovementList({ title, rows, empty }) {
  return (
    <div>
      <div className="mb-4 flex items-center justify-between border-b border-(--border) pb-3">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-(--text-secondary)">
          {title}
        </p>

        <span className="rounded-lg border border-brand-100 bg-brand-50 px-2.5 py-1 text-xs font-bold tabular-nums text-brand-700">
          {rows?.length ?? 0}
        </span>
      </div>
      {!rows?.length ? (
        <div className="flex items-center gap-3 rounded-xl border border-dashed border-(--border) bg-(--surface-muted) px-4 py-4">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
            <span className="text-lg font-bold">✓</span>
          </div>

          <p className="text-sm font-medium text-(--text-secondary)">{empty}</p>
        </div>
      ) : (
        <ul className="divide-y divide-slate-100">
          {rows.slice(0, 5).map((booking) => (
            <li
              key={booking.booking_id}
              className="group flex items-center justify-between gap-3 rounded-xl border border-transparent px-3 py-3 transition-all duration-200 hover:border-brand-100 hover:bg-brand-50/70"
            >
              <p className="min-w-0 truncate text-sm font-semibold text-(--text-primary)">
                {booking.guest_name}
              </p>

              <span className="shrink-0 text-xs font-medium text-(--text-secondary)">
                Room {booking.room_number} · {date(booking.check_in)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
