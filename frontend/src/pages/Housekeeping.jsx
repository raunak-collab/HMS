
/**
 * §32  Housekeeping.
 *
 * This is the screen that closes the room lifecycle. Completing a task is the
 * only route from Cleaning back to Available, so the server reports what
 * actually happened to the room (`room_outcome`) and this screen shows it -
 * "cleaned, but still held because a guest is checked in" is information the
 * cleaner needs, not an error to swallow.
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
  Select,
  Table,
  Textarea,
} from "../components/ui.jsx";
import { Sparkles, Plus, ClipboardList } from "lucide-react";


const NEXT = {
  Pending: ["InProgress", "Completed"],
  InProgress: ["Completed"],
  Completed: [],
};

export default function Housekeeping() {
  const { role } = useAuth();
  const canWork = ["Admin", "Manager", "Housekeeping"].includes(role);
  const canCreate = canWork || role === "Receptionist";

  const [status, setStatus] = useState("");
  const tasks = useResource(
    `/housekeeping${status ? `?status=${status}` : ""}`,
  );
  const staff = useResource("/employees?department=Housekeeping", {
    // Only a manager may read staff records; ask only if we are allowed.
    enabled: ["Admin", "Manager"].includes(role),
  });

  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState("");

  const columns = [
    {
      key: "room_number",
      header: "Room",
      nowrap: true,
      render: (t) => (
        <span className="block min-w-0">
          <span className="font-semibold text-slate-900">
            {t.room_number}
          </span>
          <span className="mt-0.5 block text-xs text-slate-500">
            Floor {t.floor}
          </span>
        </span>
      ),
    },
    {
      key: "status",
      header: "Task",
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
      key: "employee_name",
      header: "Assigned to",
      render: (t) => (
        <span className={t.employee_name ? "text-slate-700" : "text-slate-400"}>
          {t.employee_name || "Unassigned"}
        </span>
      ),
    },
    {
      key: "start_time",
      header: "Started",
      nowrap: true,
      render: (t) => (
        <span className="text-sm text-slate-600">
          {dateTime(t.start_time)}
        </span>
      ),
    },
    {
      key: "end_time",
      header: "Finished",
      nowrap: true,
      render: (t) => (
        <span className="text-sm text-slate-600">
          {dateTime(t.end_time)}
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
        canWork && NEXT[t.status]?.length > 0 ? (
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

      <div className="relative overflow-hidden rounded-2xl border border-(--border) bg-(--surface) p-5 shadow-(--shadow-card) transition-shadow duration-300 sm:p-6 motion-reduce:transition-none">
        <div
          className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full blur-3xl"
          style={{ background: "var(--hotel-accent)", opacity: 0.16 }}
        />

        <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
          <div className="flex items-start gap-4">
            <div
              className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border ring-1"
              style={{
                backgroundColor: "color-mix(in srgb, var(--hotel-accent) 14%, var(--surface))",
                color: "var(--hotel-primary)",
                borderColor: "color-mix(in srgb, var(--hotel-accent) 28%, var(--border))",
              }}
            >
              <Sparkles size={22} strokeWidth={1.8} />
            </div>

            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-brand-700">
                Operations
              </p>

              <h1 className="mt-1 text-2xl font-bold tracking-tight text-(--text-primary) sm:text-3xl">
                Housekeeping
              </h1>

              <p className="mt-1 max-w-xl text-sm leading-6 text-(--text-secondary)">
                Manage cleaning tasks, staff assignments and room readiness.
              </p>
            </div>
          </div>

          {canCreate && (
            <Button
              onClick={() => setCreating(true)}
              className="w-full sm:w-auto"
            >
              <span className="flex items-center justify-center gap-2">
                <Plus size={16} />
                New task
              </span>
            </Button>
          )}
        </div>
      </div>


      {/* Show the server-reported room outcome after a task is updated. */}
      {notice && (
        <div
          className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 shadow-sm"
          role="status"
          aria-live="polite"
        >
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 font-bold text-emerald-700">
            ✓
          </span>
          <p className="min-w-0 flex-1 leading-6">{notice}</p>
          <button
            type="button"
            onClick={() => setNotice("")}
            className="shrink-0 rounded-md px-2 py-1 text-emerald-700 transition hover:bg-emerald-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            aria-label="Dismiss notification"
          >
            ×
          </button>
        </div>
      )}

      <Card
        title="Housekeeping tasks"
        actions={
          <div className="w-full sm:w-48">
            <Select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="w-full"
              aria-label="Filter tasks by status"
            >
              <option value="">Every status</option>
              <option>Pending</option>
              <option>InProgress</option>
              <option>Completed</option>
            </Select>
          </div>
        }
      >
        <div className="space-y-4">
          <ErrorBanner message={tasks.error} onRetry={tasks.reload} />

          {tasks.loading ? (
            <div className="flex min-h-48 items-center justify-center">
              <Spinner label="Loading housekeeping tasks..." />
            </div>
          ) : (
            <Table
              columns={columns}
              rows={tasks.data ?? []}
              keyOf={(t) => t.housekeeping_id}
              empty={
                status
                  ? `No ${status} tasks found.`
                  : "Nothing to clean right now."
              }
            />
          )}
        </div>
      </Card>

      {creating && (
        <TaskForm
          employees={staff.data ?? []}
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            tasks.reload();
          }}
        />
      )}

      {editing && (
        <UpdateForm
          task={editing}
          employees={staff.data ?? []}
          onClose={() => setEditing(null)}
          onSaved={(outcome) => {
            setEditing(null);
            setNotice(outcome || "");
            tasks.reload();
          }}
        />
      )}
    </div>
  );
}

function TaskForm({ employees, onClose, onSaved }) {
  const rooms = useResource("/rooms");
  const { run, busy, error } = useMutation();
  const [form, setForm] = useState({
    room_id: "",
    employee_id: "",
    remarks: "",
  });

  const set = (key) => (e) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(event) {
    event?.preventDefault();

    const result = await run((api) =>
      api.post("/housekeeping", {
        room_id: Number(form.room_id),
        employee_id: form.employee_id
          ? Number(form.employee_id)
          : undefined,
        remarks: form.remarks || undefined,
      }),
    );

    if (result.ok) onSaved();
  }

  return (

    <Modal
      open
      title="New housekeeping task"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>

          <Button
            onClick={submit}
            disabled={busy || !form.room_id}
          >
            {busy ? "Creating..." : "Create task"}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-5">
        <ErrorBanner message={error} />

        {/* Information banner */}
        <div className="flex items-start gap-3 rounded-xl border border-(--border) bg-(--surface-muted) p-4">
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border"
            style={{
              backgroundColor: "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
              color: "var(--hotel-primary)",
              borderColor: "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
            }}
          >
            <ClipboardList size={18} />
          </div>

          <div>
            <p className="text-sm font-semibold text-(--text-primary)">
              Task details
            </p>
            <p className="mt-1 text-xs leading-5 text-(--text-secondary)">
              Select a room and optionally assign a housekeeping employee.
            </p>
          </div>
        </div>

        {/* Room selection */}
        <Field label="Room" required>
          <Select
            value={form.room_id}
            onChange={set("room_id")}
            required
            className="w-full"
          >
            <option value="">Choose a room...</option>
            {(rooms.data ?? []).map((r) => (
              <option key={r.room_id} value={r.room_id}>
                {r.room_number} — {r.status}
              </option>
            ))}
          </Select>
        </Field>

        {/* Employee assignment */}
        <Field
          label="Assign to"
          hint="Optional — a task can be picked up later."
        >
          <Select
            value={form.employee_id}
            onChange={set("employee_id")}
            className="w-full"
          >
            <option value="">Unassigned</option>
            {employees.map((e) => (
              <option key={e.employee_id} value={e.employee_id}>
                {e.full_name}
              </option>
            ))}
          </Select>
        </Field>

        {/* Notes */}
        <Field label="Cleaning instructions">
          <Textarea
            value={form.remarks}
            onChange={set("remarks")}
            rows={3}
            placeholder="Add any cleaning instructions or notes..."
          />
        </Field>

        <button
          type="submit"
          className="hidden"
          aria-hidden="true"
        />
      </form>
    </Modal>

  );
}

function UpdateForm({ task, employees, onClose, onSaved }) {
  const options = NEXT[task.status] ?? [];
  const { run, busy, error } = useMutation();

  const [form, setForm] = useState({
    status: options[0] ?? task.status,
    employee_id: task.employee_id ?? "",
    remarks: task.remarks ?? "",
  });

  const set = (key) => (e) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  /**
   * The staff list is only readable by Admin/Manager. Without this, a
   * Housekeeping user opening an ASSIGNED task saw "Unassigned" in the
   * dropdown (the value had no matching option) - the screen and the data
   * disagreed about the one thing this rule is about.
   */
  const assignees =
    task.employee_id &&
      !employees.some((e) => e.employee_id === task.employee_id)
      ? [
        {
          employee_id: task.employee_id,
          full_name:
            task.employee_name || `Employee #${task.employee_id}`,
        },
        ...employees,
      ]
      : employees;

  // Moving to InProgress or Completed needs someone assigned - matches the
  // server's own guard, so the desk finds out from a disabled button, not a
  // rejected request.
  const needsAssignee =
    (form.status === "InProgress" || form.status === "Completed") &&
    String(form.employee_id) === "";

  async function submit() {
    const body = {
      status: form.status,
      remarks: form.remarks || null,
    };

    if (form.employee_id !== "") {
      body.employee_id = Number(form.employee_id);
    }

    const result = await run((api) =>
      api.put(`/housekeeping/${task.housekeeping_id}`, body),
    );

    // The server tells us what happened to the ROOM, which is not always what
    // you would assume from the task alone.
    if (result.ok) onSaved(result.data?.room_outcome);
  }

  return (
    <Modal
      open
      title={`Room ${task.room_number}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={submit}
            disabled={busy || needsAssignee}
            title={
              needsAssignee
                ? "Assign an employee first"
                : undefined
            }
          >
            {busy ? "Saving..." : "Save changes"}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <ErrorBanner message={error} />

        <div
          className="rounded-xl border p-4"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--surface-muted)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-slate-800">
                Room {task.room_number}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Update task progress and assignment.
              </p>
            </div>
            <Badge status={task.status} />
          </div>
        </div>

        <Field label="Task status" required>
          <Select
            value={form.status}
            onChange={set("status")}
            className="w-full"
          >
            {options.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </Select>
        </Field>

        <Field
          label="Assigned to"
          required={form.status !== "Pending"}
          hint={
            needsAssignee
              ? "Required before this task can move forward."
              : undefined
          }
        >
          <Select
            value={form.employee_id}
            onChange={set("employee_id")}
            aria-label="Assigned to"
            className="w-full"
          >
            <option value="">Unassigned</option>
            {assignees.map((e) => (
              <option key={e.employee_id} value={e.employee_id}>
                {e.full_name}
              </option>
            ))}
          </Select>
        </Field>

        {needsAssignee && (
          <p
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm leading-6 text-red-800"
            role="alert"
          >
            Assign someone before marking this task {form.status}. An
            unassigned task can only stay Pending.
          </p>
        )}

        <Field label="Notes">
          <Textarea
            value={form.remarks}
            onChange={set("remarks")}
            rows={3}
            placeholder="Add cleaning notes..."
          />
        </Field>

        {form.status === "Completed" && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
            <p className="text-sm font-semibold text-amber-900">
              Room availability notice
            </p>
            <p className="mt-1 text-xs leading-5 text-amber-800">
              Completing this puts the room back on sale - unless a guest
              is still checked in, a fault is open, or another clean is
              outstanding. The server will say which.
            </p>
          </div>
        )}
      </div>
    </Modal>
  );
}
