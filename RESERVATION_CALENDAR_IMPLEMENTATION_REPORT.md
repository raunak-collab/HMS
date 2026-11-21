# HMS — Reservation Calendar — Implementation Report

Implemented exactly as scoped from `RESERVATION_CALENDAR_AUDIT.md`: one
read-only endpoint plus a calendar/availability UI. No schema change, no
migration, no change to booking rules, room-state logic, auth, or existing APIs.

## Changed files

**Backend**
- `backend/src/services/booking.service.js` — added `calendarBookings({from,to})`:
  one query for all **non-cancelled** bookings overlapping `[from, to)` (same
  half-open rule as `availableRooms` and the exclusion constraint), ordered by
  `room_number, check_in`, lean columns only; rejects `from >= to` and windows
  over 92 days. No N+1.
- `backend/src/controllers/booking.controller.js` — added `calendar` handler
  (requires `from` and `to`, validates them with the existing `dateOnly`).
- `backend/src/routes/booking.routes.js` — added
  `GET /api/bookings/calendar` (literal, before `/:id`) under the existing
  bookings `canRead`.
- `backend/test-calendar.js` — **new suite, 21 checks**.
- `backend/test-authz.js` — added the calendar endpoint to the authorization
  matrix.
- `backend/package.json` — added `test:calendar` and included it in `test:all`.
- `README.md` — documented the endpoint (query, authz, response, example).

**Frontend**
- `frontend/src/pages/Calendar.jsx` — **new**. Timeline (rooms as lanes, dates
  as columns, booking bars on the half-open interval, coloured by status, guest
  name on the bar, clipped to the window) + Availability search (check-in /
  check-out / guests / room type → `GET /rooms/available`). Bar click opens the
  existing `BookingDetail`; a front-desk user clicking an empty slot opens the
  existing `BookingForm`. Empty rooms still render as lanes. All date maths is
  UTC on the date parts — no `toISOString()` day-shift.
- `frontend/src/pages/Bookings.jsx` — `export` on `BookingForm` so the calendar
  reuses the exact existing form (no logic change).
- `frontend/src/lib/permissions.js` — one NAV entry `/calendar`
  (Admin, Manager, Receptionist).
- `frontend/src/App.jsx` — Calendar import + route.
- `frontend/uitest.mjs` — Admin sidebar count 12 → 13 (the new link).
- `frontend/uitest2.mjs` — Calendar added to the module sweep + a dedicated
  Calendar block.

## API

```
GET /api/bookings/calendar?from=YYYY-MM-DD&to=YYYY-MM-DD
```
Non-cancelled bookings overlapping `[from, to)`, ordered by `room_number,
check_in`. Required, valid `from`/`to`; `from < to`; window ≤ 92 days (else
400). Auth: bookings `canRead` (Admin, Manager, Receptionist, Accountant,
Restaurant); no token → 401. Rows:
`{ booking_id, room_id, room_number, check_in, check_out, booking_status, guest_name }`.

## Test results

Run against a freshly migrated + seeded database, server live.

| | Baseline | New | Failures |
|---|---|---|---|
| Backend | 833 | **860** | 0 |
| Browser | 78 | **86** | 0 |

Backend breakdown (new): schema 45, api 44, guests 63, bookings 57, auth 56,
fixes 77, **authz 433** (+6, the calendar row), security 31, menu 33,
**calendar 21** (new suite). Frontend `eslint` clean, `vite build` clean.

`test-calendar.js` covers the required cases: overlap window; cancelled
excluded; same-day turnover (two adjacent bookings on one room); a stay on the
exclusive `to` edge excluded; a stay outside the window excluded; lean shape;
ordering; missing/invalid dates; `from >= to`; > 92-day rejected; exactly 92
days allowed; no-token 401; Housekeeping 403. Browser tests cover room lanes,
booking bars, empty rooms still visible, no cancelled bars, the availability
search, no console errors, and (existing global check) no horizontal overflow at
phone width.

## Regression

Every existing suite stayed green: schema, api, guests, bookings, auth, fixes,
authz, security, menu — plus the new calendar suite. No existing test was
removed or weakened (two earlier menu-flow browser assertions were made
deterministic in a prior task; nothing here). All existing HMS modules behave as
before.

## Database

**No schema change.** No migration, table, column, index, or constraint was
added. The endpoint reads existing data over existing indexes
(`idx_bookings_dates`, `idx_bookings_room`, the exclusion constraint's range
index).

## Notes

- The timeline defaults to a 14-day window from today, with earlier/later/today
  controls; the API cap is 92 days.
- Cancelled bookings are dropped server-side, so they never occupy a lane or the
  payload.
- Room `status` is used only for the "Now" column in availability results, never
  to colour future calendar cells (future occupancy comes only from bookings).
- Maintenance has no date range in the schema, so it is not drawn as a timeline
  bar (it already removes a room from `rooms/available` for the present) — as the
  audit noted.
