
/**
 * §26  Employees. Management only - these rows carry salaries.
 *
 * Staff are DEACTIVATED, not deleted: their housekeeping work stays
 * attributable, so "who cleaned room 101 on the 3rd" remains answerable a year
 * later. The server refuses the delete; the UI leads with the correct action.
 */
import { useState } from "react";
import { useResource, useMutation } from "../hooks/useResource.js";
import { date, money, today } from "../lib/format.js";
import Spinner from "../components/Spinner.jsx";
import ErrorBanner from "../components/ErrorBanner.jsx";
import {
  Badge,
  Button,
  Card,
  Field,
  Input,
  Modal,
  Select,
  Table,
} from "../components/ui.jsx";

import { Users, Plus } from "lucide-react";

const DEPARTMENTS = [
  "Housekeeping",
  "Reception",
  "Restaurant",
  "Maintenance",
  "Accounts",
  "Management",
];

export default function Employees() {
  const [department, setDepartment] = useState("");
  const staff = useResource(
    `/employees${department ? `?department=${department}` : ""}`,
  );


  const [editing, setEditing] = useState(null);

  const columns = [
    {
      key: "full_name",
      header: "Employee",
      nowrap: true,
      render: (e) => (
        <div className="flex items-center gap-3">
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-sm font-semibold"
            style={{
              backgroundColor: "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
              color: "var(--hotel-primary)",
              borderColor: "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
            }}
          >
            {e.full_name?.trim()?.charAt(0)?.toUpperCase() || "—"}
          </div>
          <div className="min-w-0">
            <p className="font-semibold text-(--text-primary)">
              {e.full_name}
            </p>
            <p className="text-xs text-(--text-secondary)">
              EMP-{String(e.display_employee_number).padStart(3, "0")}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: "department",
      header: "Department",
      render: (e) => (
        <span className="text-sm font-medium text-(--text-primary)">
          {e.department}
        </span>
      ),
    },
    {
      key: "role",
      header: "Role",
      render: (e) => (
        <span className="text-sm text-(--text-secondary)">
          {e.role}
        </span>
      ),
    },
    {
      key: "phone",
      header: "Phone",
      nowrap: true,
      render: (e) => (
        <span className="text-sm text-(--text-secondary)">
          {e.phone || "—"}
        </span>
      ),
    },
    {
      key: "joining_date",
      header: "Joined",
      nowrap: true,
      render: (e) => (
        <span className="text-sm text-(--text-secondary)">
          {date(e.joining_date)}
        </span>
      ),
    },
    {
      key: "salary",
      header: "Salary",
      align: "right",
      nowrap: true,
      render: (e) => (
        <span className="font-semibold tabular-nums text-(--text-primary)">
          {money(e.salary)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      nowrap: true,
      render: (e) => <Badge status={e.status} />,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      nowrap: true,
      render: (e) => (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => setEditing(e)}
        >
          Edit
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">

      <div className="relative overflow-hidden rounded-2xl border border-(--border) bg-(--surface) p-5 shadow-(--shadow-card) sm:p-6">
        <div
          className="pointer-events-none absolute -right-12 -top-16 h-48 w-48 rounded-full blur-3xl"
          style={{
            background: "var(--hotel-accent)",
            opacity: 0.16,
          }}
        />

        <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
          <div className="flex items-start gap-4">
            <div
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border"
              style={{
                backgroundColor: "color-mix(in srgb, var(--hotel-accent) 14%, var(--surface))",
                color: "var(--hotel-primary)",
                borderColor: "color-mix(in srgb, var(--hotel-accent) 28%, var(--border))",
              }}
            >
              <Users size={23} strokeWidth={1.8} />
            </div>

            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-(--hotel-primary)">
                Team & Workforce
              </p>

              <h1 className="mt-1 text-2xl font-bold tracking-tight text-(--text-primary)">
                Employees
              </h1>

              <p className="mt-1 max-w-xl text-sm leading-6 text-(--text-secondary)">
                Manage your staff, departments, roles, and employment details.
              </p>
            </div>
          </div>

          <Button onClick={() => setEditing({})}>
            <span className="flex items-center gap-2">
              <Plus className="h-4 w-4" />
              Add employee
            </span>
          </Button>
        </div>
      </div>


      <Card
        title="Staff directory"
        actions={
          <div className="w-full sm:w-52">
            <Select
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="w-full"
              aria-label="Filter employees by department"
            >
              <option value="">Every department</option>
              {DEPARTMENTS.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </Select>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-(--text-secondary)">
              {department
                ? `Employees in ${department}`
                : "All employees across departments"}
            </p>

            {department && (
              <button
                type="button"
                onClick={() => setDepartment("")}
                className="text-xs font-semibold text-(--hotel-primary) transition-opacity hover:opacity-75"
              >
                Clear filter
              </button>
            )}
          </div>

          <ErrorBanner
            message={staff.error}
            onRetry={staff.reload}
          />

          {staff.loading ? (
            <Spinner label="Loading employees..." />
          ) : (
            <Table
              columns={columns}
              rows={staff.data ?? []}
              keyOf={(e) => e.employee_id}
              empty={
                department
                  ? `Nobody in ${department}.`
                  : "No employees yet."
              }
            />
          )}
        </div>
      </Card>

      {editing && (
        <EmployeeForm
          employee={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            staff.reload();
          }}
        />
      )}
    </div>
  );
}

function EmployeeForm({ employee, onClose, onSaved }) {
  const isNew = !employee.employee_id;
  const { run, busy, error } = useMutation();

  const [form, setForm] = useState({
    full_name: employee.full_name ?? "",
    phone: employee.phone ?? "",
    department: employee.department ?? DEPARTMENTS[0],
    role: employee.role ?? "",
    joining_date: (employee.joining_date ?? today()).slice(0, 10),
    salary: employee.salary ?? "",
    status: employee.status ?? "Active",
  });

  const set = (key) => (e) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(event) {
    event?.preventDefault();

    const body = { ...form };
    if (body.salary === "") delete body.salary;

    const result = await run((api) =>
      isNew
        ? api.post("/employees", body)
        : api.put(`/employees/${employee.employee_id}`, body),
    );

    if (result.ok) onSaved();
  }

  return (
    <Modal
      open
      title={isNew ? "Add an employee" : `Edit ${form.full_name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>

          <Button onClick={submit} disabled={busy}>
            {busy ? "Saving..." : "Save employee"}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-5">
        <ErrorBanner message={error} />

        {/* Employee details */}
        <div
  className="rounded-xl border p-4"
  style={{
    borderColor: "var(--border)",
    backgroundColor: "var(--surface-muted)",
  }}
>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-100 text-brand-700">
              <svg
                className="h-5 w-5"
                viewBox="0 0 20 20"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M10 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM4 17a6 6 0 0 1 12 0"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>

            <div>
              <p className="text-sm font-semibold text-(--text-primary)">
                Employee information
              </p>
              <p className="mt-0.5 text-xs text-(--text-secondary)">
                Basic details and department assignment
              </p>
            </div>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" required>
            <Input
              value={form.full_name}
              onChange={set("full_name")}
              required
              maxLength={100}
              placeholder="Enter full name"
            />
          </Field>

          <Field label="Phone" required>
            <Input
              value={form.phone}
              onChange={set("phone")}
              required
              placeholder="Enter phone number"
            />
          </Field>

          <Field label="Department" required>
            <Select
              value={form.department}
              onChange={set("department")}
              required
            >
              {DEPARTMENTS.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </Select>
          </Field>

          <Field
            label="Role"
            required
            hint="Cleaner, Front Desk, Chef..."
          >
            <Input
              value={form.role}
              onChange={set("role")}
              required
              maxLength={50}
              placeholder="Enter job role"
            />
          </Field>

          <Field label="Joining date" required>
            <Input
              type="date"
              value={form.joining_date}
              onChange={set("joining_date")}
              required
            />
          </Field>

          <Field
            label="Salary"
            hint="Leave blank if not applicable."
          >
            <Input
              type="number"
              min="0"
              step="0.01"
              value={form.salary}
              onChange={set("salary")}
              placeholder="Enter salary"
            />
          </Field>

          {!isNew && (
            <div className="sm:col-span-2">
              <Field
                label="Employment status"
                hint="Staff who leave are set Inactive, never deleted - their work stays attributable."
              >
                <Select
                  value={form.status}
                  onChange={set("status")}
                >
                  <option>Active</option>
                  <option>Inactive</option>
                </Select>
              </Field>
            </div>
          )}
        </div>

        {/* Deactivation information */}
        {!isNew && (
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
                Employees should not be deleted. Set their status to
                Inactive when they leave. Their previous work records
                will remain available.
              </p>
            </div>
          </div>
        )}

        <button
          type="submit"
          className="hidden"
          aria-hidden
        />
      </form>
    </Modal>
  );
}
