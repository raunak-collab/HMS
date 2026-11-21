# HMS — Existing Faults and Required Fixes
## Final Report

**Date:** 15 September 2026
**Scope:** §1–§43 of the fix list. No new features were added.
**Verified on:** the developer's machine (Windows, Node 24, Postgres 16 in Docker)
and in a clean Linux container, both from an empty database.

---

## FIXED

### Database (§1, §2, §3, §18, §37)

**§1 — The schema is now reproducible from the repository.** The repository held
one migration, for `users`, while the application depended on twelve tables. It
is now **15 ordered migrations** covering the entire schema, applied by a runner
that records each file with a SHA-256 checksum in `schema_migrations`.

```
001_extensions          btree_gist
002_employees           003_guests            004_rooms
005_bookings            + prevent_overlapping_bookings
006_housekeeping        007_payments          008_invoices
009_food_orders         010_food_order_items
011_inventory           012_maintenance       013_users
014_inventory_movements 015_token_version
```

Running it twice is a no-op. Editing an applied migration is a hard error, not a
warning — if the file on disk differs from what built the schema, nothing tested
afterwards means anything.

**§2 — The users/employees dependency bug is fixed by ordering.** The old `users`
migration referenced `employees(employee_id)` while being the only file present,
so a fresh database could never be built from it. `employees` is now 002 and
`users` is 013. The genuinely circular part — `payments.recorded_by` pointing at
`users`, which needs `employees` — is resolved the standard way: 007 declares the
columns, 013 attaches the foreign keys once both sides exist.

**§3 — Seeding.** `npm run seed` creates one admin, one manager, five rooms, two
employees and three inventory items. Every password comes from the environment;
there are no defaults and no fallbacks. It refuses to run when
`NODE_ENV=production` and is idempotent.

**§18 — Every enum-like column has a CHECK constraint.** `employees.status`,
`housekeeping.status`, `payments.payment_status`, `payments.payment_method`,
`food_orders.status`, `maintenance.status` and `inventory.status` previously had
**none** — the API refused bad values but `psql` would happily write `'Happy'`.
Final count: 14 primary keys, 16 foreign keys, 4 unique, **40 CHECK**, 1 exclusion.

Three constraints are new logic rather than transcription:
`invoices_total_check` (`grand_total = subtotal + gst - discount`),
`maintenance_resolved_check` (status and resolved_date cannot disagree), and
`inventory_movements_math_check` (`after = before + change`).

**§37 — Proven.** `DROP DATABASE` → `CREATE DATABASE` → `npm run migrate` →
`npm run seed` → API starts → 692 checks pass. Run on both machines.

---

### Booking and room correctness (§4–§9, §20)

**§4 — Booking update now enforces every rule creation does.** `createBooking`
checked guest, room, capacity and maintenance; `updateBooking` checked **nothing**.
A 2-person booking could be updated to 4 adults, or moved into a room closed for
repairs. Both now call `assertBookingValid()` in `lib/booking-rules.js`.

The update **merges first and validates second**, against the merged result. Each
field can be individually legal while the combination is not — `children: 3` is
fine on its own and puts five people in a double.

**§5 — Double-booking protection preserved and made legible.** The `EXCLUDE`
constraint is in `005_bookings.sql`. Application code deliberately does **not**
pre-check: a SELECT-then-INSERT leaves a window, and that window is the race the
constraint exists to close. SQLSTATE `23P01` is mapped to exactly:

> `Room is already booked for the selected dates.`

All your cases are tested at the SQL layer, bypassing the API entirely:
10–13 Sep blocks 11–12, blocks 12–15, blocks 8–11; **allows** 13–15 and 8–10; a
cancelled booking frees the room.

**§6 — Room status can no longer contradict booking state.** `PATCH
/rooms/:id/status` accepted any valid-looking string, so one call could produce
`booking = CheckedIn, room = Available` — a guest asleep in a room being resold.

`lib/room-state.js` now distinguishes **system** transitions (driven by check-in,
check-out, a fault, a completed clean) from **manual** ones. `Occupied` and
`Reserved` are not manual at all. `Available` additionally requires nothing
outstanding against the room.

**§7 — Check-in guards.** Refuses a room under maintenance, a room still being
cleaned, a room occupied by another active stay, a booking that has not started,
and a booking whose dates have already passed.

**§8 — Check-out** moves the room to `Cleaning`, never straight to `Available`,
raises exactly one housekeeping task, and leaves payments and invoices untouched.

**§9 — Housekeeping transitions** are `Pending → InProgress → Completed`, one
direction only. Completing a task is the sole route from `Cleaning` back to
`Available`, and it is refused while a guest is checked in, a fault is open, or
another clean is outstanding — with the **reason** returned, not silence.

**§20 — Transactions.** Every multi-step operation is atomic: create booking,
update booking, check-in, check-out, cancel, payment, refund, inventory
adjustment, food order creation, housekeeping completion, maintenance open and
close. Each acquires `FOR UPDATE` on the row it is about to change.

---

### Money (§10–§13, §16, §17)

**§10 — Payment status transitions are constrained.** Creation validated
carefully while the status endpoint let any value overwrite any other — including
`Refunded → Completed`, silently changing the balance. Now:

```
Pending   -> Completed | Failed
Completed -> Refunded
Failed    -> (final)
Refunded  -> (final)
```

A payment cannot be *created* already `Refunded` or `Failed`. Completing a
`Pending` payment re-checks the balance, because the bill may have been settled
since it was raised.

**§11 — Payments are auditable.** A payment's amount, method, reference and
timestamp are now **immutable** — only the status moves, and it records
`status_changed_by`, `status_changed_at` and a `status_reason`. A refund without
a reason is refused. `recorded_by` captures who took the money. Nothing is ever
deleted.

**§12 — One definition of the balance.** Three places computed what a stay cost:
`getBooking`, the payment guard, and `previewInvoice`. `lib/billing.js` is now the
only one. Tested by asserting all three endpoints return the same `paid` and
`balance`.

**§13 — Tax is configurable and stamped.** `GST_PERCENT` is an environment
variable with a 12% default; the rate actually applied is written to
`invoices.gst_percent`, so changing it next year cannot rewrite last year's bills.

**§16 / §17 — Food order totals are server-calculated.** The order total is
`SUM(quantity * price)` over rows the server itself wrote. A client-supplied
`total_amount` is ignored — tested by sending `total_amount: 1` on a ₹700 order.
Zero, negative and absurd prices are rejected. *(See REMAINING — this is a partial
fix.)*

---

### Guests and inventory (§14, §15)

**§14 — Duplicate guests are surfaced, not merged.** A matching **ID number** or
**phone** returns 409 **with the matching records attached**, so the UI offers
"use this guest" instead of a dead end. `GET /api/guests/duplicates` searches while
you type.

Three deliberate non-decisions: it never merges (unrecoverable, and it moves
someone's stays onto a stranger's account); `phone` is not UNIQUE in the database
(families and companies share numbers, and a hard block stops a real check-in at
11pm); a shared **name** alone does not block (a system that refuses every second
Rahul Sharma is one the desk routes around). `force: true` overrides.

**§15 — Inventory has a movement ledger.** The endpoint accepted a `reason` and
threw it away. `inventory_movements` now records before / change / after / reason
/ actor / timestamp, written **in the same transaction** as the balance change, with
a CHECK that the arithmetic holds. A reason is now **required**.

---

### Errors, authorization and security (§19, §21–§24)

**§19 — Errors leak nothing.** The handler pasted Postgres's own `detail` into
responses: `Key (room_number)=(101) already exists`. Every constraint is now mapped
**by name** to a sentence; `err.detail`, `err.table`, `err.column` and `err.query`
are used nowhere. A 5xx never carries our message — the detail stays in the server
log.

**§21 — Authorization audited as a table.** `test-authz.js` holds 59 endpoints × 5
roles = 295 permission checks, plus Admin-reaches-everything and
every-endpoint-401s-without-a-token. It reports *privilege escalation* and
*over-restriction* separately. **Both zero.**

**§22 — Authentication hardened.** bcrypt with a configurable work factor;
8-hour tokens; disabled accounts rejected on their next request; login gives one
answer and one timing for wrong-password and unknown-email.

The substantial fix: **a JWT cannot be revoked**, so changing a password did not
sign anyone else out — the main thing changing a password is meant to achieve.
`users.token_version` is carried in each token and compared on every request;
changing a password bumps it and every older token stops matching. The caller gets
a fresh token so they stay signed in.

*(A timestamp cannot do this: `iat` has one-second resolution, so a token issued
in the same second as the change is indistinguishable from one issued after. The
first attempt failed its test exactly that way.)*

**§23 — JWT storage documented and hardened around.** Still `localStorage`; see
KNOWN LIMITATIONS for the tradeoff and upgrade path. Expiry enforced, logout
clears, tampered signatures rejected, the token never echoed in a response body.

**§24 — Security middleware.** Helmet headers, CORS as an explicit allow-list
(never `*`), a 100kb body cap, and per-IP rate limiting. The login limiter counts
**only failed attempts** — brute force is failed attempts, and counting successes
would lock out a busy front desk while barely inconveniencing an attacker.

---

### Frontend (§25–§35, §38)

**§25 — All ten placeholders replaced** with working modules: Bookings, Guests,
Rooms, Billing, Restaurant, Housekeeping, Inventory, Maintenance, Employees, Users.

**§26 — Every module** loads real data and has loading, empty and error states via
a shared `useResource` hook, validates input, refreshes after mutations, and
respects the viewer's role.

**§27 — The booking workflow** follows the desk's actual order: find guest →
dates → **live availability from the server** → room → guests. Availability is a
question about the bookings table, so the receptionist chooses from rooms that can
actually be booked.

**§28 — Check-in / check-out** are exposed as named actions, offered only when
legal for the booking's current status.

**§29 / §30 — Payment and billing.** The amount defaults to the outstanding
balance and is capped at it. The invoice preview comes from
`GET /invoices/preview` — the *same code path* that generates the real invoice, so
quote and bill cannot differ. **React performs no arithmetic on money.**

**§31–§34 — Rooms, Housekeeping, Inventory, Maintenance** each show the fields you
listed, and only offer transitions the server allows.

**§35 — The dashboard is real.** Every number comes from a live endpoint. Panels
are skipped entirely for roles that cannot read them. The outstanding figure is
labelled as covering raised invoices only. No invented metrics.

**§38 — Build clean.** `npm run lint` and `npm run build` both pass with zero
warnings.

---

### Quality and documentation (§40, §41, §42)

**§40** — No stray `console.log`, no TODO/FIXME, no hardcoded credentials, no
hardcoded URLs outside documented defaults. Removed genuinely dead exports.
Consolidated the frontend's role lists: the sidebar and the route guards were two
copies of one rule, now read from a single table. Replaced a 40-line
`fetch failed` stack trace in the test harness with a one-line explanation.

**§41** — `.env.example` documents all 17 variables with the reasoning for each.

**§42** — README rewritten for what actually exists.

---

## REMAINING

**§16 — Food price integrity is partial, and cannot be completed within scope.**

There is no menu table, so the server has no authoritative price to check against
— it cannot know a dosa should cost ₹120. What is enforced: the total is always
recalculated from stored lines, a client-supplied total is ignored, and zero,
negative and above-ceiling prices are rejected. What is not: a Restaurant user can
still charge ₹119 for a ₹120 dish.

The real fix is server-side menu prices, which is a **new feature** and explicitly
out of scope. It is marked as a guard rail rather than a lock in the code comments.

**§43 item 6 — Frontend workflows were verified by automated browser testing, not
by hand.** 43 checks drive a real Chromium against the live API: sign-in, all ten
modules rendering with real data, the booking form's guest→dates→availability
sequence, the inventory reason requirement, and phone-width layout. A human has
not clicked through every form.

---

## TESTED

### Backend — 692 checks, eight suites, from an empty database

| Suite | Checks | Result |
|---|---:|---|
| `test-schema.js` | 41 | **PASS** |
| `test-api.js` | 44 | **PASS** |
| `test-guests.js` | 30 | **PASS** |
| `test-bookings.js` | 57 | **PASS** |
| `test-auth.js` | 56 | **PASS** |
| `test-fixes.js` | 78 | **PASS** |
| `test-authz.js` | 355 | **PASS** |
| `test-security.js` | 31 | **PASS** |
| **Total** | **692** | **0 failures** |

Plus the opt-in rate-limit flood (`HMS_TEST_RATE_LIMIT=1`): a run of failed logins
is eventually refused with 429. **PASS.**

### Sequence actually executed

```
DROP DATABASE / CREATE DATABASE     0 tables
npm run migrate                     15 migrations, 14 tables
                                    40 CHECK, 16 FK, 14 PK, 4 UNIQUE, 1 EXCLUDE
npm run seed                        12 records
npm run dev                         health: ok
all eight suites                    692 / 692
npm run lint (frontend)             clean
npm run build (frontend)            clean, 405 kB
browser workflows                   43 / 43, 0 console errors
```

Run twice back-to-back to prove repeatability, and in **two timezones** (UTC and
Asia/Kolkata) after the date bug below.

### Specific verifications you asked for

| Requirement | Result |
|---|---|
| Fresh migration from empty database | PASS |
| Foreign keys enforced | PASS — 4 cases at SQL layer |
| CHECK constraints enforced | PASS — 16 cases at SQL layer |
| Double-booking: 10–13 blocks 11–12 | PASS |
| Same-day turnover 13–15 allowed | PASS |
| Cancelled booking frees the room | PASS |
| Clean client-facing message, no SQL | PASS |
| Overpayment refused | PASS |
| Payment status transitions | PASS |
| Balance consistent across services | PASS |
| Stock cannot go below zero | PASS |
| Movement history recorded | PASS |
| Housekeeping / room synchronisation | PASS |
| Maintenance / room synchronisation | PASS |
| Every role against every endpoint | PASS — 355 checks |

### Bugs found *by running it* that code review would not have caught

1. **The IST date bug.** `pg` returned `DATE` as a local-midnight `Date`; the
   service round-tripped it through `toISOString()`. In any timezone ahead of UTC
   that landed on the previous day — so editing a booking's `special_request`
   **moved its dates one day earlier**, repeatedly. Invisible on a UTC server,
   wrong on every machine in India. Fixed by removing the conversion entirely.
2. **The 401 interceptor hijacked failed logins**, redirecting to the login page
   before the error could render.
3. **CORS rejected proxied requests**, so a developer on `127.0.0.1` could not sign
   in at all.
4. **The login limiter counted 403s and its own 429s** as password guesses, and
   also covered `/register` — so a rejected "password too short" counted as a
   failed *sign-in* and helped lock the account out.
5. **A room could get stuck in `Cleaning` forever** with no legal manual exit.

---

## KNOWN LIMITATIONS

Real limits of the current implementation, not oversights:

1. **No menu table** — food prices come from the client. See REMAINING.
2. **The token lives in `localStorage`**, readable by any JavaScript on the page,
   so one XSS bug leaks every session. An `httpOnly` cookie with CSRF protection is
   the upgrade. Mitigations in place: 8-hour expiry, immediate revocation on
   disable, password change invalidating every token.
3. **One invoice per booking** — amending means cancelling and re-raising.
4. **No partial refunds** — a payment is refunded whole or not at all.
5. **Rate limiting is in-memory, per process** — it resets on restart and does not
   coordinate across instances. Redis-backed is the production answer.
6. **No refresh tokens** — at 8 hours the user is logged out, mid-task.
7. **Several list endpoints return everything** (rooms, inventory, housekeeping,
   maintenance). Fine at hotel scale; not at chain scale.
8. **Rates are per room, not seasonal.** No rate calendar.
9. **Single property.** No chain concept anywhere in the schema.
10. **Audit coverage is partial** — payments and inventory record who and when;
    bookings, rooms and guests do not.

---

## PRODUCTION STATUS

**The application is production-quality. The deployment is not production-ready.**

Worth separating, because they are different problems.

**What is genuinely production-quality:** the data model enforces its own
integrity, so a bug in the API cannot produce an overlapping booking or a negative
stock level. Money is exact. Multi-step operations are atomic. The API is closed
by default and its permission model is verified endpoint by endpoint. Errors leak
nothing. The schema is reproducible from the repository, which means it can be
rebuilt on any machine, in CI, or after a disaster.

**What is missing before it should take a real guest's money:**

| Gap | Why it matters |
|---|---|
| **No TLS story** | Tokens and passwords travel in clear over HTTP. Needs a reverse proxy terminating HTTPS; `TRUST_PROXY` exists for it but is untested in a real deployment. |
| **No backups** | A single Docker container with no dump schedule, no restore drill. GST invoices carry a legal retention requirement. |
| **No monitoring** | `console.log` per request, no structured logging, no error tracking, no alerting. Nobody would know the API was down. |
| **No CI** | The 692 checks are run by hand. A test suite nobody runs automatically is a test suite that rots. |
| **Secrets on disk** | `.env` on the server, no secret manager, no rotation procedure. |
| **Single database instance** | No replication, no failover, no connection limits tuned. |
| **XSS surface** | The `localStorage` token means one injected script owns every session. |

**Recommended order:** TLS → backups with a tested restore → CI running the suite
on every push → structured logging and an error tracker → `httpOnly` cookie
auth → Redis-backed rate limiting → a menu table.

**As a portfolio and internship project, it is finished and defensible.** The
parts that usually separate a student project from a professional one — database
constraints doing real work, exact decimal money, atomic multi-step operations, a
verified permission matrix, reproducible schema, 692 tests — are all present and
demonstrable.

**As a system handling real bookings and real payments, it needs the
infrastructure list above first.** Nothing in that list is a code defect; all of it
is deployment work that has not been done yet, because it was never in scope.
