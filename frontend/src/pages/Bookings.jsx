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
  Plus,
  LogIn,
  LogOut,
} from "lucide-react";

const STATUSES = ["", "Confirmed", "CheckedIn", "CheckedOut", "Cancelled"];


export default function Bookings() {
  const { role } = useAuth();
  const { showToast } = useToast();
  
  const frontDesk = ["Admin", "Manager", "Receptionist"].includes(role);

  const [status, setStatus] = useState("");
  const list = useResource(`/bookings?limit=50${status ? `&status=${status}` : ""}`);
  const movements = useResource("/bookings/today");

  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState(null);

  function refresh() {
    list.reload();
    movements.reload();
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
            Bookings
          </h1>

          <p className="mt-1.5 text-sm leading-relaxed text-(--text-secondary)">
            Manage guest stays, arrivals, departures and reservations.
          </p>
        </div>

        {frontDesk && (
          <motion.div whileHover={{ y: -2 }} whileTap={{ scale: 0.97 }}>
            <Button onClick={() => setCreating(true)}>
              <Plus size={17} strokeWidth={2.2} />
              New booking
            </Button>
          </motion.div>
        )}
      </motion.div>

      {/* Today's movements */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <div className="mb-2 flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-brand-500" />
              <span className="text-[10px] font-bold uppercase tracking-[0.17em] text-brand-600">
                Daily overview
              </span>
            </div>

            <h2 className="text-lg font-bold tracking-tight text-(--text-primary)">
              Today's movements
            </h2>

            <p className="mt-1 text-xs text-(--text-secondary)">
              Keep track of guests arriving and departing today.
            </p>
          </div>

          <span
            className="inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[11px] font-semibold"
            style={{
              borderColor: "color-mix(in srgb, var(--hotel-accent) 35%, var(--border))",
              backgroundColor: "color-mix(in srgb, var(--hotel-accent) 10%, var(--surface))",
              color: "var(--hotel-primary)",
            }}
          >
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-40"
                style={{ backgroundColor: "var(--hotel-accent)" }}
              />
              <span className="relative inline-flex h-2 w-2 rounded-full"
                style={{ backgroundColor: "var(--hotel-primary)" }}
              />
            </span>
            Live activity
          </span>
        </div>

        <div className="grid items-start gap-4 lg:grid-cols-2">
          <MovementCard
            title="Arriving today"
            empty="Nobody is due to arrive today."
            rows={movements.data?.arrivals}
            loading={movements.loading}
            action={frontDesk ? "Check in" : null}
            onOpen={setOpenId}
          />

          <MovementCard
            title="Departing today"
            empty="Nobody is due to leave today."
            rows={movements.data?.departures}
            loading={movements.loading}
            action={frontDesk ? "Check out" : null}
            onOpen={setOpenId}
          />
        </div>
      </section>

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
          onSaved={(id) => {
            setCreating(false);
            refresh();
            setOpenId(id);

            showToast({
              title: "Booking Confirmed!",
              message: "The booking has been successfully created.",
              type: "success",
            });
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
   Today's arrival / departure card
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
                rounded-xl border border-transparent px-3 py-3
                transition-[background-color,border-color,transform]
                duration-300 ease-out
                hover:-translate-y-0.5
                hover:border-(--border)
                hover:bg-(--surface-muted)
                motion-reduce:transform-none
                motion-reduce:transition-none
                group flex items-center justify-between gap-3
"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    className="
                    rounded-xl border text-sm font-bold shadow-sm
                    transition-transform duration-300
                    group-hover:scale-105
                    grid h-10 w-10 shrink-0 place-items-center
  "
                    style={{
                      borderColor: "var(--border)",
                      backgroundColor: "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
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
                      <span>{date(b.check_in)} → {date(b.check_out)}</span>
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



/* ---------------------------------------
   New booking form
---------------------------------------- */

export function BookingForm({ onClose, onSaved }) {
  const { run, busy, error } = useMutation();

  const [guest, setGuest] = useState(null);
  const [guestSearch, setGuestSearch] = useState("");
  const [guestResults, setGuestResults] = useState([]);

  const [dates, setDates] = useState({
    check_in: today(),
    check_out: today(1),
  });

  const [party, setParty] = useState({ adults: 1, children: 0 });
  const [roomId, setRoomId] = useState(null);
  const [request, setRequest] = useState("");

  const [rooms, setRooms] = useState(null);
  const [roomsError, setRoomsError] = useState("");
  const [loadedFor, setLoadedFor] = useState(null);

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
    }).toString()
    : null;

  const roomsLoading = datesValid && loadedFor !== query;

  // Availability is always checked by the server for the selected dates.
  useEffect(() => {
    if (!query) return undefined;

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

  async function submit(event) {
    event?.preventDefault();

    const result = await run((api) =>
      api.post("/bookings", {
        guest_id: guest.guest_id,
        room_id: roomId,
        check_in: dates.check_in,
        check_out: dates.check_out,
        adults: Number(party.adults),
        children: Number(party.children),
        special_request: request || undefined,
      })
    );

    if (result.ok) onSaved(result.data.booking_id);
  }

  const ready = guest && roomId && stayLength > 0 && datesValid;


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

          <Button onClick={submit} disabled={busy || !ready}>
            {busy ? "Booking..." : "Confirm booking"}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-6">
        <ErrorBanner message={error} />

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
                  Nobody matches. Add them on the Guests page first.
                </p>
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
            description="Available rooms are checked for your selected dates and guest capacity."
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
            <div className="grid gap-3 sm:grid-cols-2">
              {rooms.map((r, index) => {
                const selected = roomId === r.room_id;

                return (
                  <motion.button
                    key={r.room_id}
                    type="button"
                    onClick={() => setRoomId(r.room_id)}
                    aria-pressed={selected}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.25, delay: index * 0.035 }}
                    whileHover={{ y: -2 }}
                    whileTap={{ scale: 0.985 }}
                    className={`
                    rounded-2xl border p-4 text-left
                    transition-all duration-200
                    ${selected
                        ? "border-brand-500 bg-brand-50/70 ring-2 ring-brand-100 shadow-sm"
                        : "border-(--border) bg-(--surface) hover:border-brand-200 hover:shadow-sm"
                      }
                  `}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-(--text-primary)">
                        Room {r.room_number}
                      </span>

                      {selected ? (
                        <Badge tone="green">Selected</Badge>
                      ) : (
                        <span className="rounded-lg bg-(--surface-muted) px-2 py-1 text-[10px] font-semibold text-(--text-secondary)">
                          Available
                        </span>
                      )}
                    </div>

                    <p className="mt-3 text-xl font-bold tabular-nums text-brand-700">
                      {money(r.price_per_night)}
                      <span className="ml-1 text-[11px] font-medium text-(--text-secondary)">
                        / night
                      </span>
                    </p>

                    <div className="mt-3 flex flex-wrap gap-2">
                      <span className="rounded-lg bg-(--surface-muted) px-2 py-1 text-[10px] font-medium text-(--text-secondary)">
                        {r.room_type}
                      </span>
                      <span className="rounded-lg bg-(--surface-muted) px-2 py-1 text-[10px] font-medium text-(--text-secondary)">
                        Floor {r.floor}
                      </span>
                      <span className="rounded-lg bg-(--surface-muted) px-2 py-1 text-[10px] font-medium text-(--text-secondary)">
                        Sleeps {r.capacity}
                      </span>
                    </div>
                  </motion.button>
                );
              })}
            </div>
          )}
        </section>

        {/* Special request */}
        <section className="border-t border-(--border) pt-5">
          <StepHeading
            number="04"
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
        {chosen && stayLength > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="overflow-hidden rounded-2xl border border-brand-200 bg-brand-50/50"
          >
            <div className="border-b border-brand-100 px-4 py-3">
              <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-brand-700">
                Booking estimate
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className="text-sm font-bold text-(--text-primary)">
                  Room {chosen.room_number}
                </p>
                <p className="mt-1 text-xs text-(--text-secondary)">
                  {stayLength} night{stayLength === 1 ? "" : "s"} ×{" "}
                  {money(chosen.price_per_night)}
                </p>
              </div>

              <p className="text-xl font-bold tabular-nums text-brand-700">
                {money(Number(chosen.price_per_night) * stayLength)}
              </p>
            </div>

            <p className="px-4 pb-4 text-[11px] leading-relaxed text-(--text-secondary)">
              Estimate before tax and extras. The final invoice is calculated by the server.
            </p>
          </motion.div>
        )}

        <button type="submit" className="hidden" aria-hidden />
      </form>
    </Modal>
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
