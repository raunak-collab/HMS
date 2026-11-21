/**
 * One connection pool for the whole application.
 *
 * Opening a Postgres connection costs a TCP handshake plus authentication.
 * Doing that per request would make the server spend most of its time
 * connecting rather than working. A pool keeps a small number of connections
 * already open; each query borrows one and hands it straight back.
 *
 * Create it ONCE, here. Every other file imports this same `pool`.
 */
import pkg from 'pg'
import { required } from './env.js'

const { Pool, types } = pkg

/**
 * DATE COLUMNS COME BACK AS PLAIN STRINGS. This is not a preference; it is a
 * bug fix.
 *
 * By default `pg` turns a DATE into a JavaScript Date at LOCAL midnight. A
 * date has no time and no timezone - check_in is "the 13th", not an instant -
 * so the moment that value is converted back (toISOString(), JSON.stringify,
 * anything) it is shifted by the server's UTC offset and can land on a
 * different day.
 *
 * It shipped exactly that way: in IST (UTC+5:30), editing a booking's
 * special_request read check_in back as a Date, converted it to
 * "2026-09-12T18:30:00.000Z", took the date part - and silently moved the
 * booking a day earlier. On a UTC machine the same code was perfectly
 * correct, which is what made it invisible.
 *
 * 1082 is DATE's type OID. Returning the raw 'YYYY-MM-DD' text means no
 * conversion happens at all, so there is nothing to get wrong - and the API
 * returns "2026-09-13" rather than a misleading timestamp.
 *
 * TIMESTAMP columns (paid_at, created_at) are left alone: those ARE instants,
 * and a Date is the right representation for them.
 */
types.setTypeParser(types.builtins.DATE, (value) => value)

export const pool = new Pool({
  connectionString: required(
    'DATABASE_URL',
    'Example: postgresql://hoteladmin:PASSWORD@localhost:5433/hotel_db'
  ),
})

/**
 * A connection can die after it has been handed out (Docker restarts, the
 * network drops). Without this listener Node treats that as an unhandled
 * error event and kills the whole process.
 */
pool.on('error', (err) => {
  console.error('Unexpected error on idle Postgres client:', err.message)
})

/** Convenience wrapper so callers don't import `pool` everywhere. */
export function query(text, params) {
  return pool.query(text, params)
}
