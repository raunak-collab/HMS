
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
  Badge, Button, Card, Detail, Field, Input, Modal, PageHeader, Select, Table,
} from "../components/ui.jsx";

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
  const canSetStatus = canManage || role === "Receptionist" || role === "Housekeeping";

  const [filter, setFilter] = useState("");
  const rooms = useResource(`/rooms${filter ? `?status=${filter}` : ""}`);
  const stats = useResource("/rooms/stats");

  const [editing, setEditing] = useState(null);   // room being created/edited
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
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setEditing(r)}
            >
              Edit
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Rooms"
        subtitle="Manage room details, availability and housekeeping status."
      >
        {canManage && (
          <Button onClick={() => setEditing({})}>
            <span className="flex items-center gap-2">
              <span className="text-lg leading-none">+</span>
              Add room
            </span>
          </Button>
        )}
      </PageHeader>

      {/* Room status overview */}
      {stats.data && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          <StatTile
            label="All rooms"
            value={stats.data.total}
            active={filter === ""}
            onClick={() => setFilter("")}
          />
          {["Available", "Reserved", "Occupied", "Cleaning", "Maintenance"].map((s) => (
            <StatTile
              key={s}
              label={s}
              value={stats.data[s]}
              tone={STATUS_TONE[s]}
              active={filter === s}
              onClick={() => setFilter(filter === s ? "" : s)}
            />
          ))}
        </div>
      )}

      <ErrorBanner message={rooms.error} onRetry={rooms.reload} />

      <Card title={filter ? `${filter} rooms` : "All rooms"}>
        {rooms.loading ? (
          <div className="flex min-h-48 items-center justify-center">
            <Spinner label="Loading rooms..." />
          </div>
        ) : (
          <Table
            columns={columns}
            rows={rooms.data ?? []}
            keyOf={(r) => r.room_id}
            empty={filter ? `No rooms are ${filter.toLowerCase()}.` : "No rooms yet."}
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
    green: "border-emerald-200 bg-emerald-50/70 text-emerald-800",
    amber: "border-amber-200 bg-amber-50/70 text-amber-800",
    blue: "border-blue-200 bg-blue-50/70 text-blue-800",
    violet: "border-violet-200 bg-violet-50/70 text-violet-800",
    red: "border-red-200 bg-red-50/70 text-red-800",
    slate: "border-slate-200 bg-white text-slate-800",
  };

  return (
    <button
      type="button"
      onClick={onClick}
      className={`
        rounded-xl border p-4 text-left
        transition-all duration-200
        hover:-translate-y-0.5 hover:shadow-sm
        focus:outline-none focus:ring-2 focus:ring-brand-400 focus:ring-offset-2
        ${tones[tone]}
        ${active ? "ring-2 ring-brand-400 ring-offset-1 shadow-sm" : ""}
      `}
    >
      <p className="text-2xl font-semibold tracking-tight tabular-nums">
        {value ?? 0}
      </p>
      <p className="mt-1 text-xs font-medium opacity-80">{label}</p>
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

  const set = (key) => (e) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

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
        : api.put(`/rooms/${room.room_id}`, body)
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

        <div className="grid gap-4 sm:grid-cols-2">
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
            <Select value={form.room_type} onChange={set("room_type")}>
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
      api.patch(`/rooms/${room.room_id}/status`, { status })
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

        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          <Detail label="Current status">
            <Badge status={room.status} />
          </Detail>
        </div>

        <Field
          label="Change to"
          hint="Only the moves a person is allowed to make are listed. Occupied and Reserved follow from check-in and booking."
        >
          <Select value={status} onChange={(e) => setStatus(e.target.value)}>
            {options.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </Select>
        </Field>

        {status === "Available" && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-800">
            The server will refuse this if a guest is still checked in, a fault
            is open, or a clean is outstanding.
          </p>
        )}
      </div>
    </Modal>
  );
}
