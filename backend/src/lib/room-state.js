/**
 * Room status: who is allowed to change it, and to what.
 *
 * THE PROBLEM THIS FIXES: PATCH /rooms/:id/status accepted any valid-looking
 * string, so a single call could produce states the rest of the system knows
 * are impossible -
 *
 *     booking = Confirmed  but  room = Occupied   (nobody checked in)
 *     booking = CheckedIn  but  room = Available  (guest asleep in a room
 *                                                   the system is reselling)
 *
 * The fix is not more validation sprinkled around. It is a distinction:
 *
 *   SYSTEM transitions are driven by an event elsewhere - check-in, check-out,
 *   a maintenance ticket, a completed clean. The event owns the room status
 *   and moves it inside the same transaction.
 *
 *   MANUAL transitions are the ones a human may make directly, and they are a
 *   deliberately short list.
 *
 * Occupied and Reserved are never manual. They are consequences of a booking,
 * and letting a human assert them is how the two halves drift apart.
 */

export const ROOM_STATUSES = [
  "Available",
  "Reserved",
  "Occupied",
  "Cleaning",
  "Maintenance",
];

/**
 * The normal lifecycle, for reference:
 *
 *   Available -> Reserved -> Occupied -> Cleaning -> Available
 *        ^                                               |
 *        +-----------------------------------------------+
 *
 *   Maintenance -> Cleaning -> Available   (after the fault is resolved)
 */
export const MANUAL_TRANSITIONS = {
  // Take a room out of service, or send it for a clean.
  Available: ["Maintenance", "Cleaning"],

  // A reservation that has not started can still be pulled for a fault.
  Reserved: ["Maintenance"],

  // A guest is in the room. Nothing manual may move it - they check out first.
  Occupied: [],

  /**
   * Normally housekeeping finishing the task is what releases the room, and
   * that is the route to prefer. But Available must stay reachable by hand
   * too: a room can arrive in Cleaning without a task (a manual change, a
   * resolved fault, data fixed by hand), and with no manual exit it would be
   * stuck out of the sellable stock permanently with no way back.
   *
   * It is safe because setStatus() additionally runs blockedFromAvailable(),
   * so a room with a guest in it, an open fault, or an outstanding clean is
   * still refused - the state machine stays honest, it just is not a trap.
   */
  Cleaning: ["Available", "Maintenance"],

  // Coming out of maintenance means cleaning first, never straight to sale.
  Maintenance: ["Cleaning"],
};

/** Human-readable reason a manual change is refused. */
export function manualTransitionError(from, to) {
  if (from === to) return null; // no-op is harmless

  const allowed = MANUAL_TRANSITIONS[from] ?? [];

  if (to === "Occupied") {
    return (
      "A room becomes Occupied by checking a guest in, not by setting the " +
      "status directly. Use POST /api/bookings/:id/check-in."
    );
  }

  if (to === "Reserved") {
    return (
      "A room becomes Reserved when a booking starts today. Create the " +
      "booking instead of setting the status directly."
    );
  }

  if (from === "Occupied") {
    return (
      "This room is occupied. Check the guest out before changing its status."
    );
  }

  if (!allowed.includes(to)) {
    return allowed.length
      ? `A ${from} room cannot be set to ${to}. Allowed: ${allowed.join(", ")}.`
      : `A ${from} room's status cannot be changed manually.`;
  }

  return null;
}

/**
 * Can this room be made Available right now?
 *
 * Used by housekeeping completion and by manual changes. Returns a reason
 * string when it must NOT be, so the caller can explain rather than silently
 * doing nothing - the previous behaviour, where a guarded UPDATE matched zero
 * rows and everyone assumed it had worked.
 *
 * Every check is scoped to the room's hotel.
 */
export async function blockedFromAvailable(client, roomId, hotelId) {
  const { rows } = await client.query(
    `SELECT
       (SELECT COUNT(*) FROM bookings
         WHERE room_id = $1
           AND hotel_id = $2
           AND booking_status = 'CheckedIn')::int AS occupied,

       (SELECT COUNT(*) FROM maintenance
         WHERE room_id = $1
           AND hotel_id = $2
           AND status <> 'Resolved')::int AS faults,

       (SELECT COUNT(*) FROM housekeeping
         WHERE room_id = $1
           AND hotel_id = $2
           AND status <> 'Completed')::int AS cleans`,
    [roomId, hotelId]
  );

  const { occupied, faults, cleans } = rows[0];

  if (occupied > 0) return "a guest is still checked in";

  if (faults > 0) {
    return `${faults} unresolved maintenance ticket(s)`;
  }

  if (cleans > 0) {
    return `${cleans} outstanding housekeeping task(s)`;
  }

  return null;
}