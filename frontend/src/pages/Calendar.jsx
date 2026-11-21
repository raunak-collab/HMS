
/**
 * Reservation Calendar + Availability Search.
 *
 * Two read-only views over data the system already has:
 *
 *  - CALENDAR: a room-wise timeline. Rooms are lanes (from GET /rooms, so empty
 *    rooms still show), bars are non-cancelled bookings overlapping the window
 *    (from GET /bookings/calendar). Bars are drawn on the half-open
 *    [check_in, check_out) interval - the checkout day is a turnover day, so a
 *    departure and a same-day arrival sit flush without overlapping. Bars that
 *    run past the window edges are clipped.
 *
 *  - AVAILABILITY: check-in / check-out / guests / room type -> the rooms free
 *    for that range, straight from GET /rooms/available (the same overlap rule
 *    the database enforces).
 *
 * Dates are plain YYYY-MM-DD strings throughout. All date maths here is done in
 * UTC on the date parts, never via new Date(local)/toISOString(), which would
 * shift the day.
 */
import { useMemo, useState } from "react";
import { useResource, useMutation } from "../hooks/useResource.js";
import { useAuth } from "../context/useAuth.js";
import { date, money, today } from "../lib/format.js";
import Spinner from "../components/Spinner.jsx";
import ErrorBanner from "../components/ErrorBanner.jsx";
import BookingDetail from "../components/BookingDetail.jsx";
import { BookingForm } from "./Bookings.jsx";
import {
  Badge, Button, Card, EmptyState, Field, Input, PageHeader, Select, Table,
} from "../components/ui.jsx";

// Layout constants for the timeline grid.
const COL_W = 46;   // px per day column
const LABEL_W = 132; // px for the room label column
const DEFAULT_DAYS = 14;

/** YYYY-MM-DD + n days, computed in UTC so the day never shifts. */
function addDays(ymd, n) {
  const [y, m, d] = ymd.split("-").map(Number);
  const t = Date.UTC(y, m - 1, d) + n * 86_400_000;
  const dt = new Date(t);
  const pad = (x) => String(x).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/** Whole days from a to b (b - a), UTC. */
function diffDays(a, b) {
  return Math.round(
    (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000
  );
}

// Bar colour by booking status. Cancelled is never sent by the API.
const BAR_TONE = {
  Confirmed: "bg-amber-400/90 text-amber-950",
  CheckedIn: "bg-blue-500/90 text-white",
  CheckedOut: "bg-slate-400/90 text-white",
};

export default function Calendar() {
  const [tab, setTab] = useState("calendar");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reservation Calendar"
        subtitle="Track room bookings, stay dates and room availability."
      >
        <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
          <TabButton active={tab === "calendar"} onClick={() => setTab("calendar")}>
            Timeline
          </TabButton>
          <TabButton active={tab === "availability"} onClick={() => setTab("availability")}>
            Availability
          </TabButton>
        </div>
      </PageHeader>

      {tab === "calendar" ? <Timeline /> : <Availability />}
    </div>
  );
}

function TabButton({ active, children, ...props }) {
  return (
    <button
      type="button"
      className={`rounded-lg px-4 py-2 text-sm font-semibold transition-all ${
        active
          ? "bg-brand-600 text-white shadow-sm"
          : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
      }`}
      {...props}
    >
      {children}
    </button>
  );
}

/* ============================================================ timeline */

function Timeline() {
  const { role } = useAuth();
  const frontDesk = ["Admin", "Manager", "Receptionist"].includes(role);

  const [start, setStart] = useState(today());
  const days = DEFAULT_DAYS;
  const end = addDays(start, days); // exclusive - the API's `to`

  const rooms = useResource("/rooms");
  const calendar = useResource(`/bookings/calendar?from=${start}&to=${end}`);

  const [openId, setOpenId] = useState(null);
  const [newBooking, setNewBooking] = useState(false);

  const dayList = useMemo(
    () => Array.from({ length: days }, (_, i) => addDays(start, i)),
    [start, days]
  );

  // Group bookings by room so each lane renders its own bars - one pass, no
  // per-room query.
  const byRoom = useMemo(() => {
    const map = new Map();
    for (const b of calendar.data ?? []) {
      if (!map.has(b.room_id)) map.set(b.room_id, []);
      map.get(b.room_id).push(b);
    }
    return map;
  }, [calendar.data]);

  const gridWidth = LABEL_W + days * COL_W;
  const loading = rooms.loading || calendar.loading;

  return (
    <>
      <Card
        title="Room timeline"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" onClick={() => setStart(addDays(start, -days))}>
              ← Earlier
            </Button>
            <Input
              type="date"
              value={start}
              onChange={(e) => setStart(e.target.value || today())}
              className="w-40"
            />
            <Button size="sm" variant="secondary" onClick={() => setStart(addDays(start, days))}>
              Later →
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setStart(today())}>
              Today
            </Button>
          </div>
        }
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-slate-800">
              {date(start)} <span className="px-1 text-slate-400">—</span> {date(addDays(start, days - 1))}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {days}-day reservation overview
            </p>
          </div>
          {frontDesk && (
            <span className="inline-flex items-center gap-2 rounded-lg bg-brand-50 px-3 py-2 text-xs font-medium text-brand-700">
              <span className="h-2 w-2 rounded-full bg-brand-500" />
              Select an empty date cell to start a booking
            </span>
          )}
        </div>

        <ErrorBanner
          message={rooms.error || calendar.error}
          onRetry={() => { rooms.reload(); calendar.reload(); }}
        />

        {loading ? (
          <Spinner label="Loading the calendar..." />
        ) : (rooms.data ?? []).length === 0 ? (
          <EmptyState message="No rooms to show." />
        ) : (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <div style={{ minWidth: gridWidth }}>
                {/* header: date columns */}
                <div className="flex border-b border-slate-200 bg-slate-50">
                  <div
                    style={{ width: LABEL_W }}
                    className="shrink-0 px-3 py-3 text-xs font-bold uppercase tracking-wider text-slate-500"
                  >
                    Room
                  </div>
                  {dayList.map((d) => {
                    const [, , dd] = d.split("-");
                    const isToday = d === today();
                    return (
                      <div
                        key={d}
                        style={{ width: COL_W }}
                        className={`shrink-0 border-l border-slate-200 py-2 text-center ${
                          isToday ? "bg-brand-50 text-brand-700" : "text-slate-500"
                        }`}
                      >
                        <span className="block text-[10px] font-medium uppercase">
                          {new Date(`${d}T00:00:00Z`).toLocaleDateString("en", { weekday: "short", timeZone: "UTC" })}
                        </span>
                        <span className={`mt-0.5 block text-sm ${isToday ? "font-bold" : "font-semibold"}`}>
                          {Number(dd)}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* one lane per room */}
                {(rooms.data ?? []).map((room) => {
                  const bars = byRoom.get(room.room_id) ?? [];
                  return (
                    <div
                      key={room.room_id}
                      className="flex items-stretch border-b border-slate-100 last:border-b-0"
                    >
                      <div
                        style={{ width: LABEL_W }}
                        className="flex shrink-0 flex-col justify-center border-r border-slate-100 px-3 py-2"
                      >
                        <span className="text-sm font-bold text-slate-800">
                          {room.room_number}
                        </span>
                        <span className="mt-0.5 text-xs text-slate-500">
                          {room.room_type}
                        </span>
                      </div>

                      <div
                        className="relative"
                        style={{ width: days * COL_W, minHeight: 52 }}
                      >
                        {/* day cells (also the click targets for a new booking) */}
                        {dayList.map((d, i) => (
                          <div
                            key={d}
                            style={{ left: i * COL_W, width: COL_W }}
                            className={`absolute inset-y-0 border-l border-slate-100 transition-colors ${
                              d === today() ? "bg-brand-50/40" : ""
                            } ${
                              frontDesk
                                ? "cursor-pointer hover:bg-brand-100/60"
                                : ""
                            }`}
                            title={frontDesk ? `New booking · Room ${room.room_number} · ${d}` : undefined}
                            onClick={frontDesk ? () => setNewBooking(true) : undefined}
                          />
                        ))}

                        {/* booking bars, clipped to the window */}
                        {bars.map((b) => {
                          const s = Math.max(0, diffDays(start, b.check_in));
                          const e = Math.min(days, diffDays(start, b.check_out));
                          const width = e - s;
                          if (width <= 0) return null; // outside the visible window
                          return (
                            <button
                              key={b.booking_id}
                              type="button"
                              onClick={(ev) => { ev.stopPropagation(); setOpenId(b.booking_id); }}
                              title={`${b.guest_name} · ${b.booking_status} · ${date(b.check_in)} → ${date(b.check_out)}`}
                              style={{
                                left: s * COL_W + 2,
                                width: width * COL_W - 4,
                                top: 8,
                                bottom: 8,
                              }}
                              className={`absolute z-10 flex items-center overflow-hidden rounded-lg px-2 text-xs font-semibold shadow-sm ring-1 ring-black/5 transition hover:brightness-95 ${
                                BAR_TONE[b.booking_status] ?? "bg-slate-300"
                              }`}
                            >
                              <span className="truncate">{b.guest_name}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-100 pt-4 text-xs text-slate-500">
          <Legend tone="bg-amber-400" label="Confirmed" />
          <Legend tone="bg-blue-500" label="Checked in" />
          <Legend tone="bg-slate-400" label="Checked out" />
          <span className="text-slate-400">
            Checkout day is a turnover day — bars end where the next stay can begin.
          </span>
        </div>
      </Card>

      {openId && (
        <BookingDetail
          bookingId={openId}
          onClose={() => setOpenId(null)}
          onChanged={() => { calendar.reload(); rooms.reload(); }}
        />
      )}
      {newBooking && (
        <BookingForm
          onClose={() => setNewBooking(false)}
          onSaved={() => { setNewBooking(false); calendar.reload(); rooms.reload(); }}
        />
      )}
    </>
  );
}

function Legend({ tone, label }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className={`inline-block h-2.5 w-2.5 rounded-full ${tone}`} />
      <span className="font-medium text-slate-600">{label}</span>
    </span>
  );
}

/* ============================================================ availability */

function Availability() {
  const { run, busy, error } = useMutation();
  const [form, setForm] = useState({
    check_in: today(),
    check_out: today(1),
    guests: 1,
    room_type: "",
  });
  const [results, setResults] = useState(null);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const valid = form.check_in && form.check_out && form.check_out > form.check_in;

  async function search(event) {
    event?.preventDefault();
    const params = new URLSearchParams({
      check_in: form.check_in,
      check_out: form.check_out,
      capacity: String(Number(form.guests) || 1),
    });
    if (form.room_type) params.set("room_type", form.room_type);
    const result = await run((api) => api.get(`/rooms/available?${params}`));
    if (result.ok) setResults(result.data ?? []);
  }

  return (
    <Card title="Find an available room">
      <div className="mb-5">
        <p className="text-sm text-slate-500">
          Choose your stay dates and guest count to see which rooms are available.
        </p>
      </div>

      <form onSubmit={search} className="space-y-5">
        <ErrorBanner message={error} />

        <div className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Check-in" required>
            <Input type="date" value={form.check_in} onChange={set("check_in")} required />
          </Field>
          <Field
            label="Check-out"
            required
            error={form.check_out && !valid ? "Check-out must be after check-in." : undefined}
          >
            <Input type="date" value={form.check_out} onChange={set("check_out")} required />
          </Field>
          <Field label="Guests" required>
            <Input type="number" min="1" max="20" value={form.guests} onChange={set("guests")} />
          </Field>
          <Field label="Room type">
            <Select value={form.room_type} onChange={set("room_type")}>
              <option value="">Any type</option>
              <option>Standard</option>
              <option>Deluxe</option>
              <option>Suite</option>
            </Select>
          </Field>
        </div>

        <div className="flex justify-end">
          <Button onClick={search} disabled={busy || !valid}>
            {busy ? "Searching..." : "Search availability"}
          </Button>
        </div>
      </form>

      {results !== null && (
        <div className="mt-6 border-t border-slate-100 pt-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Available rooms
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                {date(form.check_in)} → {date(form.check_out)}
              </p>
            </div>
            <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
              {results.length} available
            </span>
          </div>

          <Table
            columns={[
              { key: "room_number", header: "Room", nowrap: true,
                render: (r) => <span className="font-semibold text-slate-900">{r.room_number}</span> },
              { key: "room_type", header: "Type" },
              { key: "floor", header: "Floor", align: "right" },
              { key: "capacity", header: "Sleeps", align: "right" },
              { key: "price_per_night", header: "Per night", align: "right",
                render: (r) => <span className="font-semibold text-slate-800">{money(r.price_per_night)}</span> },
              { key: "status", header: "Now", render: (r) => <Badge status={r.status} /> },
            ]}
            rows={results}
            keyOf={(r) => r.room_id}
            empty="No rooms are free for those dates. Try a different range or room type."
          />

          {results.length > 0 && (
            <p className="mt-3 text-xs text-slate-500">
              {results.length} room{results.length === 1 ? "" : "s"} free for {date(form.check_in)} → {date(form.check_out)}.
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
