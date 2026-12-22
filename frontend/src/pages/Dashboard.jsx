
/**
 * HMS Dashboard
 * Existing API endpoints, role permissions, calculations
 * and business rules are preserved.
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

import {
  ArrowDownRight,
  ArrowUpRight,
  BedDouble,
  CalendarCheck,
  CalendarClock,
  CheckCircle2,
  CircleAlert,
  ClipboardCheck,
  Clock3,
  CreditCard,
  DoorOpen,
  Package,
  Sparkles,
  Wrench,
} from "lucide-react";

const TILES = [
  {
    status: "Available",
    description: "Ready for guests",
    icon: CheckCircle2,
    tone: "emerald",
  },
  {
    status: "Reserved",
    description: "Upcoming stays",
    icon: CalendarCheck,
    tone: "amber",
  },
  {
    status: "Occupied",
    description: "Currently occupied",
    icon: BedDouble,
    tone: "blue",
  },
  {
    status: "Cleaning",
    description: "Housekeeping",
    icon: Sparkles,
    tone: "violet",
  },
  {
    status: "Maintenance",
    description: "Under maintenance",
    icon: Wrench,
    tone: "red",
  },
];

const STATUS_STYLES = {
  emerald: {
    icon: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    number: "text-emerald-700 dark:text-emerald-400",
    dot: "bg-emerald-500",
    progress: "bg-emerald-500",
  },
  amber: {
    icon: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
    number: "text-amber-700 dark:text-amber-400",
    dot: "bg-amber-500",
    progress: "bg-amber-500",
  },
  blue: {
    icon: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
    number: "text-blue-700 dark:text-blue-400",
    dot: "bg-blue-500",
    progress: "bg-blue-500",
  },
  violet: {
    icon: "bg-violet-500/10 text-violet-600 dark:text-violet-400",
    number: "text-violet-700 dark:text-violet-400",
    dot: "bg-violet-500",
    progress: "bg-violet-500",
  },
  red: {
    icon: "bg-red-500/10 text-red-600 dark:text-red-400",
    number: "text-red-700 dark:text-red-400",
    dot: "bg-red-500",
    progress: "bg-red-500",
  },
};

const sectionMotion = {
  initial: { opacity: 0, y: 14 },
  animate: { opacity: 1, y: 0 },
  transition: {
    duration: 0.38,
    ease: [0.22, 1, 0.36, 1],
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

  // Existing API resources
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

  // Support both legacy array and paginated API responses.
  const invoiceRows = Array.isArray(invoices.data)
    ? invoices.data
    : invoices.data?.data ?? [];

  const outstanding = invoiceRows
    .filter((i) => Number(i.balance) > 0)
    .reduce((sum, i) => sum + Number(i.balance), 0);

  const unpaidCount = invoiceRows.filter(
    (i) => Number(i.balance) > 0,
  ).length;

  const firstName = user.full_name.split(" ")[0];

  // Existing occupancy calculation
  const occupancy = stats.data?.total
    ? Math.round((stats.data.Occupied / stats.data.total) * 100)
    : 0;

  const today = new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date());

  return (
    <main className="min-w-0 space-y-7 pb-8">

      {/* Welcome section */}
      <motion.section
        {...sectionMotion}
        className="relative isolate overflow-hidden rounded-3xl border border-(--border-accent) bg-(--surface) shadow-[var(--shadow-card)]"
      >
        <div
          className="pointer-events-none absolute inset-0 -z-10"
          style={{
            background: `
              radial-gradient(
                circle at 90% 0%,
                var(--header-glow-accent, transparent),
                transparent 36%
              ),
              radial-gradient(
                circle at 5% 100%,
                var(--header-glow-primary, transparent),
                transparent 40%
              )
            `,
          }}
        />

        <div className="flex flex-col justify-between gap-6 p-5 sm:p-7 lg:flex-row lg:items-center lg:p-8">
          <div className="min-w-0">
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-2 rounded-full border border-(--border-accent) bg-(--surface-brand) px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.15em] text-(--hotel-primary)">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-(--hotel-accent)" />
                Hotel operations
              </span>

              <span className="text-xs text-(--text-muted)">
                {today}
              </span>
            </div>

            <h1 className="text-2xl font-bold tracking-tight text-(--text-primary) sm:text-3xl">
              Good day, {firstName}
              <span className="ml-2 inline-block">👋</span>
            </h1>

            <p className="mt-2 max-w-xl text-sm leading-relaxed text-(--text-secondary)">
              Here's your hotel's operational overview. Keep track of
              rooms, guest movements and pending activities.
            </p>
          </div>

          <div className="flex w-full items-center gap-3 rounded-2xl border border-(--border) bg-(--surface-raised) p-4 sm:w-auto sm:min-w-56">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-(--surface-brand) text-(--hotel-primary)">
              <CalendarClock size={21} />
            </div>

            <div className="min-w-0">
              <p className="text-[11px] font-medium uppercase tracking-wider text-(--text-muted)">
                Dashboard
              </p>
              <p className="mt-1 text-sm font-semibold text-(--text-primary)">
                Today's overview
              </p>
              <p className="mt-0.5 text-xs text-(--text-secondary)">
                Hotel operations
              </p>
            </div>

            <div className="ml-auto h-2 w-2 shrink-0 rounded-full bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.45)]" />
          </div>
        </div>

        <div
          className="h-[3px] w-full opacity-80"
          style={{
            background:
              "linear-gradient(90deg, var(--hotel-primary), var(--hotel-accent), transparent)",
          }}
        />
      </motion.section>

      <ErrorBanner message={stats.error} onRetry={stats.reload} />

      {/* Room overview */}
      <section className="space-y-4">
        <SectionHeading
          eyebrow="Property overview"
          title="Room status"
          description="Monitor your hotel's room availability and occupancy."
          right={
            <span className="inline-flex items-center gap-2 rounded-full border border-(--border-accent) bg-(--surface-brand) px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-(--hotel-primary)">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-(--hotel-accent)" />
              Live overview
            </span>
          }
        />

        {stats.loading ? (
          <Card>
            <Spinner label="Loading room statistics..." />
          </Card>
        ) : stats.data ? (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
              {TILES.map((tile, index) => {
                const style = STATUS_STYLES[tile.tone];
                const Icon = tile.icon;
                const count = Number(stats.data[tile.status]) || 0;
                const total = Number(stats.data.total) || 0;
                const percentage = total
                  ? Math.min((count / total) * 100, 100)
                  : 0;

                return (
                  <motion.article
                    key={tile.status}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.35,
                      delay: index * 0.055,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                    whileHover={{ y: -3 }}
                    className="group relative min-w-0 overflow-hidden rounded-2xl border border-(--border) bg-(--surface) p-4 shadow-[var(--shadow-card)] transition-shadow duration-300 hover:border-(--border-accent) hover:shadow-[var(--shadow-card-hover)] sm:p-5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${style.icon}`}>
                        <Icon size={19} strokeWidth={1.9} />
                      </div>

                      <span className={`mt-2 h-2 w-2 shrink-0 rounded-full ${style.dot}`} />
                    </div>

                    <div className="mt-5">
                      <p className="text-xs font-semibold text-(--text-secondary)">
                        {tile.status}
                      </p>

                      <p className={`mt-2 text-3xl font-bold tracking-tight tabular-nums sm:text-4xl ${style.number}`}>
                        <CountUp value={stats.data[tile.status]} />
                      </p>

                      <p className="mt-1.5 text-[11px] text-(--text-muted)">
                        {tile.description}
                      </p>
                    </div>

                    <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-(--surface-muted)">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${percentage}%` }}
                        transition={{
                          duration: 0.8,
                          delay: index * 0.06,
                          ease: "easeOut",
                        }}
                        className={`h-full rounded-full ${style.progress}`}
                      />
                    </div>
                  </motion.article>
                );
              })}
            </div>

            {/* Occupancy */}
            <DashboardSection>
              <Card>
                <div className="space-y-5">
                  <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-(--hotel-primary)">
                        Performance snapshot
                      </p>
                      <h3 className="mt-1 text-lg font-bold text-(--text-primary)">
                        Hotel occupancy
                      </h3>
                      <p className="mt-1 text-xs text-(--text-secondary)">
                        Current room utilization across your property
                      </p>
                    </div>

                    <span className="inline-flex w-fit items-center gap-2 rounded-full border border-(--border) bg-(--surface-muted) px-3 py-1.5 text-xs font-medium text-(--text-secondary)">
                      <Clock3 size={13} />
                      Today's overview
                    </span>
                  </div>

                  <div className="grid gap-4 lg:grid-cols-[1.25fr_1fr]">
                    {/* Main occupancy card */}
                    <div
                      className="relative overflow-hidden rounded-2xl border border-(--border-accent) p-5 sm:p-6"
                      style={{
                        background: `
                          linear-gradient(
                            135deg,
                            color-mix(in srgb, var(--hotel-primary) 11%, var(--surface)),
                            var(--surface)
                          )
                        `,
                      }}
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="text-xs font-semibold text-(--text-secondary)">
                            Current occupancy
                          </p>

                          <p
                            className="mt-3 text-5xl font-bold tracking-tight tabular-nums sm:text-6xl"
                            style={{ color: "var(--hotel-primary)" }}
                          >
                            {occupancy}%
                          </p>

                          <p className="mt-2 text-xs text-(--text-secondary)">
                            {stats.data.Occupied} of {stats.data.total} rooms occupied
                          </p>
                        </div>

                        <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-(--border-accent) bg-(--surface) text-(--hotel-primary) shadow-sm">
                          <BedDouble size={23} />
                        </div>
                      </div>

                      <div
                        className="mt-6 h-3 overflow-hidden rounded-full bg-(--surface-muted)"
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
                          className="h-full rounded-full"
                          style={{
                            background:
                              "linear-gradient(90deg, var(--hotel-primary), var(--hotel-accent))",
                          }}
                        />
                      </div>

                      <div className="mt-3 flex justify-between text-[10px] font-medium text-(--text-muted)">
                        <span>0% occupancy</span>
                        <span>100% occupancy</span>
                      </div>
                    </div>

                    {/* Capacity metrics */}
                    <div className="grid grid-cols-2 gap-3">
                      <MetricCard
                        icon={DoorOpen}
                        label="Total rooms"
                        value={stats.data.total}
                        description="Registered rooms"
                        tone="brand"
                      />

                      <MetricCard
                        icon={CheckCircle2}
                        label="Available now"
                        value={stats.data.Available}
                        description="Ready for guests"
                        tone="success"
                      />
                    </div>
                  </div>
                </div>
              </Card>
            </DashboardSection>
          </>
        ) : null}
      </section>

      {/* Daily operations */}
      <section className="space-y-4">
        <SectionHeading
          eyebrow="Daily workflow"
          title="Operations"
          description="Stay on top of guest movements and pending hotel activities."
        />

        <div className="grid items-start gap-4 xl:grid-cols-2">

          {/* Arrivals and departures */}
          {canSeeBookings && (
            <DashboardSection>
              <Card title="Today's movements">
                <PanelIntro
                  icon={CalendarCheck}
                  title="Guest movements"
                  description="Expected arrivals and departures"
                />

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
                      tone="success"
                    />

                    <div className="my-5 border-t border-(--border)" />

                    <MovementList
                      title="Departing"
                      rows={movements.data?.departures}
                      empty="No departures due today."
                      tone="warning"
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
                <PanelIntro
                  icon={CreditCard}
                  title="Payment overview"
                  description="Unsettled invoice balances"
                />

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
                        <div className="rounded-2xl border border-red-500/20 bg-red-500/[0.045] p-4 sm:p-5">
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <p className="text-xs font-semibold text-red-600 dark:text-red-400">
                                Total outstanding
                              </p>

                              <p className="mt-2 text-2xl font-bold tracking-tight text-(--text-primary) tabular-nums sm:text-3xl">
                                {money(outstanding)}
                              </p>

                              <p className="mt-1 text-xs text-(--text-secondary)">
                                Across {unpaidCount} unpaid invoice
                                {unpaidCount === 1 ? "" : "s"}
                              </p>
                            </div>

                            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-red-500/10 text-red-600 dark:text-red-400">
                              <CircleAlert size={21} />
                            </div>
                          </div>
                        </div>

                        <ul className="mt-3 divide-y divide-(--border)">
                          {invoiceRows
                            .filter((i) => Number(i.balance) > 0)
                            .slice(0, 5)
                            .map((i) => (
                              <li
                                key={i.invoice_id}
                                className="flex items-center justify-between gap-3 rounded-xl px-3 py-3 transition-colors hover:bg-(--surface-hover)"
                              >
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-semibold text-(--text-primary)">
                                    {i.guest_name}
                                  </p>

                                  <p className="mt-1 text-xs text-(--text-muted)">
                                    Room {i.room_number}
                                  </p>
                                </div>

                                <span className="shrink-0 text-sm font-bold text-red-600 dark:text-red-400 tabular-nums">
                                  {money(i.balance)}
                                </span>
                              </li>
                            ))}
                        </ul>

                        <p className="mt-3 rounded-xl bg-(--surface-muted) px-3 py-2.5 text-[11px] leading-relaxed text-(--text-muted)">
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
                <PanelIntro
                  icon={ClipboardCheck}
                  title="Pending housekeeping"
                  description="Rooms waiting for housekeeping"
                />

                {tasks.loading ? (
                  <Spinner label="Loading housekeeping tasks..." />
                ) : (
                  <>
                    <ErrorBanner message={tasks.error} onRetry={tasks.reload} />

                    {!tasks.data?.length ? (
                      <EmptyState message="Nothing is waiting for housekeeping." />
                    ) : (
                      <ul className="divide-y divide-(--border)">
                        {tasks.data.slice(0, 6).map((task) => (
                          <li
                            key={task.housekeeping_id}
                            className="flex items-center justify-between gap-3 rounded-xl px-3 py-3 transition-colors hover:bg-(--surface-hover)"
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-(--surface-brand) text-(--hotel-primary)">
                                <BedDouble size={17} />
                              </div>

                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-(--text-primary)">
                                  Room {task.room_number}
                                </p>

                                {task.employee_name && (
                                  <p className="mt-1 truncate text-xs text-(--text-muted)">
                                    Assigned to {task.employee_name}
                                  </p>
                                )}
                              </div>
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

          {/* Maintenance */}
          <DashboardSection>
            <Card title="Open maintenance faults">
              <PanelIntro
                icon={Wrench}
                title="Maintenance overview"
                description="Reported issues requiring attention"
              />

              {faults.loading ? (
                <Spinner label="Loading maintenance faults..." />
              ) : (
                <>
                  <ErrorBanner message={faults.error} onRetry={faults.reload} />

                  {!faults.data?.length ? (
                    <EmptyState message="Nothing is reported broken." />
                  ) : (
                    <ul className="divide-y divide-(--border)">
                      {faults.data.slice(0, 6).map((fault) => (
                        <li key={fault.maintenance_id} className="px-3 py-3">
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex min-w-0 items-center gap-3">
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-500/10 text-red-600 dark:text-red-400">
                                <Wrench size={16} />
                              </div>

                              <span className="text-sm font-semibold text-(--text-primary)">
                                Room {fault.room_number}
                              </span>
                            </div>

                            <Badge status={fault.room_status} />
                          </div>

                          <p className="mt-2 pl-12 text-xs leading-relaxed text-(--text-secondary)">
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
                <PanelIntro
                  icon={Package}
                  title="Inventory attention"
                  description="Items at or below reorder levels"
                />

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
                      <ul className="divide-y divide-(--border)">
                        {lowStock.data.slice(0, 6).map((item) => (
                          <li
                            key={item.item_id}
                            className="flex items-center justify-between gap-3 rounded-xl px-3 py-3 transition-colors hover:bg-(--surface-hover)"
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
                                <Package size={17} />
                              </div>

                              <div className="min-w-0">
                                <p className="truncate text-sm font-semibold text-(--text-primary)">
                                  {item.item_name}
                                </p>

                                <p className="mt-1 text-xs text-(--text-muted)">
                                  Minimum stock: {Number(item.minimum_stock)}{" "}
                                  {item.unit}
                                </p>
                              </div>
                            </div>

                            <span className="shrink-0 rounded-lg border border-red-500/15 bg-red-500/[0.06] px-2.5 py-1.5 text-xs font-bold text-red-600 dark:text-red-400 tabular-nums">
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
    </main>
  );
}

/* ---------------------------------------
   Reusable dashboard components
---------------------------------------- */

function SectionHeading({ eyebrow, title, description, right }) {
  return (
    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
      <div>
        <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-(--hotel-primary)">
          {eyebrow}
        </p>

        <h2 className="text-xl font-bold tracking-tight text-(--text-primary) sm:text-2xl">
          {title}
        </h2>

        <p className="mt-1 text-xs leading-relaxed text-(--text-secondary) sm:text-sm">
          {description}
        </p>
      </div>

      {right}
    </div>
  );
}

function MetricCard({ icon: Icon, label, value, description, tone }) {
  const iconStyle =
    tone === "success"
      ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
      : "bg-(--surface-brand) text-(--hotel-primary)";

  const numberStyle =
    tone === "success"
      ? "text-emerald-700 dark:text-emerald-400"
      : "text-(--text-primary)";

  return (
    <motion.div
      whileHover={{ y: -3 }}
      transition={{ duration: 0.2 }}
      className="relative min-w-0 overflow-hidden rounded-2xl border border-(--border) bg-(--surface) p-4 shadow-sm transition-shadow hover:shadow-md sm:p-5"
    >
      <div className="flex h-10 w-10 items-center justify-center rounded-xl">
        <span className={`flex h-full w-full items-center justify-center rounded-xl ${iconStyle}`}>
          <Icon size={19} />
        </span>
      </div>

      <p className="mt-5 text-xs font-medium text-(--text-secondary)">
        {label}
      </p>

      <p className={`mt-1 text-3xl font-bold tracking-tight tabular-nums ${numberStyle}`}>
        {value ?? 0}
      </p>

      <p className="mt-1.5 text-[10px] text-(--text-muted)">
        {description}
      </p>
    </motion.div>
  );
}

function PanelIntro({ icon: Icon, title, description }) {
  return (
    <div className="mb-4 flex items-center gap-3 rounded-xl border border-(--border) bg-(--surface-muted) p-3">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-(--surface-brand) text-(--hotel-primary)">
        <Icon size={18} />
      </div>

      <div className="min-w-0">
        <p className="text-xs font-bold text-(--text-primary)">
          {title}
        </p>

        <p className="mt-0.5 text-[11px] text-(--text-muted)">
          {description}
        </p>
      </div>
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
      duration: 1.1,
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
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: 0.35,
        ease: [0.22, 1, 0.36, 1],
      }}
      className={`min-w-0 ${className}`}
    >
      {children}
    </motion.div>
  );
}

function MovementList({ title, rows, empty, tone }) {
  const isArrival = tone === "success";

  const countStyle = isArrival
    ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
    : "border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-400";

  const iconStyle = isArrival
    ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
    : "bg-amber-500/10 text-amber-600 dark:text-amber-400";

  const Icon = isArrival ? ArrowDownRight : ArrowUpRight;

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className={`flex h-8 w-8 items-center justify-center rounded-lg ${iconStyle}`}>
            <Icon size={16} />
          </div>

          <p className="text-xs font-bold text-(--text-primary)">
            {title}
          </p>
        </div>

        <span className={`rounded-lg border px-2.5 py-1 text-xs font-bold tabular-nums ${countStyle}`}>
          {rows?.length ?? 0}
        </span>
      </div>

      {!rows?.length ? (
        <div className="flex items-center gap-3 rounded-xl border border-dashed border-(--border) bg-(--surface-muted) px-4 py-4">
          <CheckCircle2 size={17} className="shrink-0 text-(--text-muted)" />

          <p className="text-xs font-medium text-(--text-secondary)">
            {empty}
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-(--border)">
          {rows.slice(0, 5).map((booking) => (
            <li
              key={booking.booking_id}
              className="flex items-center justify-between gap-3 rounded-xl border border-transparent px-3 py-3 transition-colors hover:border-(--border-accent) hover:bg-(--surface-hover)"
            >
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-(--surface-brand) text-(--hotel-primary)">
                  <BedDouble size={16} />
                </div>

                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-(--text-primary)">
                    {booking.guest_name}
                  </p>

                  <p className="mt-1 text-[11px] text-(--text-muted)">
                    Room {booking.room_number}
                  </p>
                </div>
              </div>

              <span className="shrink-0 text-right text-[11px] font-medium text-(--text-secondary)">
                {date(booking.check_in)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}