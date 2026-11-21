# HMS — Role Hierarchy & Permission Audit

An audit of the existing authorization system. No new feature, no auth
redesign, no database change. The question is narrow: **does the current
permission model make sense for a real (small/independent) hotel, and is
anything mis-scoped enough to justify a change?**

Method: the matrix below is read straight from the code that actually enforces
it — the `requireRole(...)` guards in `backend/src/routes/*.routes.js` and the
`requireRole` middleware — not from documentation or assumption. The frontend
(`permissions.js` NAV, `App.jsx` route guards, and per-page action gating) and
the authorization tests (`test-authz.js`, `test-auth.js`) were cross-checked
against it.

**One fact governs the whole matrix:** the middleware grants **Admin every
route implicitly** —

```js
if (req.user.role === "Admin" || allowed.includes(req.user.role)) return next();
```

So Admin is a superuser by design and is never listed on a route. Everything
below describes the *other five* roles; Admin = full access everywhere unless
noted.

---

## CURRENT ROLE HIERARCHY (actual)

```
ADMIN            superuser — passes every guard; sole user/role administrator
  │
MANAGER          runs the whole hotel; everything operational; can VIEW users
  │              but cannot create/modify them; cannot delete employees
  ├── RECEPTIONIST   front desk: guests, bookings, check-in/out, payments,
  │                  invoices, food-order creation, room status
  ├── HOUSEKEEPING   rooms status, cleaning tasks, maintenance, inventory
  ├── RESTAURANT     menu management, food orders, inventory consumption
  └── ACCOUNTANT     read-heavy financial role: payments (incl. refunds),
                     invoices, and read access to the operational data behind them
```

This already matches the conceptual hierarchy in the brief. The two places
Admin and Manager genuinely diverge — user administration and employee deletion
— are exactly the "system/destructive" line the brief said to hold above
Manager.

---

## CURRENT PERMISSION MATRIX (actual, from the route guards)

Legend: **C** create · **R** read/list/get · **U** update · **D** delete ·
**S** state/approve op (status change, check-in/out, adjust, availability).
Admin = full (C R U D S) on every module and is omitted from each cell.

| Module | Manager | Receptionist | Housekeeping | Restaurant | Accountant |
|---|---|---|---|---|---|
| **Users** (`/auth/users`, register) | R (view only) | — | — | — | — |
| **Employees** | C R U | — | — | — | — |
| **Guests** | C R U D | C R U | — | — | R |
| **Rooms** | C R U D + S(status) | R + S(status) | R + S(status) | R | R |
| **Bookings** | C R U | C R U | — | R | R |
| **Check-in / Check-out / Cancel** | ✓ | ✓ | — | — | — |
| **Payments** | C R + S(refund/fail/complete) | C R | — | — | C R + S(refund/fail/complete) |
| **Invoices** | R + generate | R + generate | — | — | R + generate |
| **Housekeeping tasks** | C R U D | C R | C R U (start/complete) | — | — |
| **Restaurant orders** | C R + S(status) | C R | — | C R + S(status) | R |
| **Menu** (categories/items) | C R U + S(avail/retire) | R | — | C R U + S(avail/retire) | R |
| **Inventory** | C R U D + S(adjust) | — | C R U + S(adjust) | R + S(adjust) | R |
| **Maintenance** | C R U D | C R | C R U (resolve) | C R | C R |
| **Dashboard** | full operational overview | bookings/tasks/money panels | rooms/tasks/stock panels | bookings/stock panels | bookings/money/stock panels |

Notes on the granularity the API actually distinguishes:

- **User administration is split**: `GET /auth/users` = Manager+Admin (view);
  `POST /auth/register` and `PUT /auth/users/:id` (create / change role /
  disable) = **Admin only**. The first-ever user bootstraps as Admin.
- **Payment status vs creation is split**: anyone who can take a payment
  (Manager, Accountant, Receptionist) can create one, but **only Manager and
  Accountant can refund/fail/complete** it. Receptionist cannot reverse money.
- **Menu read is broader than menu manage**: read = Manager/Restaurant/
  Receptionist/Accountant; manage = Manager/Restaurant only.
- **Dashboard** panels are gated per-panel on the frontend (`canSeeMoney`,
  `canSeeStock`, `canSeeTasks`, `canSeeBookings`) and every underlying endpoint
  re-checks the role server-side, so the panels never show data the role can't
  fetch.

---

## RECOMMENDED PERMISSION MATRIX

After evaluating each cell against the business model for a small independent
hotel (the brief's own framing), **the recommended matrix is identical to the
current one.** Every role already sits inside the "expected" area the brief
described and outside every "should NOT" area:

- **Receptionist** holds no Users, Employees, Menu-management, Inventory, or
  config rights. ✔ compliant
- **Housekeeping** holds no Bookings, Payments, Invoices, Users, Menu, or
  Employees rights. ✔ compliant
- **Restaurant** holds no booking management, check-in/out, Users, Employees,
  or accounting rights. ✔ compliant
- **Accountant** holds no room management, check-in/out, Housekeeping,
  Menu-management, Users, or Employees rights. ✔ compliant
- **Manager** can run every operational module without Admin. ✔ compliant
- **Admin** is a superuser but is *not required* for daily operations (Manager
  is self-sufficient), which is exactly the recommended posture. ✔ compliant

So the recommended matrix is presented as: **keep the current matrix.**

---

## DIFFERENCES

| Role | Module | Current | Recommended | Why | Risk |
|---|---|---|---|---|---|
| — | — | — | *no change* | The current matrix already equals the recommended matrix for every role/module. | — |

There are **no differences that justify a code change.** The items below were
considered and deliberately left as-is; each is classified per the brief.

### Considered-and-kept (with classification)

| # | Item | Classification | Decision & reasoning |
|---|---|---|---|
| 1 | Menu **read** for Receptionist & Accountant | Reasonable | KEEP. Receptionist needs live prices to take room-service orders; Accountant needs them for billing/revenue visibility. The order form and billing screens consume this read. Removing it would break those flows. |
| 2 | Receptionist can **create food orders** | Required | KEEP. Front desk taking a room-service order by phone is core front-desk work. They still cannot advance kitchen status. |
| 3 | Manager & Accountant can both **create and refund** payments | Questionable | KEEP. A strict enterprise SoD would split "record" from "refund". For a small hotel this is the intended model, and the meaningful control already exists: **Receptionist (who most often collects cash) cannot refund** — reversal is held by Manager/Accountant. |
| 4 | **Physical deletes** by Manager (guest, room, housekeeping, maintenance, inventory) | Questionable | KEEP. All are guarded server-side against destroying history — a guest with bookings, a room in use, an inventory item with movements, and a completed housekeeping task all refuse deletion (asserted by existing tests). Only records with no history can be removed. |
| 5 | Employee **delete** = Admin only; user create/modify = Admin only | Required | KEEP. Correct system/destructive boundary above Manager. |
| 6 | Housekeeping can **create/edit inventory items** (not just adjust) | Reasonable | KEEP. Housekeeping owns cleaning-supply stock; the brief allows inventory operations "where already supported," and it is. |
| 7 | Restaurant can **adjust inventory** | Reasonable | KEEP. Restaurant consumes ingredients; adjust-with-reason is the intended consumption path. |
| 8 | Any staff can **report** (create) a maintenance ticket and read all tickets | Reasonable | KEEP. Documented intent — a waiter who sees a broken lamp should be able to log it. Only Manager/Housekeeping can resolve; only Manager can delete. |

---

## PROBLEMS FOUND

**Over-permission:** none that is unjustified. Every cross-department read
(e.g. Restaurant reading bookings, Accountant reading rooms) has a concrete
operational reason, and every cross-department *write* is narrow and justified
(Restaurant/Housekeeping inventory adjust; any-staff fault reporting).

**Under-permission:** none. Manager can operate the entire hotel without
escalating to Admin. No role is missing a right its own function requires.

**Admin / Manager overlap:** Admin and Manager overlap on **all operational
modules** (guests, rooms, bookings, check-in/out, payments, invoices,
housekeeping, restaurant, menu, inventory, maintenance). This overlap is
**intentional and correct** — both are meant to run the hotel. They diverge
only where they should:

- **User accounts** — create, change-role, disable, and the last-active-Admin
  protection are **Admin only**. Manager can view the roster but not alter it.
  *Intentional.*
- **Employee deletion** — **Admin only** (Manager can create/edit staff records
  but not delete them). *Intentional.*

No overlap was found that is unnecessary or risky.

**Separation-of-duties concerns:**

- *Payment record vs. refund* — Manager and Accountant can do both. Acceptable
  for this hotel size; the important guardrail (Receptionist cannot refund what
  they collect) is present. **No change.**
- *User creation vs. self-privilege* — a Manager cannot create users or change
  roles at all, and even an Admin **cannot change their own role** and **cannot
  disable the last active Admin** (both enforced server-side and tested). This
  closes the "assign myself higher privileges" hole. **Good as-is.**
- *Booking vs. its financials* — a Receptionist can create a booking and take a
  payment, but cannot refund/reverse it (Manager/Accountant only) and cannot
  delete anything, so financial reversal carries oversight. **Acceptable.**

**Frontend vs. backend agreement:** every sidebar/route role list matches the
backend read permission for that module. The one intentional asymmetry:
Receptionist and Accountant have backend **menu-read** but no "Menu" sidebar
link — correct, because they consume menu data indirectly (order form, billing)
and have no business on the menu-*management* page. In no case does the frontend
expose an action the backend would refuse. The backend remains authoritative;
`test-authz.js` proves every endpoint by calling the API directly with each
role's token, ignoring the UI entirely.

---

## CHANGES MADE

**None.** After the full audit, no permission change was *clearly justified*.
Per the brief's explicit instruction — "if a permission change is ambiguous,
keep the existing permission rather than guessing" — the borderline items
(payment refund SoD, Manager physical deletes) were evaluated and kept, because
each is either guarded in the database or appropriate for a small hotel, and
changing them would impose an enterprise RBAC model the brief warned against.

No code, tests, routes, middleware, frontend guards, or database objects were
modified by this audit.

**Test coverage check:** `test-authz.js` already asserts every endpoint against
all five non-Admin roles plus Admin plus the no-token case (the "70 endpoints ×
5 roles" table), and `test-auth.js` separately asserts the Admin-only controls
(non-Admin cannot create accounts; Manager cannot change a role; last-Admin and
self-role protections). The recommended matrix equals what these tests already
enforce, so there is **no missing coverage to add**. Weakening or deleting any
existing check was explicitly avoided.

---

## FINAL ROLE MODEL

```
ADMIN         System administration. Superuser. Sole authority over user
              accounts (create, role, disable) and employee deletion. Not
              required for any routine hotel operation.

MANAGER       Full hotel operations across every module. May view user
              accounts but not administer them; may manage employee records but
              not delete them. Runs the hotel without Admin.

RECEPTIONIST  Front desk: guests (C/R/U), bookings, check-in/out, room status,
              payment collection (no refunds), invoice generation & viewing,
              food-order creation, menu read. No users, employees, inventory,
              or menu management.

HOUSEKEEPING  Room status, cleaning tasks (start/complete), maintenance
              (report/resolve), inventory (manage items + adjust). No bookings,
              payments, invoices, menu, users, or employees.

RESTAURANT    Menu management (items, prices, availability), food orders
              (create + kitchen status), inventory consumption (adjust), read
              of bookings/rooms. No booking management, check-in/out, accounting,
              users, or employees.

ACCOUNTANT    Financial: payments (create + refund/state), invoices
              (generate + view), and read access to guests, rooms, bookings,
              food orders and menu prices that back the numbers. No room
              management, check-in/out, housekeeping, menu management, users,
              or employees.
```

This is unchanged from the current implementation — the audit confirms it.

---

## TEST RESULTS

No changes were made, so the authoritative regression status is the full suite
run on the project immediately before this audit:

```
Backend  794 checks   0 failures
  schema 45 · api 44 · guests 30 · bookings 57 · auth 56 ·
  fixes 77 · authz 421 · security 31 · menu 33
Browser  70 checks    0 failures   (uitest 24 · uitest2 46)
```

- Previous checks: 794 backend / 70 browser.
- New checks: 794 backend / 70 browser (unchanged — no test added or removed).
- Failures: 0.

`test-authz.js`'s 421 checks already encode, and continuously verify, the exact
permission matrix documented above.

---

## REGRESSION STATUS

All existing HMS functionality is intact. Because the audit changed no code,
there is nothing to regress: authentication, authorization, bookings, billing,
payments, housekeeping, inventory, maintenance, rooms, restaurant and menu all
behave exactly as before, and the authorization suite that guards them is
unchanged and green.

**Conclusion:** the current role/permission system is well-designed and
correctly scoped for a small independent hotel. It already implements the
recommended hierarchy, holds the right system/destructive boundary between
Admin and Manager, and keeps the one payment separation-of-duty that matters.
The correct action is to keep it as-is — which is what this audit did.
