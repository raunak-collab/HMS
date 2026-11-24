/**
 * §31  Rooms.
 *
 * The important design decision here is what the UI does NOT offer.
 *
 * The status dropdown lists only the transitions the SERVER allows from the
 * room's current state - so Occupied and Reserved never appear, because those
 * are consequences of check-in and booking, not things a person asserts. A UI
 * that offers an option the server will refuse is a UI that teaches people the
 * system is broken.
 */
import { useState } from "react";
import { useResource, useMutation } from "../hooks/useResource.js";
import { useAuth } from "../context/useAuth.js";
import { money, STATUS_TONE } from "../lib/format.js";
import Spinner from "../components/Spinner.jsx";
import ErrorBanner from "../components/ErrorBanner.jsx";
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
} from "../components/ui.jsx";

import { motion } from "framer-motion";

/**
 * Mirrors MANUAL_TRANSITIONS in the server's lib/room-state.js.
 *
 * This is a convenience copy for the dropdown, NOT the rule. The server
 * refuses anything illegal regardless of what this file says - which is why
 * being out of date here is a cosmetic bug rather than a security one.
 */
const MANUAL_TRANSITIONS = {
  Available: ["Maintenance", "Cleaning"],
  Reserved: ["Maintenance"],
  Occupied: [],
  Cleaning: ["Available", "Maintenance"],
  Maintenance: ["Cleaning"],
};

const ROOM_TYPES = ["Standard", "Deluxe", "Suite"];

export default function Rooms() {
  const { role } = useAuth();
  const canManage = role === "Admin" || role === "Manager";
  const canSetStatus =
    canManage || role === "Receptionist" || role === "Housekeeping";

  const [filter, setFilter] = useState("");
  const rooms = useResource(`/rooms${filter ? `?status=${filter}` : ""}`);
  const stats = useResource("/rooms/stats");

  const [editing, setEditing] = useState(null); // room being created/edited
  const [statusFor, setStatusFor] = useState(null);

  function refresh() {
    rooms.reload();
    stats.reload();
  }

  const columns = [
    {
      key: "room_number",
      header: "Room",
      nowrap: true,
      render: (r) => (
        <span className="font-semibold text-slate-900">{r.room_number}</span>
      ),
    },
    { key: "floor", header: "Floor" },
    { key: "room_type", header: "Type" },
    { key: "capacity", header: "Sleeps", align: "right" },
    {
      key: "price_per_night",
      header: "Per night",
      align: "right",
      render: (r) => (
        <span className="font-medium text-slate-700">
          {money(r.price_per_night)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      nowrap: true,
      render: (r) => <Badge status={r.status} />,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      nowrap: true,
      render: (r) => (
        <div className="flex justify-end gap-1.5">
          {canSetStatus && MANUAL_TRANSITIONS[r.status]?.length > 0 && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setStatusFor(r)}
            >
              Status
            </Button>
          )}
          {canManage && (
            <Button size="sm" variant="ghost" onClick={() => setEditing(r)}>
              Edit
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-2xl border border-(--border) bg-(--surface) p-5 shadow-sm sm:p-6">
        <div
          className="pointer-events-none absolute -right-10 -top-16 h-44 w-44 rounded-full blur-3xl"
          style={{
            background: "var(--hotel-accent)",
            opacity: 0.16,
          }}
        />

        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div
              className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl ring-1"
              style={{
                backgroundColor: "color-mix(in srgb, var(--hotel-accent) 14%, var(--surface))",
                color: "var(--hotel-primary)",
                borderColor: "color-mix(in srgb, var(--hotel-accent) 28%, var(--border))",
              }}
            >
              <svg
                viewBox="0 0 24 24"
                className="h-6 w-6"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M3 21V8l9-5 9 5v13" />
                <path d="M3 10h18M7 21v-7h10v7" />
                <path d="M9 7h.01M15 7h.01" />
              </svg>
            </div>

            <div className="min-w-0">
              <PageHeader
                title="Rooms"
                subtitle="Manage room details, availability and housekeeping status."
              />
              <p className="mt-2 text-[11px] font-medium tracking-wide text-(--text-muted)">
                ROOM MANAGEMENT
              </p>
            </div>
          </div>

          {canManage && (
            <Button onClick={() => setEditing({})}>
              <span className="flex items-center gap-2">
                <span className="text-lg leading-none">+</span>
                Add room
              </span>
            </Button>
          )}
        </div>
      </div>


      {/* Room status overview */}
      {stats.data && (
        <motion.div
          initial="hidden"
          animate="visible"
          variants={{
            hidden: {},
            visible: {
              transition: {
                staggerChildren: 0.12,
                delayChildren: 0.2,
              },
            },
          }}
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6"
        >
          <motion.div
            variants={{
              hidden: { opacity: 0, y: 24 },
              visible: {
                opacity: 1,
                y: 0,
                transition: {
                  duration: 0.7,
                  ease: [0.22, 1, 0.36, 1],
                },
              },
            }}
          >
            <StatTile
              label="All rooms"
              value={stats.data.total}
              active={filter === ""}
              onClick={() => setFilter("")}
            />
          </motion.div>

          {["Available", "Reserved", "Occupied", "Cleaning", "Maintenance"].map(
            (s) => (
              <motion.div
                key={s}
                variants={{
                  hidden: { opacity: 0, y: 24 },
                  visible: {
                    opacity: 1,
                    y: 0,
                    transition: {
                      duration: 0.7,
                      ease: [0.22, 1, 0.36, 1],
                    },
                  },
                }}
              >
                <StatTile
                  label={s}
                  value={stats.data[s]}
                  tone={STATUS_TONE[s]}
                  active={filter === s}
                  onClick={() => setFilter(filter === s ? "" : s)}
                />
              </motion.div>
            ),
          )}
        </motion.div>
      )}


      <ErrorBanner message={rooms.error} onRetry={rooms.reload} />

      <Card
        title={
          <div className="flex min-w-0 items-center gap-3">
            <div
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl ring-1"
              style={{
                backgroundColor: "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
                color: "var(--hotel-primary)",
                borderColor: "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
              }}
            >
              <svg
                viewBox="0 0 24 24"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="3" y="4" width="18" height="16" rx="2" />
                <path d="M3 10h18M8 4v6M16 4v6M8 15h3M8 18h8" />
              </svg>
            </div>

            <div className="min-w-0">
              <h2 className="text-sm font-bold tracking-tight text-(--text-primary)">
                {filter ? `${filter} rooms` : "Room directory"}
              </h2>
              <p className="mt-0.5 text-[11px] font-normal text-(--text-secondary)">
                {filter
                  ? `Showing rooms with ${filter.toLowerCase()} status`
                  : "Manage and monitor all your hotel rooms"}
              </p>
            </div>
          </div>
        }
        className="hover:translate-y-0"
      >
        {rooms.loading ? (
          <div className="flex min-h-48 items-center justify-center">
            <Spinner label="Loading rooms..." />
          </div>
        ) : (
          <Table
            columns={columns}
            rows={rooms.data ?? []}
            keyOf={(r) => r.room_id}
            empty={
              filter ? `No rooms are ${filter.toLowerCase()}.` : "No rooms yet."
            }
          />
        )}
      </Card>

      {editing && (
        <RoomForm
          room={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}

      {statusFor && (
        <StatusForm
          room={statusFor}
          onClose={() => setStatusFor(null)}
          onSaved={() => {
            setStatusFor(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}

function StatTile({ label, value, tone = "slate", active, onClick }) {
  const tones = {
    green: {
      dot: "bg-emerald-500",
      iconBg: "bg-emerald-50",
      iconText: "text-emerald-600",
      ring: "ring-emerald-500/10",
    },
    amber: {
      dot: "bg-amber-500",
      iconBg: "bg-amber-50",
      iconText: "text-amber-600",
      ring: "ring-amber-500/10",
    },
    blue: {
      dot: "bg-blue-500",
      iconBg: "bg-blue-50",
      iconText: "text-blue-600",
      ring: "ring-blue-500/10",
    },
    violet: {
      dot: "bg-violet-500",
      iconBg: "bg-violet-50",
      iconText: "text-violet-600",
      ring: "ring-violet-500/10",
    },
    red: {
      dot: "bg-red-500",
      iconBg: "bg-red-50",
      iconText: "text-red-600",
      ring: "ring-red-500/10",
    },
    slate: {
      dot: "bg-accent-500",
      iconBg: "bg-accent-50",
      iconText: "text-accent-700",
      ring: "ring-accent-500/15",
    },
  };

  const style = tones[tone] || tones.slate;

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`
        group relative w-full min-w-0 overflow-hidden
        rounded-2xl border bg-(--surface)
        p-4 text-left
        transition-all duration-300 ease-out
        hover:-translate-y-1 hover:shadow-lg
        focus-visible:outline-none focus-visible:ring-2
        focus-visible:ring-brand-400 focus-visible:ring-offset-2
        ${active
          ? "border-accent-300 shadow-md ring-2 ring-accent-500/15"
          : "border-(--border) shadow-sm hover:border-accent-200"
        }
      `}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-semibold tracking-wide text-(--text-secondary)">
          {label}
        </span>

        <span
          className={`
            grid h-9 w-9 shrink-0 place-items-center
            rounded-xl ${style.iconBg} ${style.iconText}
            ring-1 ${style.ring}
            transition-transform duration-300
            group-hover:scale-105
          `}
        >
          <span className={`h-2.5 w-2.5 rounded-full ${style.dot}`} />
        </span>
      </div>

      <div className="mt-4 flex items-end justify-between gap-2">
        <p className="text-[28px] font-bold leading-none tracking-tight tabular-nums text-(--text-primary)">
          {value ?? 0}
        </p>

        <span
          className={`
            mb-0.5 text-[10px] font-bold uppercase tracking-wider
            ${active ? "text-accent-700" : "text-(--text-muted)"}
          `}
        >
          {active ? "Active filter" : "View rooms"}
        </span>
      </div>

      <div
        className={`
  absolute inset-x-0 bottom-0 h-0.75
  origin-left bg-accent-500
  transition-transform duration-300
  ${active ? "scale-x-100" : "scale-x-0 group-hover:scale-x-100"}
`}
      />
    </button>
  );
}

function RoomForm({ room, onClose, onSaved }) {
  const isNew = !room.room_id;
  const { run, busy, error } = useMutation();

  const [form, setForm] = useState({
    room_number: room.room_number ?? "",
    floor: room.floor ?? 1,
    room_type: room.room_type ?? "Standard",
    price_per_night: room.price_per_night ?? "",
    capacity: room.capacity ?? 2,
  });

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(event) {
    event.preventDefault();

    const body = {
      ...form,
      floor: Number(form.floor),
      capacity: Number(form.capacity),
    };

    const result = await run((api) =>
      isNew
        ? api.post("/rooms", body)
        : api.put(`/rooms/${room.room_id}`, body),
    );

    if (result.ok) onSaved();
  }

  return (
    <Modal
      open
      title={isNew ? "Add a room" : `Edit room ${room.room_number}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy}>
            {busy ? "Saving..." : "Save room"}
          </Button>
        </>
      }
    >

      <form onSubmit={submit} className="space-y-5">
        <ErrorBanner message={error} />

        {/* Form introduction */}
        <div className="flex items-start gap-3 rounded-xl border border-brand-100 bg-brand-50/60 p-4">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-(--surface) text-brand-600 shadow-sm ring-1 ring-brand-100">
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 21V8l9-5 9 5v13" />
              <path d="M3 10h18M7 21v-7h10v7" />
            </svg>
          </div>

          <div className="min-w-0">
            <p className="text-sm font-semibold text-(--text-primary)">
              {isNew ? "Room information" : "Update room details"}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-(--text-secondary)">
              {isNew
                ? "Add the room details to make it available in your hotel inventory."
                : "Update the room configuration and pricing details."}
            </p>
          </div>
        </div>

        {/* Room details */}
        <div>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-(--text-secondary)">
              Basic details
            </h3>
            <span className="text-[10px] font-medium text-(--text-muted)">
              * Required fields
            </span>
          </div>

          <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
            <Field label="Room number" required>
              <Input
                value={form.room_number}
                onChange={set("room_number")}
                required
                maxLength={10}
              />
            </Field>

            <Field label="Floor" required>
              <Input
                type="number"
                min="0"
                value={form.floor}
                onChange={set("floor")}
                required
              />
            </Field>

            <Field label="Type" required>
              <Select
                value={form.room_type}
                onChange={set("room_type")}
              >
                {ROOM_TYPES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </Select>
            </Field>

            <Field
              label="Sleeps"
              required
              hint="Maximum number of guests allowed in this room."
            >
              <Input
                type="number"
                min="1"
                max="20"
                value={form.capacity}
                onChange={set("capacity")}
                required
              />
            </Field>
          </div>
        </div>

        {/* Pricing */}
        <div className="rounded-xl border border-(--border) bg-(--surface-muted) p-4">
          <div className="mb-3 flex items-center gap-2">
            <div
              className="grid h-8 w-8 place-items-center rounded-lg"
              style={{
                backgroundColor: "color-mix(in srgb, var(--hotel-accent) 14%, var(--surface))",
                color: "var(--hotel-primary)",
              }}
            >
              <svg
                viewBox="0 0 24 24"
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
              </svg>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-(--text-primary)">
                Room pricing
              </h3>
              <p className="text-[11px] text-(--text-secondary)">
                Set the standard nightly rate.
              </p>
            </div>
          </div>

          <Field label="Price per night" required>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={form.price_per_night}
              onChange={set("price_per_night")}
              required
            />
          </Field>
        </div>

        <button type="submit" className="hidden" aria-hidden />
      </form>

    </Modal>
  );
}

function StatusForm({ room, onClose, onSaved }) {
  const options = MANUAL_TRANSITIONS[room.status] ?? [];
  const { run, busy, error } = useMutation();
  const [status, setStatus] = useState(options[0] ?? "");

  async function submit() {
    const result = await run((api) =>
      api.patch(`/rooms/${room.room_id}/status`, { status }),
    );

    if (result.ok) onSaved();
  }

  return (
    <Modal
      open
      title={`Room ${room.room_number}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy || !status}>
            {busy ? "Saving..." : `Set ${status}`}
          </Button>
        </>
      }
    >

      <div className="space-y-5">
        <ErrorBanner message={error} />

        {/* Room identity */}
        <div className="flex items-center gap-3 rounded-xl border border-(--border) bg-(--surface-muted) p-4">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 21V8l9-5 9 5v13" />
              <path d="M3 10h18M7 21v-7h10v7" />
            </svg>
          </div>

          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-(--text-muted)">
              Room number
            </p>
            <p className="mt-0.5 text-lg font-bold tracking-tight text-(--text-primary)">
              {room.room_number}
            </p>
          </div>

          <div className="ml-auto text-right">
            <p className="text-[10px] font-medium text-(--text-muted)">
              Current status
            </p>
            <div className="mt-1">
              <Badge status={room.status} />
            </div>
          </div>
        </div>

        {/* Status transition */}
        <div>
          <div className="mb-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-(--text-secondary)">
              Update room status
            </h3>
            <p className="mt-1 text-xs text-(--text-muted)">
              Select an allowed destination status for this room.
            </p>
          </div>

          <div className="rounded-xl border border-(--border) bg-(--surface) p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-(--text-muted)">
                  Current
                </p>
                <div className="rounded-lg bg-(--surface-muted) px-3 py-3">
                  <Badge status={room.status} />
                </div>
              </div>

              <div
                className="mt-5 grid h-8 w-8 shrink-0 place-items-center rounded-full"
                style={{
                  backgroundColor: "color-mix(in srgb, var(--hotel-accent) 15%, var(--surface))",
                  color: "var(--hotel-primary)",
                }}
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </div>

              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-accent-700">
                  New status
                </p>

                <div className="rounded-lg border border-accent-200 bg-accent-50/50 px-3 py-3">
                  <span className="text-sm font-semibold text-accent-800">
                    {status || "Select status"}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <Field
          label="Change to"
          hint="Only the moves a person is allowed to make are listed. Occupied and Reserved follow from check-in and booking."
        >
          <Select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            {options.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </Select>
        </Field>

        {status === "Available" && (
          <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-4">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-amber-100 text-amber-700">
              <svg
                viewBox="0 0 24 24"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 9v4M12 17h.01" />
                <path d="M10.3 3.9 2.7 17a2 2 0 0 0 1.7 3h15.2a2 2 0 0 0 1.7-3l-7.6-13.1a2 2 0 0 0-3.4 0Z" />
              </svg>
            </div>

            <div>
              <p className="text-sm font-semibold text-amber-900">
                Availability check
              </p>
              <p className="mt-1 text-xs leading-relaxed text-amber-800">
                The server will refuse this if a guest is still checked in, a fault
                is open, or a clean is outstanding.
              </p>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
