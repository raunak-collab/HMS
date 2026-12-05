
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
import { useResource, useMutation } from "../hooks/useResource.js";
import { useAuth } from "../context/useAuth.js";
import { api } from "../lib/api.js";
import { dateTime } from "../lib/format.js";
import Spinner from "../components/Spinner.jsx";
import GuestProfile from "../components/GuestProfile.jsx";
import ErrorBanner from "../components/ErrorBanner.jsx";
import {
  Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Table, Textarea,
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
  const guests = useResource(`/guests?limit=50${query ? `&search=${encodeURIComponent(query)}` : ""}`);

  const [creating, setCreating] = useState(false);
  const [viewing, setViewing] = useState(null);

  // Debounced: one request when typing stops, not one per keystroke.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const columns = [
    {
      key: "full_name", header: "Guest", nowrap: true,
      render: (g) => <span className="font-semibold text-slate-900">{g.full_name}</span>
    },
    { key: "phone", header: "Phone", nowrap: true },
    { key: "email", header: "Email", render: (g) => g.email || "—" },
    {
      key: "id_number", header: "ID",
      render: (g) => (g.id_number ? `${g.id_type ?? "ID"} ${g.id_number}` : "—")
    },
    { key: "created_at", header: "Added", nowrap: true, render: (g) => dateTime(g.created_at) },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Guests"
        subtitle="Manage guest profiles and keep every visitor's booking history connected."
      >
        {canWrite && (
          <Button onClick={() => setCreating(true)}>
            <span className="inline-flex items-center gap-2">
              <span className="text-lg leading-none">+</span>
              Add guest
            </span>
          </Button>
        )}
      </PageHeader>

      <Card>

        <div className="mb-5 flex flex-col gap-4 border-b border-(--border) pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-brand-100 bg-brand-50 text-brand-600">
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
                <path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
            </div>

            <div className="min-w-0 pt-0.5">
              <h3 className="text-sm font-bold tracking-tight text-(--text-primary)">
                Guest directory
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-(--text-secondary)">
                Search and manage your hotel's guest records.
              </p>
            </div>
          </div>

          <div className="w-full sm:max-w-xs">
            <Input
              placeholder="Search by name or phone..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        <ErrorBanner message={guests.error} onRetry={guests.reload} />

        {guests.loading ? (
          <Spinner label="Loading guests..." />
        ) : (
          <>
            <Table
              columns={columns}
              rows={guests.data?.data ?? []}
              keyOf={(g) => g.guest_id}
              onRowClick={(g) => setViewing(g)}
              empty={query ? `Nobody matches "${query}".` : "No guests yet."}
            />

            {guests.data?.meta && (
              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                <p className="text-xs text-slate-500">
                  Showing <span className="font-semibold text-slate-700">{guests.data.data.length}</span> of{" "}
                  <span className="font-semibold text-slate-700">{guests.data.meta.total}</span> guests
                </p>
              </div>
            )}
          </>
        )}
      </Card>

      {creating && (
        <GuestForm
          onClose={() => setCreating(false)}
          onSaved={() => { setCreating(false); guests.reload(); }}
          onUseExisting={(g) => { setCreating(false); setViewing(g); }}
        />
      )}
      {viewing && <GuestProfile guest={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

function GuestForm({ onClose, onSaved, onUseExisting }) {
  const { run, busy, error, setError } = useMutation();
  const [form, setForm] = useState({
    full_name: "", phone: "", email: "", address: "", id_type: "", id_number: "",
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

      api.get(`/guests/duplicates?${params}`)
        .then((res) => { if (!cancelled) setMatches(res.data ?? []); })
        .catch(() => { if (!cancelled) setMatches([]); });
    }, 350);

    return () => { cancelled = true; clearTimeout(timer); };
  }, [form.phone, form.full_name, form.id_number]);

  async function submit(event, force = false) {
    event?.preventDefault();
    setBlocked(null);

    const body = Object.fromEntries(
      Object.entries(form).filter(([, v]) => v !== "")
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
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={busy}>
            {busy ? "Saving..." : "Add guest"}
          </Button>
        </>
      }
    >
      <form
        onSubmit={submit}
        className="guest-form-enter space-y-6"
      >
        <div className="relative overflow-hidden rounded-2xl border border-brand-200/70 bg-gradient-to-br from-brand-50 via-(--surface) to-(--surface) p-4 sm:p-5">
          <div className="flex items-start gap-3.5">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-100 text-brand-700 shadow-sm">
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
            <Input value={form.full_name} onChange={set("full_name")} required maxLength={100} />
          </Field>

          <Field label="Phone" required hint="Ten digits. Used to spot repeat guests.">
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

          <Field label="ID number" required hint={ID_HINTS[form.id_type] || "Choose an ID type first."}>
            <Input value={form.id_number} onChange={set("id_number")} required />
          </Field>

          <Field label="Address">
            <Textarea value={form.address} onChange={set("address")} rows={2} />
          </Field>
        </div>

        {/* Found while typing - before anything is saved. */}
        {matches.length > 0 && !blocked && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
            <div className="flex items-start gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
                <span className="text-lg">!</span>
              </span>
              <div>
                <p className="text-sm font-semibold text-amber-900">
                  {matches.length === 1 ? "Someone similar is already on file" : "People already on file who might be this guest"}
                </p>
                <p className="mt-1 text-xs text-amber-800">
                  Check these records before creating a new guest profile.
                </p>
              </div>
            </div>

            <ul className="mt-3 space-y-2">
              {matches.slice(0, 4).map((m) => (
                <MatchRow key={m.guest_id} match={m} onUse={() => onUseExisting(m)} />
              ))}
            </ul>
          </div>
        )}

        {/* Returned by the server when it refused the create. */}
        {blocked && (
          <div className="rounded-xl border border-red-200 bg-red-50/70 p-4">
            <div className="flex items-start gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-red-100 text-red-700">
                <span className="text-lg">!</span>
              </span>
              <div>
                <p className="text-sm font-semibold text-red-900" data-testid="duplicate-headline">
                  Possible duplicate guest — matched by {blockedBy(blocked.candidates)}
                </p>
                <p className="mt-1 text-xs text-red-800">
                  The server found guest records that may belong to this person.
                </p>
              </div>
            </div>

            <ul className="mt-3 space-y-2">
              {blocked.candidates.map((m) => (
                <MatchRow key={m.guest_id} match={m} onUse={() => onUseExisting(m)} />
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
const SIGNAL_LABELS = { id: "ID", phone: "PHONE", email: "email", name: "name" };

function matchSignals(match) {
  if (match.matched_on?.length) return match.matched_on;
  // Older API response without matched_on: fall back to the single best reason.
  return [match.match_type === "exact" ? "id" : match.match_type].filter(Boolean);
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
    <li className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
      <span className="min-w-0 text-sm text-slate-800">
        <span className="font-semibold">{match.full_name}</span>
        <span className="text-slate-500"> · {match.phone}</span>
        {match.booking_count > 0 && (
          <span className="text-slate-500"> · {match.booking_count} stay{match.booking_count === 1 ? "" : "s"}</span>
        )}
      </span>

      <span className="flex flex-wrap items-center gap-2">
        {matchSignals(match).length > 0 && (
          <span className="text-xs font-semibold text-slate-600" data-testid="match-label">
            Matched by {matchLabel(match)}
          </span>
        )}
        <Badge tone={match.confidence === "certain" ? "red" : "amber"}>{match.confidence}</Badge>
        <Button size="sm" variant="secondary" onClick={onUse}>Use this one</Button>
      </span>
    </li>
  );
}
