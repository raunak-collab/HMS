/**
 * Display formatting. Presentation only - never arithmetic.
 *
 * THE RULE THIS FILE EXISTS TO KEEP: money is calculated by the server, in
 * Postgres `numeric`. React formats what it is given and nothing more. The
 * moment a component adds two amounts together it has become a second
 * implementation of the billing rules, and the two will disagree.
 *
 * That is why the API sends amounts as STRINGS ("2000.00"): a JavaScript
 * number is a binary float, and 0.1 + 0.2 is 0.30000000000000004.
 */

const RUPEES = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
});

/** "2000.00" -> "₹2,000.00". Read-only: Number() is used for DISPLAY only. */
export function money(value) {
  if (value === null || value === undefined || value === "") return "—";
  const n = Number(value);
  return Number.isFinite(n) ? RUPEES.format(n) : String(value);
}

/** "2026-09-13" -> "13 Sep 2026". The API sends plain dates, never timestamps. */
export function date(value) {
  if (!value) return "—";
  const text = String(value).slice(0, 10);
  const [y, m, d] = text.split("-").map(Number);
  if (!y || !m || !d) return text;
  // Constructed in UTC and read in UTC, so the displayed day cannot drift.
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", {
    day: "2-digit", month: "short", year: "numeric", timeZone: "UTC",
  });
}

/** A TIMESTAMP (paid_at, created_at) genuinely is an instant, so show local time. */
export function dateTime(value) {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? String(value)
    : parsed.toLocaleString("en-IN", {
        day: "2-digit", month: "short", year: "numeric",
        hour: "2-digit", minute: "2-digit",
      });
}

/** Today as YYYY-MM-DD in LOCAL time - never toISOString(), which shifts. */
export function today(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Whole nights between two YYYY-MM-DD dates. */
export function nights(checkIn, checkOut) {
  if (!checkIn || !checkOut) return 0;
  const a = Date.parse(`${String(checkIn).slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${String(checkOut).slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(a) && Number.isFinite(b)
    ? Math.round((b - a) / 86_400_000)
    : 0;
}

/** Colour per status, shared by every screen so a badge means one thing. */
export const STATUS_TONE = {
  // rooms
  Available: "green", Reserved: "amber", Occupied: "blue",
  Cleaning: "violet", Maintenance: "red",
  // bookings
  Confirmed: "amber", CheckedIn: "blue", CheckedOut: "slate", Cancelled: "red",
  // payments
  Completed: "green", Pending: "amber", Failed: "red", Refunded: "violet",
  // food
  Preparing: "blue", Served: "green",
  // housekeeping / maintenance
  InProgress: "blue", Open: "red", Resolved: "green",
  // generic
  Active: "green", Inactive: "slate", Disabled: "red", Discontinued: "slate",
};
