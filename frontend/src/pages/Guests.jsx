/**
 * §14 / §26  Guests.
 *
 * The screen is built around one problem: the design is ONE guest with many
 * bookings, and that only holds if a repeat visitor reaches their existing
 * record. Type the name fresh and their history quietly splits in two.
 *
 * So the form searches WHILE YOU TYPE, and if the server refuses a create as a
 * likely duplicate, the matching people are shown with a button to use one -
 * rather than a dead end that leaves the receptionist guessing.
 */
import { useEffect, useState } from "react";
import {
  UsersRound,
  UserRoundPlus,
  Search,
  RefreshCw,
  Phone,
  Mail,
  IdCard,
  CalendarDays,
  ArrowUpRight,
  ShieldCheck,
  X,
  AlertTriangle,
  UserRound,
} from "lucide-react";
import { useResource, useMutation } from "../hooks/useResource.js";
import { useAuth } from "../context/useAuth.js";
import { api } from "../lib/api.js";
import { dateTime } from "../lib/format.js";
import Spinner from "../components/Spinner.jsx";
import GuestProfile from "../components/GuestProfile.jsx";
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
  Textarea,
} from "../components/ui.jsx";

const ID_TYPES = ["Aadhaar", "PAN", "Passport", "DrivingLicence", "VoterID"];

const ID_HINTS = {
  Aadhaar: "12 digits, e.g. 123456789012",
  PAN: "e.g. ABCDE1234F",
  Passport: "1 letter + 7 digits, e.g. A1234567",
  DrivingLicence: "2 letters + 13 digits, e.g. MH1220110012345",
  VoterID: "3 letters + 7 digits, e.g. ABC1234567",
};

export default function Guests() {
  const { role } = useAuth();
  const canWrite = ["Admin", "Manager", "Receptionist"].includes(role);

  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const guests = useResource(
    `/guests?limit=50${query ? `&search=${encodeURIComponent(query)}` : ""}`,
  );

  const [creating, setCreating] = useState(false);
  const [viewing, setViewing] = useState(null);

  // Debounced: one request when typing stops, not one per keystroke.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const columns = [
    {
      key: "full_name",
      header: "Guest",
      nowrap: true,
      render: (g) => (
        <div className="flex min-w-0 items-center gap-3">
          <span className="hms-form-brand-icon h-10 w-10 shrink-0 rounded-xl text-sm font-bold">
            {(g.full_name || "G").trim().charAt(0).toUpperCase()}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-(--text-primary)">
              {g.full_name}
            </span>
            <span className="mt-0.5 block text-xs text-(--text-muted)">
              Guest profile
            </span>
          </span>
        </div>
      ),
    },
    {
      key: "phone",
      header: "Phone",
      nowrap: true,
      render: (g) => (
        <span className="inline-flex items-center gap-2 text-sm text-(--text-secondary)">
          <Phone size={13} className="shrink-0 text-(--text-muted)" />
          {g.phone || "—"}
        </span>
      ),
    },
    {
      key: "email",
      header: "Email",
      render: (g) => (
        <span className="inline-flex min-w-0 items-center gap-2 text-sm text-(--text-secondary)">
          <Mail size={13} className="shrink-0 text-(--text-muted)" />
          <span className="truncate">{g.email || "—"}</span>
        </span>
      ),
    },
    {
      key: "id_number",
      header: "Identification",
      render: (g) => (
        <span className="inline-flex items-center gap-2 text-[13px] font-medium text-(--text-secondary)">
          <IdCard size={18} className="shrink-0 text-(--text-muted)" />
          {g.id_number ? `${g.id_type ?? "ID"} · ${g.id_number}` : "—"}
        </span>
      ),
    },
    {
      key: "created_at",
      header: "Added",
      nowrap: true,
      render: (g) => (
        <span className="inline-flex items-center gap-2 text-[13px] text-(--text-muted)">
          <CalendarDays size={16} />
          {dateTime(g.created_at)}
        </span>
      ),
    },
  ];

  const guestRows = guests.data?.data ?? [];
  const totalGuests = Number(guests.data?.meta?.total ?? guestRows.length);

  return (
    <div className="space-y-6">
      <section className="hms-premium-surface relative isolate overflow-hidden rounded-2xl p-5 sm:p-7">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full blur-3xl"
          style={{ background: "var(--hotel-accent)", opacity: 0.14 }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 left-1/3 h-48 w-48 rounded-full blur-3xl"
          style={{ background: "var(--hotel-primary)", opacity: 0.08 }}
        />
        <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
          <div className="flex min-w-0 items-start gap-4">
            <span className="hms-form-brand-icon h-12 w-12 shrink-0 rounded-2xl">
              <UsersRound size={25} />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-(--hotel-primary)!">
                Guest relationship management
              </p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-(--text-primary) sm:text-3xl">
                Guest Directory
              </h1>
              <p className="mt-2 max-w-2xl text-sm sm:text-[15px] leading-6 text-(--text-secondary)">
                One profile for every guest. Find returning visitors, review
                their details and keep their booking history connected.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              onClick={guests.reload}
              disabled={guests.loading}
              className="hms-transition"
            >
              <RefreshCw
                size={15}
                className={guests.loading ? "animate-spin" : ""}
              />
              Refresh
            </Button>
            {canWrite && (
              <Button
                onClick={() => setCreating(true)}
                className="hms-transition text-white"
              >
                <UserRoundPlus size={16} />
                Add guest
              </Button>
            )}
          </div>
        </div>
       
<div className="relative mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
  {/* Matching guest records */}
  <div className="hms-glass rounded-2xl border border-(--border) p-4 sm:p-5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
    <div className="flex items-center justify-between gap-3">
      <span className="text-sm font-semibold text-(--text-secondary)">
        Matching guest records
      </span>
      <UsersRound
        size={24}
        strokeWidth={1.9}
        className="shrink-0 text-(--hotel-primary)"
      />
    </div>

    <p className="mt-3 text-[26px] font-bold leading-none tracking-tight tabular-nums text-(--text-primary) sm:text-[30px]">
      {guests.loading && !guests.data
        ? "—"
        : totalGuests.toLocaleString("en-IN")}
    </p>

    <p className="mt-2.5 text-[13px] leading-relaxed text-(--text-muted)">
      In the current directory view
    </p>
  </div>

  {/* Currently displayed */}
  <div className="hms-glass rounded-2xl border border-(--border) p-4 sm:p-5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
    <div className="flex items-center justify-between gap-3">
      <span className="text-sm font-semibold text-(--text-secondary)">
        Currently displayed
      </span>
      <UserRound
        size={24}
        strokeWidth={1.9}
        className="shrink-0 text-(--hotel-primary)"
      />
    </div>

    <p className="mt-3 text-[26px] font-bold leading-none tracking-tight tabular-nums text-(--text-primary) sm:text-[30px]">
      {guestRows.length}
    </p>

    <p className="mt-2.5 text-[13px] leading-relaxed text-(--text-muted)">
      Up to 50 records per search
    </p>
  </div>

  {/* Directory status */}
  <div className="hms-glass rounded-2xl border border-(--border) p-4 sm:p-5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
    <div className="flex items-center justify-between gap-3">
      <span className="text-sm font-semibold text-(--text-secondary)">
        Directory status
      </span>
      <ShieldCheck
        size={24}
        strokeWidth={1.9}
        className="shrink-0 text-(--hotel-primary)"
      />
    </div>

    <p className="mt-3 text-xl font-bold leading-tight tracking-tight text-(--text-primary) sm:text-2xl">
      {query ? "Search active" : "All guests"}
    </p>

    <p className="mt-2.5 break-words text-[13px] leading-relaxed text-(--text-muted)">
      {query ? `Results for “${query}”` : "Search by name or phone"}
    </p>
  </div>
</div>

      </section>

      <ErrorBanner message={guests.error} onRetry={guests.reload} />

      <Card
        title="Guest directory"
        actions={
          <span className="inline-flex items-center gap-1.5 rounded-full border border-(--border) bg-(--surface) px-2.5 py-1 text-[11px] font-semibold text-(--text-secondary)">
            <span className="h-1.5 w-1.5 rounded-full bg-(--hotel-primary)" />
            {totalGuests.toLocaleString("en-IN")} records
          </span>
        }
        className="hms-transition"
      >
        <div className="mb-5 flex flex-col gap-4 border-b border-(--border) pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span className="hms-form-brand-icon h-10 w-10 shrink-0 rounded-xl">
              <Search size={21} />
            </span>
            <div className="min-w-0">
              <h3 className="text-[15px] font-bold tracking-tight text-(--text-primary)">
                Find a guest
              </h3>
              <p className="mt-1 text-[13px] leading-relaxed text-(--text-secondary)">
                Search by guest name or phone number. Results update as you
                type.
              </p>
            </div>
          </div>
          <div className="relative w-full sm:max-w-sm">
            <Search
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-(--text-muted)"
            />
            <Input
              placeholder="Search name or phone..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 pr-10"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Clear guest search"
                className="hms-interactive absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-lg text-(--text-muted) hover:bg-(--surface-muted) hover:text-(--text-primary)"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        {guests.loading ? (
          <div className="flex min-h-52 items-center justify-center">
            <Spinner label="Loading guest directory..." />
          </div>
        ) : (
          <>
            <Table
              columns={columns}
              rows={guestRows}
              keyOf={(g) => g.guest_id}
              onRowClick={(g) => setViewing(g)}
              empty={query ? `Nobody matches "${query}".` : "No guests yet."}
            />
            <div className="mt-4 flex flex-col gap-2 border-t border-(--border) pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[13px] text-(--text-muted)">
                Showing{" "}
                <span className="font-semibold text-(--text-primary)">
                  {guestRows.length}
                </span>{" "}
                of{" "}
                <span className="font-semibold text-(--text-primary)">
                  {totalGuests}
                </span>{" "}
                guests
              </p>
              <p className="inline-flex items-center gap-1.5 text-xs text-(--text-muted)">
                <ArrowUpRight size={16} />
                Select a guest row to open their profile and booking history
              </p>
            </div>
          </>
        )}
      </Card>

      {creating && (
        <GuestForm
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            guests.reload();
          }}
          onUseExisting={(g) => {
            setCreating(false);
            setViewing(g);
          }}
        />
      )}
      {viewing && (
        <GuestProfile guest={viewing} onClose={() => setViewing(null)} />
      )}
    </div>
  );
}

function GuestForm({ onClose, onSaved, onUseExisting }) {
  const { run, busy, error, setError } = useMutation();
  const [form, setForm] = useState({
    full_name: "",
    phone: "",
    email: "",
    address: "",
    id_type: "",
    id_number: "",
  });
  /** Candidates the server thinks this might already be. */
  const [matches, setMatches] = useState([]);
  const [blocked, setBlocked] = useState(null);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  /**
   * Look for this person WHILE the receptionist types, so the existing record
   * is found before a second one is created. Debounced, and only once there is
   * enough to search on - a two-letter name matches half the hotel.
   */
  useEffect(() => {
    const phone = form.phone.replace(/\D/g, "");
    const name = form.full_name.trim();

    let cancelled = false;

    /**
     * EVERY setState below happens inside the timer callback, never in the
     * effect body. React 19 flags a synchronous setState in an effect because
     * it forces a second render before the browser has painted the first -
     * and the debounce means we want to wait anyway.
     */
    const timer = setTimeout(() => {
      if (cancelled) return;

      const idNumber = form.id_number.trim();

      // Too little to search on: a two-letter name matches half the hotel.
      if (phone.length < 6 && name.length < 4 && idNumber.length < 4) {
        setMatches([]);
        return;
      }

      const params = new URLSearchParams();
      if (phone.length >= 6) params.set("phone", form.phone);
      if (name.length >= 4) params.set("full_name", name);
      if (idNumber.length >= 4) params.set("id_number", idNumber);

      api
        .get(`/guests/duplicates?${params}`)
        .then((res) => {
          if (!cancelled) setMatches(res.data ?? []);
        })
        .catch(() => {
          if (!cancelled) setMatches([]);
        });
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [form.phone, form.full_name, form.id_number]);

  async function submit(event, force = false) {
    event?.preventDefault();
    setBlocked(null);

    const body = Object.fromEntries(
      Object.entries(form).filter(([, v]) => v !== ""),
    );
    if (force) body.force = true;

    const result = await run((api) => api.post("/guests", body));

    if (result.ok) return onSaved();

    // The server returns the matching records with the refusal, so we can
    // offer them rather than just saying no.
    if (result.details?.reason === "possible_duplicate") {
      setBlocked(result.details);
      setError("");
    }
  }

  return (
    <Modal
      open
      title="Add a guest"
      onClose={onClose}
      wide
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy}>
            {busy ? "Saving..." : "Add guest"}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="guest-form-enter space-y-6">
        <div className="hms-form-soft relative overflow-hidden p-4 sm:p-5">
          <div className="flex items-start gap-3.5">
            <div className="hms-form-brand-icon h-11 w-11 shrink-0 rounded-xl">
              <svg
                viewBox="0 0 24 24"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                <circle cx="10" cy="7" r="4" />
                <path d="M20 8v6M17 11h6" />
              </svg>
            </div>

            <div className="min-w-0 pt-0.5">
              <p className="text-sm font-bold tracking-tight text-(--text-primary)">
                Guest information
              </p>
              <p className="mt-1 text-xs leading-relaxed text-(--text-secondary)">
                Add the guest's personal details. We'll automatically check
                existing records while you type to help prevent duplicates.
              </p>
            </div>
          </div>
        </div>

        <ErrorBanner message={error} />

        <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
          <Field label="Full name" required>
            <Input
              value={form.full_name}
              onChange={set("full_name")}
              required
              maxLength={100}
            />
          </Field>

          <Field
            label="Phone"
            required
            hint="Ten digits. Used to spot repeat guests."
          >
            <Input value={form.phone} onChange={set("phone")} required />
          </Field>

          <Field label="Email">
            <Input type="email" value={form.email} onChange={set("email")} />
          </Field>

          <Field label="ID type" required>
            <Select
              value={form.id_type}
              onChange={set("id_type")}
              required
              placeholder="Choose an ID type..."
            >
              <option value="">Choose an ID type...</option>
              {ID_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </Select>
          </Field>

          <Field
            label="ID number"
            required
            hint={ID_HINTS[form.id_type] || "Choose an ID type first."}
          >
            <Input
              value={form.id_number}
              onChange={set("id_number")}
              required
            />
          </Field>

          <Field label="Address">
            <Textarea value={form.address} onChange={set("address")} rows={2} />
          </Field>
        </div>

        {/* Found while typing - before anything is saved. */}
        {matches.length > 0 && !blocked && (
          <div className="hms-form-option rounded-xl border-amber-300/70 bg-amber-50/50 p-4 dark:bg-amber-950/20">
            <div className="flex items-start gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
                <AlertTriangle size={17} />
              </span>
              <div>
                <p className="text-sm font-semibold text-amber-900">
                  {matches.length === 1
                    ? "Someone similar is already on file"
                    : "People already on file who might be this guest"}
                </p>
                <p className="mt-1 text-xs text-amber-800">
                  Check these records before creating a new guest profile.
                </p>
              </div>
            </div>

            <ul className="mt-3 space-y-2">
              {matches.slice(0, 4).map((m) => (
                <MatchRow
                  key={m.guest_id}
                  match={m}
                  onUse={() => onUseExisting(m)}
                />
              ))}
            </ul>
          </div>
        )}

        {/* Returned by the server when it refused the create. */}
        {blocked && (
          <div className="hms-form-option rounded-xl border-red-300/70 bg-red-50/50 p-4 dark:bg-red-950/20">
            <div className="flex items-start gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-red-100 text-red-700">
                <AlertTriangle size={17} />
              </span>
              <div>
                <p
                  className="text-sm font-semibold text-red-900"
                  data-testid="duplicate-headline"
                >
                  Possible duplicate guest — matched by{" "}
                  {blockedBy(blocked.candidates)}
                </p>
                <p className="mt-1 text-xs text-red-800">
                  The server found guest records that may belong to this person.
                </p>
              </div>
            </div>

            <ul className="mt-3 space-y-2">
              {blocked.candidates.map((m) => (
                <MatchRow
                  key={m.guest_id}
                  match={m}
                  onUse={() => onUseExisting(m)}
                />
              ))}
            </ul>

            <p className="mt-3 text-xs leading-relaxed text-red-800">
              Families and companies do share a phone number. If this really is
              a different person, add them anyway.
            </p>

            <Button
              variant="danger"
              size="sm"
              className="mt-3"
              disabled={busy}
              onClick={() => submit(null, true)}
            >
              It is a different person - add anyway
            </Button>
          </div>
        )}

        <button type="submit" className="hidden" aria-hidden />
      </form>
    </Modal>
  );
}

/**
 * Which detail collided, in words the desk can act on. matched_on lists EVERY
 * signal from the server (a row can share both the ID and the phone), so the
 * label never hides the second one. PHONE and ID are the two that block a
 * create, so they are spelled out in capitals.
 */
const SIGNAL_LABELS = {
  id: "ID",
  phone: "PHONE",
  email: "email",
  name: "name",
};

function matchSignals(match) {
  if (match.matched_on?.length) return match.matched_on;
  // Older API response without matched_on: fall back to the single best reason.
  return [match.match_type === "exact" ? "id" : match.match_type].filter(
    Boolean,
  );
}

function matchLabel(match) {
  const signals = matchSignals(match);
  const strong = signals.filter((k) => k === "id" || k === "phone");
  const shown = strong.length ? strong : signals;
  return shown.map((k) => SIGNAL_LABELS[k] ?? k).join(" + ");
}

/** Headline for the server's refusal: "PHONE", "ID", or "ID and PHONE". */
function blockedBy(candidates = []) {
  const all = new Set(candidates.flatMap((c) => matchSignals(c)));
  const parts = [];
  if (all.has("id")) parts.push("ID");
  if (all.has("phone")) parts.push("PHONE");
  return parts.length ? parts.join(" and ") : "details already on file";
}

function MatchRow({ match, onUse }) {
  return (
    <li className="hms-form-option flex flex-col gap-3 rounded-xl p-3 sm:flex-row sm:items-center sm:justify-between">
      <span className="min-w-0 text-sm text-slate-800">
        <span className="font-semibold">{match.full_name}</span>
        <span className="text-slate-500"> · {match.phone}</span>
        {match.booking_count > 0 && (
          <span className="text-slate-500">
            {" "}
            · {match.booking_count} stay{match.booking_count === 1 ? "" : "s"}
          </span>
        )}
      </span>

      <span className="flex flex-wrap items-center gap-2">
        {matchSignals(match).length > 0 && (
          <span
            className="text-xs font-semibold text-slate-600"
            data-testid="match-label"
          >
            Matched by {matchLabel(match)}
          </span>
        )}
        <Badge tone={match.confidence === "certain" ? "red" : "amber"}>
          {match.confidence}
        </Badge>
        <Button size="sm" variant="secondary" onClick={onUse}>
          Use this one
        </Button>
      </span>
    </li>
  );
}
