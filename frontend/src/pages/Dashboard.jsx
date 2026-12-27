
/**
 * HMS Dashboard
 *
 * Premium Phosphor icon redesign.
 * Existing API endpoints, role permissions, calculations,
 * resource loading and business rules are preserved.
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
  ActivityIcon,
  ArrowDownRightIcon,
  ArrowUpRightIcon,
  BedIcon,
  BroomIcon,
  CalendarCheckIcon,
  CalendarDotsIcon,
  CheckCircleIcon,
  ClockIcon,
  CreditCardIcon,
  DoorOpenIcon,
  MoonIcon,
  PackageIcon,
  SunHorizonIcon,
  SunIcon,
  WarningCircleIcon,
  WrenchIcon,
  ClipboardTextIcon,
} from "@phosphor-icons/react";
/* ---------------------------------------
   Room status configuration
---------------------------------------- */

const TILES = [
  {
    status: "Available",
    icon: CheckCircleIcon,
    tone: "emerald",
    label: "Ready to sell",
  },
  {
    status: "Reserved",
    icon: CalendarCheckIcon,
    tone: "amber",
    label: "Upcoming stays",
  },
  {
    status: "Occupied",
    icon: BedIcon,
    tone: "blue",
    label: "In-house guests",
  },
  {
    status: "Cleaning",
    icon: BroomIcon,
    tone: "violet",
    label: "Housekeeping",
  },
  {
    status: "Maintenance",
    icon: WrenchIcon,
    tone: "red",
    label: "Attention required",
  },
];

const STATUS_STYLES = {
  emerald: {
    color: "#0F9670",
    text: "text-emerald-800 dark:text-emerald-300",
    icon: "text-emerald-700 dark:text-emerald-300",
    badge: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  amber: {
    color: "#C58A27",
    text: "text-amber-800 dark:text-amber-300",
    icon: "text-amber-700 dark:text-amber-300",
    badge: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  },
  blue: {
    color: "#3976C6",
    text: "text-blue-800 dark:text-blue-300",
    icon: "text-blue-700 dark:text-blue-300",
    badge: "bg-blue-500/10 text-blue-700 dark:text-blue-300",
  },
  violet: {
    color: "#8060B8",
    text: "text-violet-800 dark:text-violet-300",
    icon: "text-violet-700 dark:text-violet-300",
    badge: "bg-violet-500/10 text-violet-700 dark:text-violet-300",
  },
  red: {
    color: "#C65B5B",
    text: "text-red-800 dark:text-red-300",
    icon: "text-red-700 dark:text-red-300",
    badge: "bg-red-500/10 text-red-700 dark:text-red-300",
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

/* ---------------------------------------
   Main dashboard
---------------------------------------- */

export default function Dashboard() {
  const { user, role } = useAuth();

  // Local clock only. No API or database requests.
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const interval = window.setInterval(() => {
      setNow(new Date());
    }, 60_000);

    return () => window.clearInterval(interval);
  }, []);

  const hour = now.getHours();

  const timeGreeting =
    hour >= 5 && hour < 12
      ? {
        text: "Good Morning",
        icon: SunHorizonIcon,
        subtitle: "A fresh start to a productive day.",
      }
      : hour >= 12 && hour < 17
        ? {
          text: "Good Afternoon",
          icon: SunIcon,
          subtitle: "Here's how your hotel is performing today.",
        }
        : hour >= 17 && hour < 21
          ? {
            text: "Good Evening",
            icon: SunHorizonIcon,
            subtitle: "Review today's activity and pending operations.",
          }
          : {
            text: "Good Night",
            icon: MoonIcon,
            subtitle: "Keep an eye on overnight hotel operations.",
          };

  const GreetingIcon = timeGreeting.icon;

  const currentTime = new Intl.DateTimeFormat("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(now);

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

  // Existing API resources — unchanged.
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

  // Supports both legacy array and paginated responses.
  const invoiceRows = Array.isArray(invoices.data)
    ? invoices.data
    : invoices.data?.data ?? [];

  const outstanding = invoiceRows
    .filter((i) => Number(i.balance) > 0)
    .reduce((sum, i) => sum + Number(i.balance), 0);

  const unpaidCount = invoiceRows.filter(
    (i) => Number(i.balance) > 0,
  ).length;

  const firstName =
    user?.full_name?.trim()?.split(/\s+/)[0] || "there";

  const capitalizedName = firstName[0].toUpperCase() + firstName.slice(1)

  // Existing occupancy calculation — unchanged.
  const occupancy = stats.data?.total
    ? Math.round(
      (stats.data.Occupied / stats.data.total) * 100,
    )
    : 0;

  const today = new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(now);

  return (
    <main className="min-w-0 space-y-8 pb-8">

      {/* ---------------------------------
          Welcome / hero
      ---------------------------------- */}

      <motion.section
        {...sectionMotion}
        className="relative isolate overflow-hidden rounded-[1.75rem] border border-(--border-accent) bg-(--surface) shadow-[var(--shadow-card)]"
      >
        <div
          className="pointer-events-none absolute inset-0 -z-10"
          style={{
            background: `
              radial-gradient(circle at 90% 0%, var(--header-glow-accent, transparent), transparent 38%),
              radial-gradient(circle at 0% 100%, var(--header-glow-primary, transparent), transparent 42%)
            `,
          }}
        />

        <div className="relative flex flex-col justify-between gap-7 p-5 sm:p-7 lg:flex-row lg:items-center lg:p-9">
          <div className="min-w-0">
            <div className="mb-5 flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-2 rounded-full border border-(--border-accent) bg-(--surface-brand) px-3.5 py-2 text-[10px] font-bold uppercase tracking-[0.15em] text-(--hotel-primary)">
                <ActivityIcon size={16} weight="duotone" />
                Hotel operations
              </span>

              <span className="text-xs font-medium text-(--text-muted)">
                {today}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-bold tracking-tight text-(--text-primary) sm:text-3xl lg:text-4xl">
                {timeGreeting.text}, {capitalizedName}
              </h1>

              <motion.span
                key={timeGreeting.text}
                initial={{
                  opacity: 0,
                  scale: 0.7,
                  rotate: -15,
                }}
                animate={{
                  opacity: 1,
                  scale: 1,
                  rotate: 0,
                }}
                transition={{ duration: 0.3 }}
                className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-(--border-accent) bg-(--surface-brand) text-(--hotel-primary) shadow-sm"
              >
                <GreetingIcon size={25} weight="duotone" />
              </motion.span>
            </div>

            <p className="mt-3 max-w-xl text-sm leading-relaxed text-(--text-secondary)">
              {timeGreeting.subtitle} Keep track of rooms, guest
              movements and pending hotel activities from one place.
            </p>
          </div>

          <div className="grid w-full grid-cols-2 gap-3 sm:w-auto sm:min-w-[310px]">
            <div className="rounded-2xl border border-(--border-accent) bg-(--surface-raised) p-4 shadow-sm">
              <div className="flex items-center gap-2 text-(--hotel-primary)">
                <ClockIcon size={19} weight="duotone" />
                <span className="text-[10px] font-bold uppercase tracking-wider">
                  Local time
                </span>
              </div>

              <p className="mt-3 text-xl font-bold tabular-nums text-(--text-primary) sm:text-2xl">
                {currentTime}
              </p>

              <p className="mt-1.5 text-[11px] font-medium text-(--text-muted)">
                Live clock
              </p>
            </div>

            <div className="rounded-2xl border border-(--border) bg-(--surface-raised) p-4 shadow-sm">
              <div className="flex items-center gap-2 text-(--hotel-primary)">
                <CalendarDotsIcon size={19} weight="duotone" />
                <span className="text-[10px] font-bold uppercase tracking-wider">
                  Overview
                </span>
              </div>

              <p className="mt-3 text-sm font-bold text-(--text-primary)">
                Today's operations
              </p>

              <div className="mt-2 inline-flex items-center gap-2 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-50" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                </span>
                <span className="text-[11px]">Dashboard active</span>
              </div>
            </div>
          </div>
        </div>

        <div
          className="h-[3px] w-full"
          style={{
            background:
              "linear-gradient(90deg, var(--hotel-primary), var(--hotel-accent), transparent)",
          }}
        />
      </motion.section>

      <ErrorBanner
        message={stats.error}
        onRetry={stats.reload}
      />

      {/* ---------------------------------
          Room status
      ---------------------------------- */}

      <section className="space-y-5">
        <SectionHeading
          eyebrow="Property overview"
          title="Room status"
          description="Monitor your hotel's room availability and occupancy."
          right={
            <span className="inline-flex w-fit items-center gap-2 rounded-full border border-(--border) bg-(--surface-muted) px-3.5 py-2 text-[10px] font-bold uppercase tracking-wider text-(--text-secondary)">
              <ActivityIcon
                size={15}
                weight="duotone"
                className="text-(--hotel-primary)"
              />
              Room snapshot
            </span>
          }
        />

        {stats.loading ? (
          <Card>
            <Spinner label="Loading room statistics..." />
          </Card>
        ) : stats.data ? (
          <>
            <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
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
                      delay: index * 0.05,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                    whileHover={{ y: -3 }}
                    className="group relative flex min-w-0 flex-col overflow-hidden rounded-2xl border p-3 shadow-sm transition-all duration-300 hover:shadow-[var(--shadow-card-hover)] sm:p-3.5"
                    style={{
                      borderColor: "var(--border)",
                      background: `
            linear-gradient(
              145deg,
              var(--surface-raised),
              var(--surface) 72%
            )
          `,
                    }}
                  >
                    {/* Minimal status accent */}
                    <div
                      className="absolute inset-x-0 top-0 h-0.75"
                      style={{
                        background: style.color,
                      }}
                    />

                    {/* Header */}
                    <div className="relative flex items-center justify-between gap-2">
                      <div
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
                        style={{
                          color: style.color,
                          background: `color-mix(in srgb, ${style.color} 9%, var(--surface))`,
                          borderColor: `color-mix(in srgb, ${style.color} 17%, var(--border))`,
                        }}
                      >
                        <Icon size={22} weight="duotone" />
                      </div>

                      <span
                        className="max-w-[65%] truncate rounded-full px-2 py-1 text-[9px] font-bold uppercase tracking-wide"
                        style={{
                          color: style.color,
                          background: `color-mix(in srgb, ${style.color} 9%, var(--surface))`,
                        }}
                        title={tile.label}
                      >
                        {tile.label}
                      </span>
                    </div>

                    {/* Room count */}
                    <div className="relative mt-3">
                      <p className="text-[13px] font-semibold text-(--text-secondary)">
                        {tile.status}
                      </p>

                      <div className="mt-0.5 flex items-baseline gap-1.5">
                        <p
                          className="text-3xl font-bold tracking-tight tabular-nums"
                          style={{ color: "var(--text-primary)" }}
                        >
                          <CountUp value={count} />
                        </p>

                        <span className="text-[11px] font-medium text-(--text-muted)">
                          rooms
                        </span>
                      </div>

                    </div>

                    {/* Property share */}
                    <div className="relative mt-3">
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-(--text-muted)">
                          Property share
                        </span>

                        <span
                          className="text-[13px] font-bold tabular-nums"
                          style={{ color: style.color }}
                        >
                          {Math.round(percentage)}%
                        </span>
                      </div>

                      <div
                        className="h-1.5 overflow-hidden rounded-full"
                        style={{
                          background: "var(--surface-muted)",
                        }}
                        role="progressbar"
                        aria-label={`${tile.status} rooms percentage`}
                        aria-valuenow={Math.round(percentage)}
                        aria-valuemin={0}
                        aria-valuemax={100}
                      >
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${percentage}%` }}
                          transition={{
                            duration: 0.8,
                            delay: index * 0.05,
                            ease: "easeOut",
                          }}
                          className="h-full rounded-full"
                          style={{ background: style.color }}
                        />
                      </div>
                    </div>

                    {/* Footer */}
                    <div className="relative mt-3 flex items-center justify-between gap-2 border-t border-(--border) pt-2.5">
                      <span className="truncate text-[12px] font-medium text-(--text-muted)">
                        Total rooms
                      </span>

                      <span className="text-[12px] font-bold tabular-nums text-(--text-secondary)">
                        {total}
                      </span>
                    </div>
                  </motion.article>
                );
              })}
            </div>

            {/* ---------------------------------
                Occupancy overview
            ---------------------------------- */}

            <DashboardSection>
              <Card>
                <div className="space-y-5">
                  <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                    <div>
                      <p className="inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.16em] text-(--hotel-primary)">
                        <ActivityIcon size={16} weight="duotone" />
                        Performance snapshot
                      </p>

                      <h3 className="mt-1.5 text-[20px] font-bold text-(--text-primary)">
                        Hotel occupancy
                      </h3>

                      <p className="mt-1 text-[13px] text-(--text-secondary)">
                        Current room utilization across your property
                      </p>
                    </div>

                    <span className="inline-flex w-fit items-center gap-2 rounded-full border border-(--border) bg-(--surface-muted) px-3 py-2 text-[12px] font-semibold text-(--text-secondary)">
                      <ClockIcon size={15} weight="duotone" />
                      Today's overview
                    </span>
                  </div>

                  <div className="grid gap-4 lg:grid-cols-[1.25fr_1fr]">
                    {/* Main occupancy card */}
                    <div
                      className="relative overflow-hidden rounded-2xl border border-(--border-accent) p-5 sm:p-6"
                      style={{
                        background: `
                          radial-gradient(
                            circle at 100% 0%,
                            color-mix(in srgb, var(--hotel-accent) 17%, transparent),
                            transparent 40%
                          ),
                          linear-gradient(
                            135deg,
                            color-mix(in srgb, var(--hotel-primary) 12%, var(--surface)),
                            var(--surface)
                          )
                        `,
                      }}
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="text-sm font-semibold text-(--text-secondary)">
                            Current occupancy
                          </p>

                          <p
                            className="mt-3 text-5xl font-bold tracking-tight tabular-nums sm:text-6xl"
                            style={{ color: "var(--hotel-primary)" }}
                          >
                            {occupancy}%
                          </p>

                          <p className="mt-2 text-[13px] text-(--text-secondary)">
                            {stats.data.Occupied} of {stats.data.total} rooms occupied
                          </p>
                        </div>

                        <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-(--border-accent) bg-(--surface) text-(--hotel-primary) shadow-sm">
                          <BedIcon size={29} weight="duotone" />
                        </div>
                      </div>

                      <div
                        className="mt-7 h-3 overflow-hidden rounded-full bg-(--surface-muted)"
                        role="progressbar"
                        aria-label="Room occupancy"
                        aria-valuenow={occupancy}
                        aria-valuemin={0}
                        aria-valuemax={100}
                      >
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${occupancy}%` }}
                          transition={{
                            duration: 1,
                            ease: "easeOut",
                          }}
                          className="h-full rounded-full"
                          style={{
                            background:
                              "linear-gradient(90deg, var(--hotel-primary), var(--hotel-accent))",
                          }}
                        />
                      </div>

                      <div className="mt-3 flex justify-between text-[11px] font-medium text-(--text-muted)">
                        <span>0% occupancy</span>
                        <span>100% occupancy</span>
                      </div>
                    </div>

                    {/* Capacity metrics */}
                    <div className="grid grid-cols-2 gap-3">
                      <MetricCard
                        icon={DoorOpenIcon}
                        label="Total rooms"
                        value={stats.data.total}
                        description="Registered rooms"
                        tone="brand"
                      />

                      <MetricCard
                        icon={CheckCircleIcon}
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

      {/* ---------------------------------
          Daily operations
      ---------------------------------- */}

      <section className="space-y-5">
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
                  icon={CalendarCheckIcon}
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
                  icon={CreditCardIcon}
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
                        <div className="rounded-2xl border border-red-500/20 bg-gradient-to-br from-red-500/[0.08] via-rose-500/[0.04] to-transparent p-4 sm:p-5">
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

                            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/10 text-red-600 dark:text-red-400">
                              <WarningCircleIcon
                                size={27}
                                weight="duotone"
                              />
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

                                  <p className="mt-1 text-[13px] text-(--text-muted)">
                                    Room {i.room_number}
                                  </p>
                                </div>

                                <span className="shrink-0 text-[15px] font-bold text-red-600 dark:text-red-400 tabular-nums">
                                  {money(i.balance)}
                                </span>
                              </li>
                            ))}
                        </ul>

                        <p className="mt-3 rounded-xl bg-(--surface-muted) px-3 py-2.5 text-xs leading-relaxed text-(--text-muted)">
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
                  icon={ClipboardTextIcon}
                  title="Pending housekeeping"
                  description="Rooms waiting for housekeeping"
                />

                {tasks.loading ? (
                  <Spinner label="Loading housekeeping tasks..." />
                ) : (
                  <>
                    <ErrorBanner
                      message={tasks.error}
                      onRetry={tasks.reload}
                    />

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
                              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-(--surface-brand) text-(--hotel-primary)">
                                <BedIcon size={21} weight="duotone" />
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
                icon={WrenchIcon}
                title="Maintenance overview"
                description="Reported issues requiring attention"
              />

              {faults.loading ? (
                <Spinner label="Loading maintenance faults..." />
              ) : (
                <>
                  <ErrorBanner
                    message={faults.error}
                    onRetry={faults.reload}
                  />

                  {!faults.data?.length ? (
                    <EmptyState message="Nothing is reported broken." />
                  ) : (
                    <ul className="divide-y divide-(--border)">

                      {faults.data.slice(0, 6).map((fault) => (
                        <li
                          key={fault.maintenance_id}
                          className="
      group relative rounded-xl border border-transparent
      px-3 py-4 transition-all duration-200
      hover:border-(--border-accent)
      hover:bg-(--surface-hover)
    "
                        >
                          <div className="flex min-w-0 items-start gap-3">
                            {/* Fault icon */}
                            <div
                              className="
          flex h-11 w-11 shrink-0 items-center justify-center
          rounded-xl border border-red-500/15
          bg-red-500/10 text-red-600
          dark:text-red-400
        "
                            >
                              <WrenchIcon size={23} weight="duotone" />
                            </div>

                            {/* Fault details */}
                            <div className="min-w-0 flex-1">
                              {/* Room + status */}
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-sm font-bold leading-5 text-(--text-primary)">
                                    Room {fault.room_number}
                                  </p>

                                  <p className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-(--text-muted)">
                                    Maintenance issue
                                  </p>
                                </div>

                                <div className="flex shrink-0 flex-col items-end gap-1">
                                  <span className="text-[9px] font-semibold uppercase tracking-wider text-(--text-muted)">
                                    Room status
                                  </span>
                                  <Badge status={fault.room_status} />
                                </div>
                              </div>

                              {/* Problem description */}
                              <div className="mt-3 rounded-lg border border-(--border) bg-(--surface-muted) px-3 py-2.5">
                                <p className="text-xs leading-relaxed text-(--text-secondary)">
                                  {fault.problem}
                                </p>
                              </div>
                            </div>
                          </div>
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
                  icon={PackageIcon}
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
                              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
                                <PackageIcon
                                  size={21}
                                  weight="duotone"
                                />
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

function SectionHeading({
  eyebrow,
  title,
  description,
  right,
}) {
  return (
    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
      <div>
        <p className="mb-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-(--hotel-primary)">
          {eyebrow}
        </p>

        <h2 className="text-xl font-bold tracking-tight text-(--text-primary) sm:text-[25px]">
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


function MetricCard({
  icon: Icon,
  label,
  value,
  description,
  tone,
}) {
  const isSuccess = tone === "success";

  const accent = isSuccess ? "#0F9670" : "var(--hotel-primary)";

  return (
    <motion.div
      whileHover={{ y: -3 }}
      transition={{ duration: 0.22, ease: "easeOut" }}
      className="group relative flex min-w-0 flex-col justify-between overflow-hidden rounded-2xl border border-(--border) p-4 shadow-sm transition-all duration-300 hover:border-(--border-accent) hover:shadow-[var(--shadow-card-hover)] sm:p-5"
      style={{
        background: `
          radial-gradient(
            circle at 100% 0%,
            color-mix(in srgb, ${accent} 9%, transparent),
            transparent 48%
          ),
          linear-gradient(
            145deg,
            var(--surface-raised),
            var(--surface) 75%
          )
        `,
      }}
    >
      {/* Subtle top accent */}
      <div
        className="absolute inset-x-0 top-0 h-[3px]"
        style={{
          background: `linear-gradient(90deg, ${accent}, color-mix(in srgb, ${accent} 15%, transparent))`,
        }}
      />

      {/* Header */}
      <div className="relative flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.13em] text-(--text-muted)">
            Property metric
          </p>

          <p className="mt-1.5 text-xs font-semibold text-(--text-secondary)">
            {label}
          </p>
        </div>

        <div
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-transform duration-300 group-hover:scale-105"
          style={{
            color: accent,
            background: `color-mix(in srgb, ${accent} 9%, var(--surface))`,
            borderColor: `color-mix(in srgb, ${accent} 18%, var(--border))`,
          }}
        >
          <Icon size={25} weight="duotone" />
        </div>
      </div>

      {/* Main value */}
      <div className="relative mt-6">
        <div className="flex items-baseline gap-2">
          <p
            className="text-4xl font-bold tracking-tight tabular-nums sm:text-[2.65rem]"
            style={{
              color: isSuccess ? "#0F9670" : "var(--text-primary)",
            }}
          >
            {value ?? 0}
          </p>

          <span className="text-[12px] font-semibold text-(--text-muted)">
            rooms
          </span>
        </div>

        <p className="mt-1.5 text-[12px] leading-relaxed text-(--text-muted)">
          {description}
        </p>
      </div>

      {/* Footer */}
      <div className="relative mt-5 flex items-center justify-between gap-2 border-t border-(--border) pt-3">
        <span className="text-[11px] font-medium text-(--text-muted)">
          {isSuccess ? "Ready for guests" : "Registered inventory"}
        </span>

        <span
          className="h-2 w-2 shrink-0 rounded-full"
          style={{
            background: accent,
            boxShadow: `0 0 0 3px color-mix(in srgb, ${accent} 13%, transparent)`,
          }}
        />
      </div>
    </motion.div>
  );
}


function PanelIntro({
  icon: Icon,
  title,
  description,
}) {
  return (
    <div className="mb-4 flex items-center gap-3 rounded-xl border border-(--border) bg-(--surface-muted) p-3.5">
      <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-(--surface-brand) text-(--hotel-primary)">
        <Icon size={27} weight="duotone" />
      </div>

      <div className="min-w-0">
        <p className="text-sm font-bold text-(--text-primary)">
          {title}
        </p>

        <p className="mt-1 text-[13px] text-(--text-muted)">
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
  const rounded = useTransform(count, (latest) =>
    Math.round(latest),
  );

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

function DashboardSection({
  children,
  className = "",
}) {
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

function MovementList({
  title,
  rows,
  empty,
  tone,
}) {
  const isArrival = tone === "success";

  const countStyle = isArrival
    ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
    : "border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-400";

  const iconStyle = isArrival
    ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
    : "bg-amber-500/10 text-amber-600 dark:text-amber-400";

  const Icon = isArrival
    ? ArrowDownRightIcon
    : ArrowUpRightIcon;

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div
            className={`flex h-9 w-9 items-center justify-center rounded-xl ${iconStyle}`}
          >
            <Icon size={21} weight="duotone" />
          </div>

          <p className="text-[13px] font-bold text-(--text-primary)">
            {title}
          </p>
        </div>

        <span
          className={`rounded-lg border px-2.5 py-1 text-xs font-bold tabular-nums ${countStyle}`}
        >
          {rows?.length ?? 0}
        </span>
      </div>

      {!rows?.length ? (
        <div className="flex items-center gap-3 rounded-xl border border-dashed border-(--border) bg-(--surface-muted) px-4 py-4">
          <CheckCircleIcon
            size={21}
            weight="duotone"
            className="shrink-0 text-(--text-muted)"
          />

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
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-(--surface-brand) text-(--hotel-primary)">
                  <BedIcon size={21} weight="duotone" />
                </div>

                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-(--text-primary)">
                    {booking.guest_name}
                  </p>

                  <p className="mt-1 text-[13px] text-(--text-muted)">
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
