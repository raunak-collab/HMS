/**
 * §26 User accounts.
 *
 * Managers can SEE accounts; only an Admin can change a role or disable one.
 * That split is enforced by the server - this screen simply does not offer the
 * buttons, so nobody discovers the rule by being refused.
 *
 * Two guards worth knowing about, both server-side: you cannot change your own
 * role, and the last active Admin cannot be demoted or disabled.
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

import {
  ShieldCheck,
  Plus,
  Mail,
  ShieldAlert,
  Users,
  UserCheck,
  UserRound,
  Pencil,
  LockKeyhole,
  UserPlus,
  Clock3,
  Shield,
} from "lucide-react";

const ROLES = [
  "Admin",
  "Manager",
  "Receptionist",
  "Housekeeping",
  "Restaurant",
  "Accountant",
];

function BrandIcon({ children, size = "h-11 w-11" }) {
  return (
    <div
      className={`flex ${size} shrink-0 items-center justify-center rounded-xl border`}
      style={{
        backgroundColor:
          "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
        color: "var(--hotel-primary)",
        borderColor:
          "color-mix(in srgb, var(--hotel-primary) 16%, var(--border))",
      }}
    >
      {children}
    </div>
  );
}

function OverviewCard({
  title,
  value,
  description,
  icon,
  loading,
  variant = "brand",
}) {
  return (
    <Card>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[15px] font-medium text-(--text-secondary)">
            {title}
          </p>

          <p className="mt-2 text-[30px] font-bold leading-none tracking-tight text-(--text-primary) tabular-nums">
            {loading ? "—" : value}
          </p>

          <p className="mt-2 text-[13px] text-(--text-muted)">
            {description}
          </p>
        </div>

        {variant === "success" ? (
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-600 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-400">
            {icon}
          </div>
        ) : (
          <BrandIcon size="h-12 w-12">{icon}</BrandIcon>
        )}
      </div>
    </Card>
  );
}

export default function UsersScreen() {
  const { user, role } = useAuth();
  const isAdmin = role === "Admin";

  const users = useResource("/auth/users");

  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);

  const accounts = users.data ?? [];
  const activeAccounts = accounts.filter(
    (u) => u.status === "Active",
  ).length;

  const columns = [
    {
      key: "full_name",
      header: "Name",
      nowrap: true,
      render: (u) => (
        <span className="flex items-center gap-3">
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border text-[15px] font-bold"
            style={{
              backgroundColor:
                "color-mix(in srgb, var(--hotel-accent) 13%, var(--surface))",
              color: "var(--hotel-primary)",
              borderColor:
                "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
            }}
          >
            {u.full_name?.charAt(0)?.toUpperCase() || "U"}
          </span>

          <span className="min-w-0">
            <span className="block font-semibold text-[15px] text-(--text-primary)">
              {u.full_name}
            </span>

            {u.user_id === user.user_id && (
              <span className="mt-1 inline-flex items-center gap-1 text-[13px] font-medium text-(--hotel-primary)">
                <UserCheck size={13} />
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
        <span className="text-[14px] text-(--text-secondary)">
          {u.email}
        </span>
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
        <span className="inline-flex items-center gap-2 text-[14px] text-(--text-secondary)">
          <Clock3 size={15} className="shrink-0 text-(--text-muted)" />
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
            <span className="flex items-center gap-1.5">
              <Pencil size={14} />
              Edit
            </span>
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">

      {/* Page header */}
      <section className="relative isolate overflow-hidden rounded-2xl border border-(--border) bg-(--surface) p-5 shadow-(--shadow-card) sm:p-6">
        <div
          className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full blur-3xl"
          style={{
            background: "var(--hotel-accent)",
            opacity: 0.16,
          }}
        />

        <div
          className="pointer-events-none absolute -bottom-24 right-1/4 h-44 w-44 rounded-full blur-3xl"
          style={{
            background: "var(--hotel-primary)",
            opacity: 0.07,
          }}
        />

        <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
          <div className="flex min-w-0 items-start gap-4">
            <BrandIcon size="h-14 w-14 rounded-2xl">
              <ShieldCheck size={27} strokeWidth={1.8} />
            </BrandIcon>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-[13px] font-bold uppercase tracking-[0.16em] text-(--text-secondary)">
                  Access & Security
                </p>

                <span
                  className="rounded-full border px-2.5 py-1 text-[11px] font-semibold"
                  style={{
                    color: "var(--hotel-primary)",
                    borderColor:
                      "color-mix(in srgb, var(--hotel-primary) 22%, var(--border))",
                    backgroundColor:
                      "color-mix(in srgb, var(--hotel-accent) 9%, var(--surface))",
                  }}
                >
                  USER MANAGEMENT
                </span>
              </div>

              <h1 className="mt-1.5 text-[28px] font-bold leading-tight tracking-tight text-(--text-primary) sm:text-[32px]">
                User accounts
              </h1>

              <p className="mt-2 max-w-xl text-[15px] leading-6 text-(--text-secondary)">
                Manage team access, account roles and security permissions
                from one place.
              </p>
            </div>
          </div>

          {isAdmin && (
            <div className="shrink-0">
              <Button onClick={() => setCreating(true)}>
                <span className="flex items-center gap-2 text-white">
                  <Plus size={17} strokeWidth={2.2} />
                  Add account
                </span>
              </Button>
            </div>
          )}
        </div>
      </section>

      {/* Account overview */}
      <section className="grid gap-4 sm:grid-cols-2">
        <OverviewCard
          title="Total accounts"
          value={accounts.length}
          description="All registered team members"
          loading={users.loading}
          icon={<Users size={23} strokeWidth={1.8} />}
        />

        <OverviewCard
          title="Active accounts"
          value={activeAccounts}
          description="Accounts currently enabled"
          loading={users.loading}
          variant="success"
          icon={<UserCheck size={23} strokeWidth={1.8} />}
        />
      </section>

      {/* Accounts table */}
      <Card
        title="Team accounts"
        subtitle="View registered users, their assigned roles and account status."
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BrandIcon size="h-9 w-9 rounded-lg">
              <UserRound size={18} />
            </BrandIcon>

            <div>
              <p className="text-[14px] font-semibold text-(--text-primary)">
                Registered members
              </p>
              <p className="text-[12px] text-(--text-muted)">
                {users.loading
                  ? "Loading account records..."
                  : `${accounts.length} account${accounts.length === 1 ? "" : "s"} found`}
              </p>
            </div>
          </div>

          {isAdmin && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-(--border) bg-(--surface-muted) px-3 py-1.5 text-[12px] font-medium text-(--text-secondary)">
              <Shield size={13} />
              Admin controls enabled
            </span>
          )}
        </div>

        <ErrorBanner
          message={users.error}
          onRetry={users.reload}
        />

        {users.loading ? (
          <div className="flex min-h-52 items-center justify-center">
            <Spinner label="Loading accounts..." />
          </div>
        ) : (
          <Table
            columns={columns}
            rows={accounts}
            keyOf={(u) => u.user_id}
            empty="No accounts found."
          />
        )}
      </Card>

      {/* Manager access information */}
      {!isAdmin && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-400/25 dark:bg-amber-400/10">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700 dark:bg-amber-400/10 dark:text-amber-400">
            <LockKeyhole size={18} />
          </div>

          <div>
            <p className="text-[15px] font-semibold text-amber-900 dark:text-amber-300">
              Admin access required
            </p>

            <p className="mt-1 text-[13px] leading-5 text-amber-800 dark:text-amber-200">
              You can view all registered accounts, but only an Admin can
              create accounts or change user roles and status.
            </p>
          </div>
        </div>
      )}

      {/* Create account modal */}
      {creating && (
        <CreateForm
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            users.reload();
          }}
        />
      )}

      {/* Edit account modal */}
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

/* -------------------------------------------------------------------------- */
/* Create account                                                             */
/* -------------------------------------------------------------------------- */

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

        {/* Modal introduction */}
        <div
          className="relative overflow-hidden rounded-xl border p-4"
          style={{
            borderColor:
              "color-mix(in srgb, var(--hotel-accent) 28%, var(--border))",
            backgroundColor:
              "color-mix(in srgb, var(--hotel-accent) 9%, var(--surface))",
          }}
        >
          <div className="flex items-start gap-3">
            <BrandIcon size="h-10 w-10 rounded-lg">
              <UserPlus size={19} />
            </BrandIcon>

            <div className="min-w-0">
              <p className="text-base font-semibold text-(--hotel-primary)">
                New user details
              </p>

              <p className="mt-1 text-[13px] leading-5 text-(--text-secondary)">
                Create login credentials and assign the appropriate access
                role to this team member.
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-4">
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

/* -------------------------------------------------------------------------- */
/* Edit account                                                               */
/* -------------------------------------------------------------------------- */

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

        {/* Account identity */}
        <div className="rounded-2xl border border-(--border) bg-(--surface-muted) p-4">
          <div className="flex items-center gap-3">
            <BrandIcon size="h-11 w-11 rounded-xl">
              <Mail size={20} />
            </BrandIcon>

            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold uppercase tracking-wider text-(--text-muted)">
                Account email
              </p>

              <p className="mt-1 break-all text-[15px] font-semibold text-(--text-primary)">
                {account.email}
              </p>

              <p className="mt-1 text-[13px] text-(--text-secondary)">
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

        {/* Account access warning */}
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-400/25 dark:bg-amber-400/10">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700 dark:bg-amber-400/10 dark:text-amber-400">
              <ShieldAlert size={19} />
            </div>

            <div>
              <p className="text-[15px] font-semibold text-amber-900 dark:text-amber-300">
                Account access
              </p>

              <p className="mt-1 text-[13px] leading-5 text-amber-800 dark:text-amber-200">
                Disabling takes effect immediately - any token that account
                is already holding stops working on its next request.
              </p>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}