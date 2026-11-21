
/**
 * §34  Maintenance.
 *
 * ANY member of staff can report a fault - a waiter who notices a broken lamp
 * should not have to find a manager - but only maintenance and management
 * close one, because closing it is what puts the room back on sale.
 *
 * The room's current status is shown next to every ticket, so the connection
 * between "this is broken" and "this room is out of service" is visible rather
 * than implied.
 */
import { useState } from "react";
import { useResource, useMutation } from "../hooks/useResource.js";
import { useAuth } from "../context/useAuth.js";
import { dateTime } from "../lib/format.js";
import Spinner from "../components/Spinner.jsx";
import ErrorBanner from "../components/ErrorBanner.jsx";
import {
  Badge,
  Button,
  Card,
  Field,
  Modal,
  PageHeader,
  Select,
  Table,
  Textarea,
} from "../components/ui.jsx";

const NEXT = {
  Open: ["InProgress", "Resolved"],
  InProgress: ["Resolved"],
  Resolved: [],
};

export default function Maintenance() {
  const { role } = useAuth();
  const canClose = ["Admin", "Manager", "Housekeeping"].includes(role);

  const [status, setStatus] = useState("");
  const tickets = useResource(
    `/maintenance${status ? `?status=${status}` : ""}`,
  );

  const [reporting, setReporting] = useState(false);
  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState("");

  const columns = [
    {
      key: "room_number",
      header: "Room",
      nowrap: true,
      render: (t) => (
        <span className="font-semibold text-slate-900">
          {t.room_number}
        </span>
      ),
    },
    {
      key: "problem",
      header: "Problem",
      render: (t) => (
        <span className="font-medium text-slate-700">
          {t.problem}
        </span>
      ),
    },
    {
      key: "status",
      header: "Ticket",
      nowrap: true,
      render: (t) => <Badge status={t.status} />,
    },
    {
      key: "room_status",
      header: "Room now",
      nowrap: true,
      render: (t) => <Badge status={t.room_status} />,
    },
    {
      key: "reported_date",
      header: "Reported",
      nowrap: true,
      render: (t) => (
        <span className="text-sm text-slate-600">
          {dateTime(t.reported_date)}
        </span>
      ),
    },
    {
      key: "resolved_date",
      header: "Resolved",
      nowrap: true,
      render: (t) => (
        <span className="text-sm text-slate-600">
          {dateTime(t.resolved_date)}
        </span>
      ),
    },
    {
      key: "remarks",
      header: "Notes",
      render: (t) => (
        <span className="text-sm text-slate-600">
          {t.remarks || "—"}
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      nowrap: true,
      render: (t) =>
        canClose && NEXT[t.status]?.length > 0 ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setEditing(t)}
          >
            Update
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Maintenance"
        subtitle="Report faults, track repairs, and monitor their impact on room availability."
      >
        <Button onClick={() => setReporting(true)}>
          <span className="flex items-center gap-2">
            <svg
              className="h-4 w-4"
              viewBox="0 0 20 20"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M10 4v12M4 10h12"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
            Report a fault
          </span>
        </Button>
      </PageHeader>

      {/* Success notice */}
      {notice && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 shadow-sm"
        >
          <svg
            className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="m4 10 4 4 8-8"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>

          <span className="min-w-0 flex-1">{notice}</span>

          <button
            type="button"
            onClick={() => setNotice("")}
            className="rounded-md p-1 text-emerald-700 transition hover:bg-emerald-100"
            aria-label="Dismiss notification"
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 20 20"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="m5 5 10 10M15 5 5 15"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      )}

      {/* Maintenance tickets */}
      <Card
        title="Tickets"
        actions={
          <div className="w-full sm:w-44">
            <Select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="w-full"
              aria-label="Filter tickets by status"
            >
              <option value="">Every status</option>
              <option>Open</option>
              <option>InProgress</option>
              <option>Resolved</option>
            </Select>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-slate-500">
              {status
                ? `Showing ${status.toLowerCase()} tickets`
                : "All reported maintenance issues"}
            </p>

            {status && (
              <button
                type="button"
                onClick={() => setStatus("")}
                className="text-xs font-semibold text-brand-600 transition hover:text-brand-700"
              >
                Clear filter
              </button>
            )}
          </div>

          <ErrorBanner
            message={tickets.error}
            onRetry={tickets.reload}
          />

          {tickets.loading ? (
            <Spinner label="Loading maintenance tickets..." />
          ) : (
            <Table
              columns={columns}
              rows={tickets.data ?? []}
              keyOf={(t) => t.maintenance_id}
              empty={
                status
                  ? `No ${status} tickets found.`
                  : "No maintenance issues have been reported."
              }
            />
          )}
        </div>
      </Card>

      {/* Report a new fault */}
      {reporting && (
        <ReportForm
          onClose={() => setReporting(false)}
          onSaved={() => {
            setReporting(false);
            tickets.reload();
            setNotice(
              "Fault reported. The room has been taken out of service.",
            );
          }}
        />
      )}

      {/* Update an existing ticket */}
      {editing && (
        <UpdateForm
          ticket={editing}
          onClose={() => setEditing(null)}
          onSaved={(outcome) => {
            setEditing(null);
            setNotice(outcome || "");
            tickets.reload();
          }}
        />
      )}
    </div>
  );
}

function ReportForm({ onClose, onSaved }) {
  const rooms = useResource("/rooms");
  const { run, busy, error } = useMutation();

  const [form, setForm] = useState({
    room_id: "",
    problem: "",
    remarks: "",
  });

  const set = (key) => (e) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(event) {
    event?.preventDefault();

    const result = await run((api) =>
      api.post("/maintenance", {
        room_id: Number(form.room_id),
        problem: form.problem,
        remarks: form.remarks || undefined,
      }),
    );

    if (result.ok) onSaved();
  }

  return (
    <Modal
      open
      title="Report a fault"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>

          <Button
            onClick={submit}
            disabled={busy || !form.room_id || !form.problem.trim()}
          >
            {busy ? "Reporting..." : "Report fault"}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-5">
        <ErrorBanner message={error} />

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
              <svg
                className="h-5 w-5"
                viewBox="0 0 20 20"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M10 6v4m0 3h.01M8.3 3.8 2.7 14a1.5 1.5 0 0 0 1.3 2.2h12a1.5 1.5 0 0 0 1.3-2.2L11.7 3.8a2 2 0 0 0-3.4 0Z"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>

            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-800">
                Report a room issue
              </p>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                Select the affected room and describe the problem clearly so
                the maintenance team can investigate it.
              </p>
            </div>
          </div>
        </div>

        <Field label="Room" required>
          <Select
            value={form.room_id}
            onChange={set("room_id")}
            required
            placeholder="Choose a room..."
          >
            <option value="">Choose a room...</option>

            {(rooms.data ?? []).map((r) => (
              <option key={r.room_id} value={r.room_id}>
                {r.room_number} — {r.status}
              </option>
            ))}
          </Select>

          <ErrorBanner
            message={rooms.error}
            onRetry={rooms.reload}
          />
        </Field>

        <Field label="What is wrong?" required>
          <Textarea
            value={form.problem}
            onChange={set("problem")}
            required
            rows={3}
            maxLength={500}
            placeholder="AC not cooling, tap leaking, TV remote missing..."
          />
          <p className="mt-1 text-right text-xs text-slate-400">
            {form.problem.length}/500
          </p>
        </Field>

        <Field
          label="Additional notes"
          hint="Optional details that may help the maintenance team."
        >
          <Textarea
            value={form.remarks}
            onChange={set("remarks")}
            rows={2}
            placeholder="Add any additional information..."
          />
        </Field>

        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5">
          <div className="flex items-start gap-2.5">
            <svg
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
              viewBox="0 0 20 20"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M10 6v4m0 3h.01M8.3 3.8 2.7 14a1.5 1.5 0 0 0 1.3 2.2h12a1.5 1.5 0 0 0 1.3-2.2L11.7 3.8a2 2 0 0 0-3.4 0Z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>

            <p className="text-xs leading-5 text-amber-800">
              Reporting a fault takes the room out of service straight away
              - unless a guest is currently in it, in which case it is held
              until they leave.
            </p>
          </div>
        </div>

        <button
          type="submit"
          className="hidden"
          aria-hidden
        />
      </form>
    </Modal>
  );
}

function UpdateForm({ ticket, onClose, onSaved }) {
  const options = NEXT[ticket.status] ?? [];
  const { run, busy, error } = useMutation();

  const [form, setForm] = useState({
    status: options[0] ?? ticket.status,
    remarks: ticket.remarks ?? "",
  });

  async function submit() {
    const result = await run((api) =>
      api.put(`/maintenance/${ticket.maintenance_id}`, {
        status: form.status,
        remarks: form.remarks || null,
      }),
    );

    if (result.ok) onSaved(result.data?.room_outcome);
  }

  return (
    <Modal
      open
      title={`Room ${ticket.room_number}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>

          <Button
            onClick={submit}
            disabled={busy}
          >
            {busy ? "Saving..." : "Save changes"}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <ErrorBanner message={error} />

        {/* Current ticket details */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Reported problem
              </p>
              <p className="mt-1 text-sm font-semibold text-slate-800">
                {ticket.problem}
              </p>
            </div>

            <Badge status={ticket.status} />
          </div>

          <div className="mt-3 border-t border-slate-200 pt-3">
            <p className="text-xs text-slate-500">
              Current room status
            </p>
            <div className="mt-1">
              <Badge status={ticket.room_status} />
            </div>
          </div>
        </div>

        <Field label="Ticket status" required>
          <Select
            value={form.status}
            onChange={(e) =>
              setForm((f) => ({ ...f, status: e.target.value }))
            }
            required
          >
            {options.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </Select>
        </Field>

        <Field
          label="Resolution notes"
          hint="What was done - useful the next time this room misbehaves."
        >
          <Textarea
            value={form.remarks}
            rows={3}
            onChange={(e) =>
              setForm((f) => ({ ...f, remarks: e.target.value }))
            }
            placeholder="Describe the repair or work completed..."
          />
        </Field>

        {form.status === "Resolved" && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5">
            <div className="flex items-start gap-2.5">
              <svg
                className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                viewBox="0 0 20 20"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M10 6v4m0 3h.01M8.3 3.8 2.7 14a1.5 1.5 0 0 0 1.3 2.2h12a1.5 1.5 0 0 0 1.3-2.2L11.7 3.8a2 2 0 0 0-3.4 0Z"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>

              <p className="text-xs leading-5 text-amber-800">
                Resolving sends the room for cleaning, not straight back on
                sale - a room that has been worked in needs a clean first.
              </p>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
