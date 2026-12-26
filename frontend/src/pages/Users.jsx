
/**
 * §26  User accounts.
 *
 * Managers can SEE accounts; only an Admin can change a role or disable one.
 * That split is enforced by the server - this screen simply does not offer the
 * buttons, so nobody discovers the rule by being refused.
 *
 * Two guards worth knowing about, both server-side: you cannot change your own
 * role, and the last active Admin cannot be demoted or disabled. Otherwise a
 * single click could leave a hotel with nobody able to administer it.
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
  Input,
  Modal,
  Select,
  Table,
} from "../components/ui.jsx";

import { ShieldCheck, Plus, Mail, ShieldAlert } from "lucide-react";

const ROLES = [
  "Admin",
  "Manager",
  "Receptionist",
  "Housekeeping",
  "Restaurant",
  "Accountant",
];

export default function Users() {
  const { user, role } = useAuth();
  const isAdmin = role === "Admin";

  const users = useResource("/auth/users");

  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);

  const columns = [
    {
      key: "full_name",
      header: "Name",
      nowrap: true,
      render: (u) => (
        <span className="flex items-center gap-2">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-sm font-semibold"
            style={{
              backgroundColor: "color-mix(in srgb, var(--hotel-accent) 13%, var(--surface))",
              color: "var(--hotel-primary)",
              borderColor: "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
            }}
          >
            {u.full_name?.charAt(0)?.toUpperCase() || "U"}
          </span>

          <span className="min-w-0">
            <span className="block font-medium text-(--text-primary)">
              {u.full_name}
            </span>

            {u.user_id === user.user_id && (
              <span className="mt-0.5 block text-xs text-(--text-secondary)">
                Your account
              </span>
            )}
          </span>
        </span>
      ),
    },
    {
      key: "email",
      header: "Email",
      nowrap: true,
      render: (u) => (
        <span className="text-(--text-secondary)">{u.email}</span>
      ),
    },
    {
      key: "role",
      header: "Role",
      render: (u) => <Badge tone="blue">{u.role}</Badge>,
    },
    {
      key: "status",
      header: "Status",
      render: (u) => <Badge status={u.status} />,
    },
    {
      key: "last_login_at",
      header: "Last signed in",
      nowrap: true,
      render: (u) => (
        <span className="text-sm text-(--text-secondary)">
          {dateTime(u.last_login_at)}
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      nowrap: true,
      render: (u) =>
        isAdmin ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setEditing(u)}
          >
            Edit
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">

      <div className="relative overflow-hidden rounded-2xl border border-(--border) bg-(--surface) p-5 shadow-(--shadow-card) sm:p-6">
        <div
          className="pointer-events-none absolute -right-12 -top-16 h-48 w-48 rounded-full blur-3xl"
          style={{ background: "var(--hotel-accent)", opacity: 0.16 }}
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
              <ShieldCheck className="h-7 w-7" />
            </div>

            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-(--text-secondary)">
                Access & Security
              </p>

              <h1 className="mt-1 text-2xl font-bold tracking-tight text-(--text-primary)">
                User accounts
              </h1>

              <p className="mt-1 max-w-xl text-sm sm:text-[15px] leading-6 text-(--text-secondary)">
                Manage who can sign in and what they are allowed to do.
              </p>
            </div>
          </div>

          {isAdmin && (
            <Button onClick={() => setCreating(true)}>
              <span className="flex items-center text-white gap-2">
                <Plus className="h-4 w-4" />
                Add account
              </span>
            </Button>
          )}
        </div>
      </div>


      {/* Account overview */}
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <div className="flex items-center gap-3">
            <div
              className="flex h-11 w-11 items-center justify-center rounded-xl border"
              style={{
                backgroundColor: "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
                color: "var(--hotel-primary)",
                borderColor: "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
              }}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                className="h-5 w-5"
                aria-hidden="true"
              >
                <path
                  d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2m16 0v-2a4 4 0 0 0-3-3.87M14 3.13a4 4 0 0 1 0 7.75M14 11H8a4 4 0 1 1 0-8h4a4 4 0 0 1 2 7.46"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>

            <div>
              <p className="text-sm text-(--text-secondary)">Total accounts</p>
              <p className="text-2xl font-semibold tracking-tight text-(--text-primary)">
                {users.loading ? "—" : (users.data ?? []).length}
              </p>
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-600 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-400">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                className="h-5 w-5"
                aria-hidden="true"
              >
                <path
                  d="M20 7 10 17l-5-5"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z"
                  stroke="currentColor"
                  strokeWidth="1.7"
                />
              </svg>
            </div>

            <div>
              <p className="text-sm text-(--text-secondary)">Active accounts</p>
              <p className="text-2xl font-semibold tracking-tight text-(--text-primary)">
                {users.loading
                  ? "—"
                  : (users.data ?? []).filter((u) => u.status === "Active").length}
              </p>
            </div>
          </div>
        </Card>
      </div>

      {/* Accounts table */}
      <Card
        title="Accounts"
        subtitle="All registered users and their access permissions."
      >
        <ErrorBanner
          message={users.error}
          onRetry={users.reload}
        />

        {users.loading ? (
          <div className="flex min-h-48 items-center justify-center">
            <Spinner label="Loading accounts..." />
          </div>
        ) : (
          <Table
            columns={columns}
            rows={users.data ?? []}
            keyOf={(u) => u.user_id}
            empty="No accounts."
          />
        )}
      </Card>

      {!isAdmin && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
          <span className="mt-0.5 text-amber-600" aria-hidden="true">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              className="h-5 w-5"
            >
              <path
                d="M12 9v4m0 4h.01M10.3 3.86 2.6 17.2A2 2 0 0 0 4.33 20h15.34a2 2 0 0 0 1.73-2.8L13.7 3.86a2 2 0 0 0-3.4 0Z"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>

          <div>
            <p className="text-sm font-semibold text-amber-900">
              Admin access required
            </p>
            <p className="mt-1 text-sm text-amber-800">
              Only an Admin can create accounts or change user roles and status.
            </p>
          </div>
        </div>
      )}

      {creating && (
        <CreateForm
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            users.reload();
          }}
        />
      )}

      {editing && (
        <EditForm
          account={editing}
          isSelf={editing.user_id === user.user_id}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            users.reload();
          }}
        />
      )}
    </div>
  );
}

function CreateForm({ onClose, onSaved }) {
  const { run, busy, error } = useMutation();

  const [form, setForm] = useState({
    full_name: "",
    email: "",
    password: "",
    role: "Receptionist",
  });

  const set = (key) => (e) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(event) {
    event?.preventDefault();

    const result = await run((api) =>
      api.post("/auth/register", form),
    );

    if (result.ok) onSaved();
  }

  return (
    <Modal
      open
      title="Add an account"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>

          <Button
            onClick={submit}
            disabled={busy || form.password.length < 8}
          >
            {busy ? "Creating..." : "Create account"}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-5">
        <ErrorBanner message={error} />

        <div
          className="rounded-xl border p-4"
          style={{
            borderColor: "color-mix(in srgb, var(--hotel-accent) 28%, var(--border))",
            backgroundColor: "color-mix(in srgb, var(--hotel-accent) 9%, var(--surface))",
          }}
        >
          <p className="text-[15px] font-semibold text-(--hotel-primary)">
            New user details
          </p>
          <p className="mt-1 text-[13px] leading-5 text-(--text-secondary)">
            Create login credentials and assign the appropriate access role.
          </p>
        </div>

        <Field label="Full name" required>
          <Input
            value={form.full_name}
            onChange={set("full_name")}
            required
            maxLength={100}
            placeholder="Enter full name"
          />
        </Field>

        <Field
          label="Email"
          required
          hint="This is what they sign in with."
        >
          <Input
            type="email"
            value={form.email}
            onChange={set("email")}
            required
            placeholder="name@example.com"
          />
        </Field>

        <Field
          label="Password"
          required
          hint="At least 8 characters. Length does more for security than symbols do."
          error={
            form.password && form.password.length < 8
              ? "Too short. Use at least 8 characters."
              : undefined
          }
        >
          <Input
            type="password"
            value={form.password}
            onChange={set("password")}
            required
            minLength={8}
            autoComplete="new-password"
            placeholder="Create a password"
          />
        </Field>

        <Field
          label="Role"
          required
          hint="The role determines which parts of HMS this user can access."
        >
          <Select
            value={form.role}
            onChange={set("role")}
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </Select>
        </Field>

        <button
          type="submit"
          className="hidden"
          aria-hidden
        />
      </form>
    </Modal>
  );
}

function EditForm({ account, isSelf, onClose, onSaved }) {
  const { run, busy, error } = useMutation();

  const [form, setForm] = useState({
    full_name: account.full_name,
    role: account.role,
    status: account.status,
  });

  async function submit() {
    const body = {
      full_name: form.full_name,
      status: form.status,
    };

    // Changing your own role is refused by the server; do not even offer it.
    if (!isSelf) body.role = form.role;

    const result = await run((api) =>
      api.put(`/auth/users/${account.user_id}`, body),
    );

    if (result.ok) onSaved();
  }

  return (

    <Modal
      open
      title="Edit user account"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>

          <Button
            onClick={submit}
            disabled={busy || !form.full_name.trim()}
          >
            {busy ? "Saving..." : "Save changes"}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <ErrorBanner message={error} />

        {/* Account email */}
        <div className="rounded-2xl border border-(--border) bg-(--surface-muted) p-4">
          <div className="flex items-start gap-3">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
              style={{
                backgroundColor: "color-mix(in srgb, var(--hotel-accent) 13%, var(--surface))",
                color: "var(--hotel-primary)",
                borderColor: "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
              }}
            >
              <Mail className="h-5 w-5" />
            </div>

            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold uppercase tracking-wider text-(--text-muted)">
                Account email
              </p>

              <p className="mt-1 break-all text-sm font-semibold text-(--text-primary)">
                {account.email}
              </p>

              <p className="mt-1 text-xs text-(--text-secondary)">
                Login email cannot be changed from this screen.
              </p>
            </div>
          </div>
        </div>

        {/* Full name */}
        <Field label="Full name">
          <Input
            value={form.full_name}
            onChange={(e) =>
              setForm((f) => ({
                ...f,
                full_name: e.target.value,
              }))
            }
            maxLength={100}
          />
        </Field>

        {/* Role */}
        <Field
          label="Role"
          hint={
            isSelf
              ? "You cannot change your own role."
              : "Controls which modules and actions this account can access."
          }
        >
          <Select
            value={form.role}
            disabled={isSelf}
            onChange={(e) =>
              setForm((f) => ({
                ...f,
                role: e.target.value,
              }))
            }
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </Select>
        </Field>

        {/* Status */}
        <Field
          label="Status"
          hint="Accounts are disabled, never deleted, so their actions stay attributable."
        >
          <Select
            value={form.status}
            onChange={(e) =>
              setForm((f) => ({
                ...f,
                status: e.target.value,
              }))
            }
          >
            <option value="Active">Active</option>
            <option value="Disabled">Disabled</option>
          </Select>
        </Field>

        {/* Account access warning - original yellow colors preserved */}
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-400/25 dark:bg-amber-400/10">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-400" />

            <div>
              <p className="text-[15px] font-semibold text-amber-900 dark:text-amber-300">
                Account access
              </p>

              <p className="mt-1 text-[13px] leading-5 text-amber-800 dark:text-amber-200">
                Disabling takes effect immediately - any token that account is
                already holding stops working on its next request.
              </p>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
