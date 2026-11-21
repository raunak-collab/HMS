# HMS — Reservation Calendar / Room Availability Audit (no code changed)

Audit only, ahead of a Reservation Calendar / Room Availability feature.
Nothing was modified. The booking and room implementation is the source of
truth.

**Headline:** both target experiences are already backed by existing, indexed
endpoints. The availability search is a finished API today; the room-wise
timeline is a client-side render over one existing query plus the room list.
No schema change is needed. The only backend gap worth closing is that the
booking list is **paginated** (max 100 rows) and can only filter to one exact
status — a dedicated lean "calendar window" read is the one recommended
addition, and even that is optional.

---

## What already exists

**1. Availability search — already a complete API.**
`GET /api/rooms/available?check_in=&check_out=&capacity=&room_type=`
(`availableRooms` in `room.service.js`) already does exactly the "check-in →
check-out → guests → available rooms" UX:
- excludes rooms in `Maintenance` and rooms with an unresolved maintenance
  ticket,
- filters by `capacity` (this is the "Guests" input) and optional `room_type`,
- excludes any room with a **non-cancelled** booking overlapping the window,
  using the half-open `check_in < $2 AND check_out > $1` test — the *same* rule
  as the database exclusion constraint, so the API and the DB cannot disagree,
- rejects `check_out <= check_in` with a 400,
- orders by price then room number.
It is already wired into the booking form's "3. Which room?" step in
`Bookings.jsx` (`GET /rooms/available`), so the availability UI pattern exists
and works.

**2. Room-wise timeline — already queryable.**
`GET /api/bookings` (`listBookings`) **already accepts a date window** with
overlap semantics:
```sql
AND ($4::date IS NULL OR b.check_out > $4)   -- ?from
AND ($5::date IS NULL OR b.check_in  < $5)   -- ?to
```
plus optional `?room_id` and `?status`. Each row already carries everything a
timeline bar needs: `booking_id, room_id, room_number, room_type, check_in,
check_out, booking_status, nights, guest_name, guest_phone`. So
`GET /api/bookings?from=2026-09-20&to=2026-09-25` returns every stay overlapping
that window in one query. `GET /api/rooms` supplies the lanes (one row per
room, including empty ones). `GET /api/rooms/stats` gives the "now" status
counts.

**3. Correct availability semantics already enforced.**
Half-open `[check_in, check_out)` intervals mean same-day turnover is allowed
(a guest leaving on the 23rd and another arriving on the 23rd do not clash),
enforced by the `btree_gist` EXCLUDE constraint and mirrored by both
`availableRooms` and the `from/to` overlap filter. Cancelled bookings are
excluded from availability. This is already tested (`test-schema.js`:
"10-13 blocks 11-12", "10-13 ALLOWS 13-15 same-day turnover", "a CANCELLED
booking does not block the room").

**4. Frontend pages to extend.**
- `Bookings.jsx` — already lists bookings with a status filter and contains the
  availability-driven room picker (reusable pattern for the search UX).
- `Rooms.jsx` — already lists rooms, room stats tiles, and status badges (the
  natural home, or a sibling, for a timeline).
- Shared UI kit (`ui.jsx`: `Card`, `Table`, `Badge`, `PageHeader`) and
  `format.js` (`date`, `nights`, UTC-safe date handling) already exist.

**5. Indexes — already sufficient.**
`idx_bookings_dates (check_in, check_out)`, `idx_bookings_room (room_id)`,
`idx_bookings_status`, plus the `btree_gist` exclusion constraint's own range
index. The window/overlap and per-room queries are all indexed. Rooms are a
tiny table scanned trivially.

**6. Authorization — already correct for this feature.**
- `GET /api/bookings` (incl. `from/to`): Manager, Receptionist, Accountant,
  Restaurant (+Admin).
- `GET /api/rooms`, `GET /api/rooms/available`, `GET /api/rooms/stats`: all
  staff (+Admin).
- Creating a booking from the calendar would use `POST /api/bookings`:
  front desk = Manager, Receptionist (+Admin).
Manager and Receptionist both already have full read access to bookings, rooms
and availability, and both can create bookings. No new authorization is needed.

---

## What is missing

Nothing at the data or availability-logic layer. The gaps are presentation and
two small query conveniences:

1. **No calendar/timeline UI** — there is no room-wise grid rendering bars
   across dates. It has to be built (client-side) from the data above.
2. **Booking list is paginated** (`limit` default 20, **max 100**). A busy
   window across many rooms could exceed 100 bookings, so a naive
   `?from&to` calendar would silently truncate. Today the client would have to
   page through, which is clumsy for a calendar.
3. **The list filters to one exact status only** — there is no "exclude
   Cancelled" option, so a calendar must drop cancelled rows client-side (they
   otherwise consume the 100-row budget).
4. **No standalone availability-search screen** — the availability API is only
   reachable through the new-booking modal; there is no dedicated "find me a
   room" page.
5. **Maintenance has no date range** — a maintenance ticket is open/resolved
   with no from/to, so a "blocked for maintenance" bar cannot be drawn as a
   date-bounded span; maintenance is a *now* state only (see edge cases).

---

## Recommended API / query changes

**Preferred: one small read-only endpoint for the timeline.**
```
GET /api/bookings/calendar?from=YYYY-MM-DD&to=YYYY-MM-DD
```
Returns, in a single unpaginated response, every **non-cancelled** booking
overlapping `[from, to)` with a lean shape:
```jsonc
{ booking_id, room_id, room_number, check_in, check_out, booking_status, guest_name }
```
ordered by `room_number, check_in`. This removes the 100-row cap for the
calendar, drops cancelled rows server-side, and keeps the whole timeline to
**two requests** (`/rooms` for lanes + `/bookings/calendar` for bars) — no
N+1. It reuses the exact overlap predicate already in `listBookings` and
`availableRooms`, so it introduces no new availability logic. Require `from`
and `to`, cap the span (e.g. ≤ 92 days) to bound the response, and gate it with
the existing bookings `canRead`.

**Lighter alternative (no new endpoint):** extend `listBookings` with a
`status_not=Cancelled` (or `include_cancelled=false`) flag and let the calendar
pass `limit=100` with paging. Works, but keeps the pagination-stitching and
client-side cancel-filtering the dedicated endpoint avoids. **Recommendation:
the dedicated `bookings/calendar` read.**

**Availability search:** no change. `GET /api/rooms/available` already returns
exactly what the search UX needs. (If desired, map the "Guests" field straight
to the existing `capacity` parameter.)

Both options are **read-only**; no change to booking creation, room-state, or
any business rule.

---

## Recommended frontend changes

1. **Reservation calendar view** — a room-wise timeline: rooms down the left
   (from `GET /rooms`), dates across the top, and a bar per booking spanning
   `check_in → check_out` (from `GET /bookings/calendar?from&to`). Colour bars
   by `booking_status` using the existing `STATUS_TONE` map (Confirmed→amber,
   CheckedIn→blue, CheckedOut→slate; hide Cancelled). Clip bars that run past
   the window edges. Build with the existing UI kit; add it as a tab/section on
   `Rooms.jsx` or a new `/calendar` route. Clicking a bar can open the existing
   booking detail; clicking an empty slot can pre-fill the existing new-booking
   modal (front-desk only).
2. **Standalone availability search** — lift the booking form's room-picker
   into a small dedicated screen: check-in, check-out, guests → a list of
   available rooms from `GET /rooms/available`. Pure reuse of an existing
   pattern and endpoint.
3. Navigation/permission entry (if a new `/calendar` route is added) reusing the
   existing single `NAV` permission table — roles Admin, Manager, Receptionist
   at minimum (see authorization).

No new UI framework, no new design system — the calendar grid is layout over
existing components.

---

## Authorization

No change required. Reads use the existing guards:
- timeline / calendar read → bookings `canRead` (Manager, Receptionist,
  Accountant, Restaurant, +Admin); a new `/bookings/calendar` should use the
  same guard.
- availability search / room list → all staff (+Admin).
- creating a booking from the calendar → `POST /bookings` = front desk
  (Manager, Receptionist, +Admin) — unchanged.
Manager and Receptionist already have everything this feature needs. The
frontend hiding a control is not authorization; the server stays the authority,
exactly as the rest of HMS.

---

## Tests

- **Backend (if `bookings/calendar` is added):** window returns only bookings
  overlapping `[from, to)`; a stay entirely before/after is excluded; a stay
  spanning the whole window is included; **cancelled bookings are excluded**;
  same-day turnover shows two adjacent bookings on one room without overlap;
  missing/invalid `from`/`to` → 400; an over-long span → 400; authz row (allow
  Manager/Receptionist/Accountant/Restaurant, 403 Housekeeping — matching the
  bookings read matrix; 401 no token).
- **Availability (already covered, extend if needed):** `available` excludes an
  overlapping non-cancelled booking, includes it after cancellation, respects
  `capacity`/`room_type`, and honours the checkout-day turnover boundary. Some
  of this is already asserted in `test-bookings.js`/`test-schema.js`.
- **Frontend (browser):** calendar renders one lane per room including empty
  rooms; a booking bar appears in the right lane spanning the right dates;
  cancelled bookings do not render; the availability search returns rooms for a
  free window and none for a fully-booked one; empty states; no console errors;
  no horizontal overflow at phone width.
- **Regression:** full existing suite must stay green (current baseline
  833 backend / 78 browser, 0 failures).

---

## Whether schema changes are needed

**No.** Every field the calendar and availability search need is already stored
(`bookings.check_in/check_out/booking_status/room_id`, `rooms.*`), the overlap
logic already exists in two places, and the required indexes
(`idx_bookings_dates`, `idx_bookings_room`, the exclusion constraint's range
index) are already present. No new table, column, index, constraint, or
migration.

---

## Important edge cases

1. **Checkout is a turnover day.** Intervals are half-open `[check_in,
   check_out)`; render a bar as ending *at* checkout, not filling the checkout
   day, so a same-day arrival in the same room sits flush against it without
   visual overlap. This matches the exclusion constraint and `availableRooms`.
2. **Cancelled bookings** must not appear as occupancy (and must not block
   availability). Exclude them — server-side in the recommended endpoint.
3. **Room status is "now", not a forecast.** Do not colour future calendar
   cells from `rooms.status`; a room currently `Cleaning` or `Occupied` says
   nothing about next week. Future occupancy comes only from bookings.
4. **Maintenance has no date range.** A maintenance ticket is open/resolved with
   no from/to, so it cannot be drawn as a date-bounded bar. It is a present-day
   block (and `availableRooms` already excludes such rooms *now*); represent it
   as a room-level indicator, not a timeline span, or note it as out of scope.
5. **Bars crossing the window edge** — a stay starting before `from` or ending
   after `to` is returned by the overlap query; clip it to the visible range.
6. **Dates are plain `YYYY-MM-DD` strings** (the DB type parser returns them as
   text). Render them as calendar dates with no timezone conversion — use the
   existing UTC-safe helpers in `format.js`, never `new Date(...).toISOString()`,
   which shifts the day.
7. **Empty rooms and newly added rooms** need a lane even with zero bookings —
   drive lanes from `GET /rooms`, not from the set of booked rooms.
8. **Response size / span cap** — bound the window (e.g. ≤ 3 months) so the
   calendar query and payload stay small; the indexes make the query itself
   cheap regardless.
9. **Overlapping bookings on one room** should never occur (the DB forbids it),
   but the renderer should degrade gracefully (stack/flag) rather than assume
   one bar per row per day, so a data anomaly is visible rather than hidden.

---

### Suggested scope when implementation is approved (not done here)

1. Optional `GET /api/bookings/calendar?from&to` (lean, non-cancelled,
   unpaginated, span-capped) reusing the existing overlap predicate + bookings
   `canRead`.
2. Frontend timeline view (rooms × dates) + a standalone availability-search
   screen, both from existing endpoints and the existing UI kit.
3. Tests: window/overlap/cancelled/turnover + authz row + browser render.
4. README: document the one new endpoint if added.

No schema change, no new business rules, no auth changes. Stopping at the audit.
