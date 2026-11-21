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
    card: "border-emerald-200/80 bg-emerald-50/60",
    number: "text-emerald-700",
    dot: "bg-emerald-500",
  },

  amber: {
    card: "border-amber-200/80 bg-amber-50/60",
    number: "text-amber-700",
    dot: "bg-amber-500",
  },

  blue: {
    card: "border-blue-200/80 bg-blue-50/60",
    number: "text-blue-700",
    dot: "bg-blue-500",
  },

  violet: {
    card: "border-violet-200/80 bg-violet-50/60",
    number: "text-violet-700",
    dot: "bg-violet-500",
  },

  red: {
    card: "border-red-200/80 bg-red-50/60",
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

      <section className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-[0.13em] text-brand-600">
            Hotel overview
          </p>

          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-[28px]">
            Good day, {firstName}
          </h1>

          <p className="mt-1.5 text-sm text-slate-500">
            Here is how the hotel looks right now.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 sm:self-auto">
          <span className="h-2 w-2 rounded-full bg-emerald-500" />

          <span className="text-xs font-semibold text-emerald-700">
            Operations overview
          </span>
        </div>
      </section>

      <ErrorBanner message={stats.error} onRetry={stats.reload} />

      {/* Room status overview */}

      <section className="space-y-3">
        <div>
          <h2 className="text-sm font-bold text-slate-800">Room status</h2>

          <p className="mt-0.5 text-xs text-slate-400">
            Current distribution of hotel rooms
          </p>
        </div>

        {stats.loading ? (
          <Card>
            <Spinner label="Loading room statistics..." />
          </Card>
        ) : stats.data ? (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
              {TILES.map(({ status, color, description }) => {
                const style = TILE_STYLES[color];

                return (
                  <div
                    key={status}
                    className={`

                      rounded-2xl border p-4

                      transition-all duration-200

                      hover:-translate-y-0.5 hover:shadow-md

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

                        mt-3 text-3xl font-bold tabular-nums tracking-tight

                        ${style.number}

                      `}
                    >
                      {stats.data[status]}
                    </p>

                    <p className="mt-1 text-[11px] text-slate-500">
                      {description}
                    </p>
                  </div>
                );
              })}
            </div>

            {/* Occupancy summary */}

            <Card title="Hotel occupancy">
              <div className="grid gap-6 sm:grid-cols-3 sm:items-center">
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    Total rooms
                  </p>

                  <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
                    {stats.data.total}
                  </p>

                  <p className="mt-1 text-xs text-slate-400">
                    Rooms in the hotel
                  </p>
                </div>

                <div>
                  <div className="flex items-end justify-between gap-2">
                    <div>
                      <p className="text-xs font-medium text-slate-500">
                        Occupancy today
                      </p>

                      <p className="mt-1 text-2xl font-bold tabular-nums text-brand-700">
                        {occupancy}%
                      </p>
                    </div>

                    <span className="pb-1 text-xs text-slate-400">
                      {stats.data.Occupied} of {stats.data.total}
                    </span>
                  </div>

                  <div
                    className="mt-3 h-2.5 overflow-hidden rounded-full bg-slate-100"
                    role="progressbar"
                    aria-label="Room occupancy"
                    aria-valuenow={occupancy}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className="h-full rounded-full bg-brand-600 transition-all duration-500"
                      style={{ width: `${occupancy}%` }}
                    />
                  </div>
                </div>

                <div>
                  <p className="text-xs font-medium text-slate-500">
                    Sellable now
                  </p>

                  <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-700">
                    {stats.data.Available}
                  </p>

                  <p className="mt-1 text-xs text-slate-400">
                    Free and ready to let
                  </p>
                </div>
              </div>
            </Card>
          </>
        ) : null}
      </section>

      {/* Operational information */}

      <section className="space-y-3">
        <div>
          <h2 className="text-sm font-bold text-slate-800">Operations</h2>

          <p className="mt-0.5 text-xs text-slate-400">
            Daily hotel activities and pending work
          </p>
        </div>

        <div className="grid gap-4 xl:grid-cols-2">
          {/* Today's arrivals and departures */}

          {canSeeBookings && (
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
          )}

          {/* Outstanding invoices */}

          {canSeeMoney && (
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
                      <div className="rounded-xl border border-red-100 bg-red-50/60 p-4">
                        <p className="text-xs font-medium text-red-600">
                          Total outstanding
                        </p>

                        <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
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
                              className="flex items-center justify-between gap-3 py-3"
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
          )}

          {/* Housekeeping */}

          {canSeeTasks && (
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
                          className="flex items-center justify-between gap-3 py-3"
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
          )}

          {/* Open maintenance faults */}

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

          {/* Low inventory */}

          {canSeeStock && (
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
                          className="flex items-center justify-between gap-3 py-3"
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
          )}
        </div>
      </section>
    </div>
  );
}

/* ---------------------------------------

   Supporting dashboard components

\---------------------------------------- */

function MovementList({ title, rows, empty }) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <p className="text-xs font-bold uppercase tracking-widest text-slate-500">
          {title}
        </p>

        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600">
          {rows?.length ?? 0}
        </span>
      </div>

      {!rows?.length ? (
        <p className="rounded-lg bg-slate-50 px-3 py-3 text-sm text-slate-400">
          {empty}
        </p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {rows.slice(0, 5).map((booking) => (
            <li
              key={booking.booking_id}
              className="flex items-center justify-between gap-3 py-3"
            >
              <p className="min-w-0 truncate text-sm font-medium text-slate-800">
                {booking.guest_name}
              </p>

              <span className="shrink-0 text-xs text-slate-400">
                Room {booking.room_number} · {date(booking.check_in)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
