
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
  PageHeader,
  Select,
  Table,
  Textarea,
  EmptyState,
} from "../components/ui.jsx";

const STATUSES = ["", "Confirmed", "CheckedIn", "CheckedOut", "Cancelled"];

export default function Bookings() {
  const { role } = useAuth();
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
    { key: "booking_id", header: "Booking ID", nowrap: true },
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
    <div className="space-y-6">
      <PageHeader
        title="Bookings"
        subtitle="Manage guest stays, arrivals, departures and reservations."
      >
        {frontDesk && (
          <Button onClick={() => setCreating(true)}>
            <span className="text-base leading-none">+</span>
            New booking
          </Button>
        )}
      </PageHeader>

      {/* Today's movements */}
      <section className="space-y-3">
        <div>
          <h2 className="text-sm font-bold text-slate-800">Today's movements</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Guests expected to arrive and depart today
          </p>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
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

      {/* Booking list */}
      <Card
        title="All bookings"
        actions={
          <div className="flex items-center gap-2">
            <span className="hidden text-xs font-medium text-slate-400 sm:inline">
              Filter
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

      {/* Create booking */}
      {creating && (
        <BookingForm
          onClose={() => setCreating(false)}
          onSaved={(id) => {
            setCreating(false);
            refresh();
            setOpenId(id);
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
  return (
    <Card title={title}>
      {loading ? (
        <Spinner label="Loading..." />
      ) : !rows?.length ? (
        <EmptyState message={empty} />
      ) : (
        <ul className="divide-y divide-slate-100">
          {rows.map((b) => (
            <li
              key={b.booking_id}
              className="flex items-center justify-between gap-3 py-3"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-800">
                  {b.guest_name}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Room {b.room_number}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {date(b.check_in)} → {date(b.check_out)}
                </p>
              </div>

              <Button
                size="sm"
                variant={action ? "primary" : "secondary"}
                onClick={() => onOpen(b.booking_id)}
              >
                {action ?? "Open"}
              </Button>
            </li>
          ))}
        </ul>
      )}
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

        {/* Step 1: Guest */}
        <section className="space-y-3">
          <StepHeading
            number="01"
            title="Select guest"
            description="Search for an existing guest by name or phone number."
          />

          {guest ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">
                  {guest.full_name}
                </p>
                <p className="mt-1 text-xs text-slate-500">{guest.phone}</p>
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
            </div>
          ) : (
            <>
              <Input
                placeholder="Search by guest name or phone..."
                value={guestSearch}
                onChange={(e) => setGuestSearch(e.target.value)}
              />

              {guestResults.length > 0 && (
                <ul className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                  {guestResults.map((g) => (
                    <li key={g.guest_id}>
                      <button
                        type="button"
                        onClick={() => setGuest(g)}
                        className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left transition-colors hover:bg-brand-50/50"
                      >
                        <span className="text-sm font-semibold text-slate-800">
                          {g.full_name}
                        </span>
                        <span className="text-xs text-slate-400">
                          {g.phone}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {guestSearch.trim().length >= 2 && guestResults.length === 0 && (
                <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
                  Nobody matches. Add them on the Guests page first.
                </p>
              )}
            </>
          )}
        </section>

        <div className="border-t border-slate-100" />

        {/* Step 2: Dates and guests */}
        <section className="space-y-3">
          <StepHeading
            number="02"
            title="Stay details"
            description="Choose check-in and check-out dates and the number of guests."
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
            <p className="rounded-lg bg-brand-50 px-3 py-2 text-xs font-medium text-brand-700">
              Stay duration: {stayLength} night{stayLength === 1 ? "" : "s"}
            </p>
          )}
        </section>

        <div className="border-t border-slate-100" />

        {/* Step 3: Available rooms */}
        <section className="space-y-3">
          <StepHeading
            number="03"
            title="Choose a room"
            description="Only rooms available for the selected dates and guest capacity are shown."
          />

          <ErrorBanner message={roomsError} />

          {roomsLoading ? (
            <div className="rounded-xl border border-slate-200 p-6">
              <Spinner label="Checking room availability..." />
            </div>
          ) : !datesValid || !rooms ? (
            <EmptyState message="Choose valid dates to see available rooms." />
          ) : rooms.length === 0 ? (
            <EmptyState message="No room is free for those dates and that many guests." />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {rooms.map((r) => {
                const selected = roomId === r.room_id;

                return (
                  <button
                    key={r.room_id}
                    type="button"
                    onClick={() => setRoomId(r.room_id)}
                    aria-pressed={selected}
                    className={`
                      rounded-xl border p-4 text-left transition-all duration-200
                      hover:-translate-y-0.5 hover:shadow-sm
                      ${
                        selected
                          ? "border-brand-500 bg-brand-50/70 ring-2 ring-brand-100"
                          : "border-slate-200 bg-white hover:border-slate-300"
                      }
                    `}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-slate-900">
                        Room {r.room_number}
                      </span>

                      {selected && (
                        <Badge tone="green">Selected</Badge>
                      )}
                    </div>

                    <p className="mt-2 text-lg font-bold tabular-nums text-brand-700">
                      {money(r.price_per_night)}
                      <span className="ml-1 text-[11px] font-medium text-slate-400">
                        / night
                      </span>
                    </p>

                    <p className="mt-2 text-xs text-slate-500">
                      {r.room_type} · Floor {r.floor} · Sleeps {r.capacity}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Special request */}
        <section className="border-t border-slate-100 pt-5">
          <Field label="Special request">
            <Textarea
              value={request}
              onChange={(e) => setRequest(e.target.value)}
              rows={2}
              placeholder="High floor, late arrival, extra pillows..."
            />
          </Field>
        </section>

        {/* Estimate — displayed using the selected room rate. */}
        {chosen && stayLength > 0 && (
          <div className="rounded-xl border border-brand-100 bg-brand-50/60 p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-brand-700">
              Booking estimate
            </p>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm text-slate-600">
                Room {chosen.room_number} · {stayLength} night
                {stayLength === 1 ? "" : "s"} × {money(chosen.price_per_night)}
              </span>

              <span className="text-base font-bold tabular-nums text-slate-900">
                {money(Number(chosen.price_per_night) * stayLength)}
              </span>
            </div>

            <p className="mt-2 text-xs leading-relaxed text-slate-500">
              Estimate before tax and extras. The final invoice is calculated by the server.
            </p>
          </div>
        )}

        <button type="submit" className="hidden" aria-hidden />
      </form>
    </Modal>
  );
}

function StepHeading({ number, title, description }) {
  return (
    <div className="flex items-start gap-3">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-50 text-xs font-bold text-brand-700">
        {number}
      </span>

      <div>
        <h3 className="text-sm font-bold text-slate-900">{title}</h3>
        <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
          {description}
        </p>
      </div>
    </div>
  );
}
