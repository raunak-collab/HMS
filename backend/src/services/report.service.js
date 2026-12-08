
/**
 * Management reports — Phase 1: the period summary.
 *
 * Read-only aggregates for the manager's KPI board. Every figure is computed by
 * Postgres in `numeric` and returned as a STRING (money never becomes a JS
 * float), exactly like the rest of the money in this system. The independent
 * aggregates run in parallel; nothing loops per booking, so there is no N+1.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * THE WINDOW.  `[from, to)` — from inclusive, to EXCLUSIVE — the same half-open
 * convention as the reservation calendar and the booking interval. A full month
 * is from=2026-09-01&to=2026-10-01. window_days = to − from (≥ 1, capped at 366).
 *
 * ─────────────────────────────────────────────────────────────────────────
 * THE REVENUE DEFINITION (and why food is never double-counted).
 *
 * Revenue here is BILLED revenue: the invoices whose `generated_at` falls in the
 * window. This ties the report to the accounting records and to one number per
 * stay, and it is the only place tax and discounts exist.
 *
 * An invoice stores ONE subtotal that ALREADY INCLUDES food (see lib/billing.js
 * chargesFor: subtotal = room_charge + food_total). So the split is taken FROM
 * that subtotal, never added on top of it:
 *
 * 
 *  room_revenue       = Σ invoice.room_charge (with legacy fallback)
 *  food_revenue       = Σ invoice.food_charge (with legacy fallback)
 *  additional_revenue = Σ invoice.additional_charge
 *  tax                = Σ invoice.gst
 *  discounts          = Σ invoice.discount
 *  total_revenue      = Σ invoice.grand_total

 total_revenue = room_revenue + food_revenue
                + additional_revenue + tax - discounts
 *
 * holds exactly. Food appears once — inside the invoiced subtotal — and is
 * never summed a second time from food_orders. That is the proof that
 * room_revenue + food_revenue + total_revenue does not double-count food.
 *
 * The room/food split is RECONSTRUCTED, not stored: room_revenue uses the
 * room's CURRENT price_per_night because the schema keeps no historical
 * room-rate snapshot. This is accurate as long as a stay's rate is not changed
 * after its invoice is raised (the system has no flow that does so). Recording
 * a per-booking rate at invoice time would remove this assumption, but that is
 * a schema change and deliberately out of scope here.
 *
 * PAYMENTS COLLECTED is a cash figure, independent of invoices: the sum of
 * Completed payments whose `paid_at` is in the window. It is NOT derived from
 * invoice totals.
 *
 * OUTSTANDING is a snapshot (as of now, not window-bound) of receivables, using
 * the exact settlement definition from lib/billing.js settlementFor: payable is
 * the raised invoice's grand_total or, if none, the live estimate
 * (room_charge + non-cancelled food), minus Completed payments; summed over the
 * bookings that still owe money.
 *
 * OCCUPANCY / ADR / RevPAR are the standard hotel KPIs, computed on the
 * room-night (stay) basis over the window — deliberately independent of when an
 * invoice was raised:
 *     occupied_nights      = Σ nights of non-cancelled stays that fall in window
 *     available_nights     = room_count × window_days
 *     occupancy_percent    = occupied_nights / available_nights × 100
 *     ADR (avg daily rate) = stay_room_revenue / occupied_nights
 *     RevPAR               = stay_room_revenue / available_nights (= ADR × occ)
 * where stay_room_revenue is the room revenue attributable to the nights inside
 * the window. These are ratios/derived rates, so they are computed in SQL too.
 */
import { pool } from "../config/db.js";
import { badRequest } from "../middleware/error.js";

const MAX_WINDOW_DAYS = 366;

/**
 * The one window rule, shared by every report: from < to, and at most 366
 * days. from/to are validated YYYY-MM-DD strings (the controller checks the
 * format). Returns the window length in days.
 */
function parseWindow(from, to) {
  if (from >= to) throw badRequest("`from` must be before `to`.");

  const windowDays = Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000
  );

  if (windowDays > MAX_WINDOW_DAYS) {
    throw badRequest(`The report window cannot exceed ${MAX_WINDOW_DAYS} days.`);
  }

  return windowDays;
}

export async function summary({ from, to }, hotelId) {
  const windowDays = parseWindow(from, to);

  const [revenue, cash, receivable, counts, occ, rooms] = await Promise.all([
    // --- billed revenue: invoices generated in the window --------------------

    pool.query(
      `SELECT
     COALESCE(
       SUM(
         COALESCE(
           i.room_charge,
           (b.rate_plan_snapshot->>'room_total')::numeric,
           (b.check_out - b.check_in) * r.price_per_night
         )
       ),
       0
     ) AS room_revenue,

     COALESCE(
       SUM(
         COALESCE(
           i.food_charge,
           i.subtotal
             - COALESCE(
                 i.room_charge,
                 (b.rate_plan_snapshot->>'room_total')::numeric,
                 (b.check_out - b.check_in) * r.price_per_night
               )
             - COALESCE(i.additional_charge, 0)
         )
       ),
       0
     ) AS food_revenue,

     COALESCE(SUM(i.additional_charge), 0) AS additional_revenue,

     COALESCE(SUM(i.gst), 0) AS tax,
     COALESCE(SUM(i.discount), 0) AS discounts,
     COALESCE(SUM(i.grand_total), 0) AS total_revenue

   FROM invoices i
   JOIN bookings b
     ON b.booking_id = i.booking_id
    AND b.hotel_id = i.hotel_id
   JOIN rooms r
     ON r.room_id = b.room_id
    AND r.hotel_id = b.hotel_id
   WHERE i.hotel_id = $3
     AND i.generated_at >= $1::date
     AND i.generated_at < $2::date`,
      [from, to, hotelId]
    ),


    // --- cash collected: Completed payments by paid_at -----------------------
    pool.query(
      `SELECT COALESCE(SUM(amount), 0) AS payments_collected
         FROM payments
        WHERE hotel_id = $3
          AND payment_status = 'Completed'
          AND paid_at >= $1::date
          AND paid_at < $2::date`,
      [from, to, hotelId]
    ),

    // --- outstanding (snapshot): settlementFor definition, summed ------------
    pool.query(
      `SELECT COALESCE(SUM(balance), 0) AS outstanding
     FROM (
       SELECT
         COALESCE(
           i.grand_total,
           COALESCE(
             (b.rate_plan_snapshot->>'room_total')::numeric,
             (b.check_out - b.check_in) * r.price_per_night
           )
           +
           COALESCE(
             (
               SELECT SUM(f.total_amount)
                 FROM food_orders f
                WHERE f.booking_id = b.booking_id
                  AND f.hotel_id = b.hotel_id
                  AND f.status <> 'Cancelled'
             ),
             0
           )
         )
         -
         COALESCE(
           (
             SELECT SUM(p.amount)
               FROM payments p
              WHERE p.booking_id = b.booking_id
                AND p.hotel_id = b.hotel_id
                AND p.payment_status = 'Completed'
           ),
           0
         ) AS balance

       FROM bookings b
       JOIN rooms r
         ON r.room_id = b.room_id
        AND r.hotel_id = b.hotel_id
       LEFT JOIN invoices i
         ON i.booking_id = b.booking_id
        AND i.hotel_id = b.hotel_id
       WHERE b.hotel_id = $1
         AND b.booking_status <> 'Cancelled'
     ) s
    WHERE balance > 0`,
      [hotelId]
    ),

    // --- booking / arrival / departure / cancellation counts -----------------
    pool.query(
      `SELECT
         COUNT(*) FILTER (
           WHERE created_at >= $1::date AND created_at < $2::date
         ) AS bookings_created,
         COUNT(*) FILTER (
           WHERE check_in >= $1::date
             AND check_in < $2::date
             AND booking_status <> 'Cancelled'
         ) AS arrivals,
         COUNT(*) FILTER (
           WHERE check_out >= $1::date
             AND check_out < $2::date
             AND booking_status <> 'Cancelled'
         ) AS departures,
         COUNT(*) FILTER (
           WHERE booking_status = 'Cancelled'
             AND check_in >= $1::date
             AND check_in < $2::date
         ) AS cancellations
       FROM bookings
       WHERE hotel_id = $3`,
      [from, to, hotelId]
    ),

    // --- occupancy basis: room-nights of non-cancelled stays in the window ---
    pool.query(
      `WITH stay_nights AS (
     SELECT
       b.booking_id,
       gs::date AS stay_date,
       b.rate_plan_snapshot,
       r.price_per_night
     FROM bookings b
     JOIN rooms r
       ON r.room_id = b.room_id
      AND r.hotel_id = b.hotel_id
     CROSS JOIN LATERAL generate_series(
       GREATEST(b.check_in, $1::date)::timestamp,
       (LEAST(b.check_out, $2::date) - 1)::timestamp,
       INTERVAL '1 day'
     ) AS gs
     WHERE b.hotel_id = $3
       AND b.booking_status <> 'Cancelled'
       AND b.check_in < $2::date
       AND b.check_out > $1::date
   )

   SELECT
     COUNT(*) AS occupied_nights,

     COALESCE(
       SUM(
         COALESCE(
           (
             SELECT (item.value->>'rate')::numeric
               FROM jsonb_array_elements(
                 COALESCE(
                   sn.rate_plan_snapshot->'nightly_rates',
                   '[]'::jsonb
                 )
               ) AS item(value)
              WHERE item.value->>'stay_date' =
                    to_char(sn.stay_date, 'YYYY-MM-DD')
              LIMIT 1
           ),
           sn.price_per_night
         )
       ),
       0
     ) AS stay_room_revenue

   FROM stay_nights sn`,
      [from, to, hotelId]
    ),

    pool.query(
      `SELECT COUNT(*)::int AS room_count
         FROM rooms
        WHERE hotel_id = $1`,
      [hotelId]
    ),
  ]);

  const occupiedNights = occ.rows[0].occupied_nights;
  const stayRoomRevenue = occ.rows[0].stay_room_revenue;
  const roomCount = rooms.rows[0].room_count;
  const availableNights = roomCount * windowDays;

  // Ratios in SQL, so ADR/RevPAR stay exact numeric and occupancy is consistent.
  const { rows: ratio } = await pool.query(
    `SELECT
       CASE WHEN $3::numeric > 0 THEN ROUND($1::numeric / $3::numeric * 100, 2) ELSE 0 END AS occupancy_percent,
       CASE WHEN $1::numeric > 0 THEN ROUND($2::numeric / $1::numeric, 2)       ELSE 0 END AS adr,
       CASE WHEN $3::numeric > 0 THEN ROUND($2::numeric / $3::numeric, 2)       ELSE 0 END AS revpar`,
    [occupiedNights, stayRoomRevenue, availableNights]
  );

  const r = revenue.rows[0];
  const c = counts.rows[0];

  return {
    from,
    to,
    window_days: windowDays,
    // billed revenue
    room_revenue: r.room_revenue,
    food_revenue: r.food_revenue,
    additional_revenue: r.additional_revenue,
    total_revenue: r.total_revenue,
    tax: r.tax,
    discounts: r.discounts,
    // cash + receivables
    payments_collected: cash.rows[0].payments_collected,
    outstanding: receivable.rows[0].outstanding,
    // volume
    bookings_created: Number(c.bookings_created),
    arrivals: Number(c.arrivals),
    departures: Number(c.departures),
    cancellations: Number(c.cancellations),
    // occupancy KPIs
    occupancy_percent: ratio[0].occupancy_percent,
    ADR: ratio[0].adr,
    RevPAR: ratio[0].revpar,
  };
}

/* ======================================================================
 * PHASE 2
 * ==================================================================== */

const GRANULARITIES = new Set(["day", "month"]);

/**
 * Revenue over time — the same BILLED revenue as summary(), bucketed.
 *
 * Identical definition to Phase 1, just GROUP BY DATE_TRUNC(granularity,
 * invoice.generated_at): room = nights × rate, food = invoiced subtotal −
 * room, tax/discounts from the invoice, total = grand_total. food_orders are
 * never summed separately, so the per-bucket identity
 *     total = room + food + tax − discounts
 * holds in every bucket, and the buckets sum to summary() for the same window.
 *
 * Buckets are ZERO-FILLED in SQL with generate_series so a chart has one
 * point per day/month across the whole window, with no per-day JS loop.
 * Month buckets are labelled by the first of the month; a window that starts
 * mid-month simply contributes its days to that month's bucket.
 */
export async function revenueSeries(
  { from, to, granularity = "day" },
  hotelId
) {
  const windowDays = parseWindow(from, to);

  if (!GRANULARITIES.has(granularity)) {
    throw badRequest("granularity must be 'day' or 'month'.");
  }

  const { rows } = await pool.query(
    `WITH buckets AS (
       SELECT gs::date AS period
         FROM generate_series(
                DATE_TRUNC($3::text, $1::date::timestamp),
                DATE_TRUNC($3::text, ($2::date - 1)::timestamp),
                ('1 ' || $3::text)::interval
              ) AS gs
     ), 
    agg AS (
    SELECT
    DATE_TRUNC($3::text, i.generated_at)::date AS period,

    SUM(
      COALESCE(
        i.room_charge,
        (b.rate_plan_snapshot->>'room_total')::numeric,
        (b.check_out - b.check_in) * r.price_per_night
      )
    ) AS room_revenue,

    SUM(
      COALESCE(
        i.food_charge,
        i.subtotal
          - COALESCE(
              i.room_charge,
              (b.rate_plan_snapshot->>'room_total')::numeric,
              (b.check_out - b.check_in) * r.price_per_night
            )
          - COALESCE(i.additional_charge, 0)
      )
    ) AS food_revenue,

    SUM(COALESCE(i.additional_charge, 0)) AS additional_revenue,

    SUM(i.gst) AS tax,
    SUM(i.discount) AS discounts,
    SUM(i.grand_total) AS total_revenue,
    COUNT(*)::int AS invoices

  FROM invoices i
  JOIN bookings b
    ON b.booking_id = i.booking_id
   AND b.hotel_id = i.hotel_id
  JOIN rooms r
    ON r.room_id = b.room_id
   AND r.hotel_id = b.hotel_id

  WHERE i.hotel_id = $4
    AND i.generated_at >= $1::date
    AND i.generated_at < $2::date

  GROUP BY 1
  )
     SELECT bk.period,
            COALESCE(a.room_revenue, 0) AS room_revenue,
            COALESCE(a.additional_revenue, 0) AS additional_revenue,
            COALESCE(a.food_revenue, 0) AS food_revenue,
            COALESCE(a.tax, 0) AS tax,
            COALESCE(a.discounts, 0) AS discounts,
            COALESCE(a.total_revenue, 0) AS total_revenue,
            COALESCE(a.invoices, 0) AS invoices
       FROM buckets bk
       LEFT JOIN agg a ON a.period = bk.period
      ORDER BY bk.period`,
    [from, to, granularity, hotelId]
  );

  return { from, to, granularity, window_days: windowDays, buckets: rows };
}

/**
 * Room performance — the Phase 1 occupancy basis, per room and per room type.
 *
 * Room-nights are the same half-open, window-clamped, non-cancelled nights
 * summary() uses for occupancy/ADR/RevPAR. room_revenue here is therefore the
 * STAY-basis room revenue (nights sold × the room's rate) — the figure ADR and
 * RevPAR are defined on — not the billed (invoice-dated) room_revenue of the
 * summary. Every room appears even with zero nights (LEFT JOIN), so an empty
 * period yields zeros, never a missing row. One query per grouping; no N+1.
 *
 *   nights_available = window_days (per room) / room_count × window_days (per type)
 *   occupancy_percent = nights_sold / nights_available × 100
 *   ADR    = room_revenue / nights_sold
 *   RevPAR = room_revenue / nights_available
 */
export async function roomPerformance({ from, to }, hotelId) {
  const windowDays = parseWindow(from, to);

  const perRoomCte = `
  WITH per_room AS (
    SELECT
      r.room_id,
      r.room_number,
      r.room_type,
      r.price_per_night,

      COUNT(n.stay_date)::int AS nights_sold,

      COALESCE(
        SUM(
          CASE
            WHEN n.stay_date IS NULL THEN 0
            ELSE COALESCE(
              (
                SELECT (item.value->>'rate')::numeric
                  FROM jsonb_array_elements(
                    COALESCE(
                      b.rate_plan_snapshot->'nightly_rates',
                      '[]'::jsonb
                    )
                  ) AS item(value)
                 WHERE item.value->>'stay_date' =
                       to_char(n.stay_date, 'YYYY-MM-DD')
                 LIMIT 1
              ),
              r.price_per_night
            )
          END
        ),
        0
      ) AS room_revenue

    FROM rooms r

    LEFT JOIN bookings b
      ON b.room_id = r.room_id
     AND b.hotel_id = r.hotel_id
     AND b.booking_status <> 'Cancelled'
     AND b.check_in < $2::date
     AND b.check_out > $1::date

    LEFT JOIN LATERAL (
      SELECT gs::date AS stay_date
        FROM generate_series(
          GREATEST(b.check_in, $1::date)::timestamp,
          (LEAST(b.check_out, $2::date) - 1)::timestamp,
          INTERVAL '1 day'
        ) AS gs
       WHERE b.booking_id IS NOT NULL
    ) n ON TRUE

    WHERE r.hotel_id = $3
    GROUP BY r.room_id
  )`;

  const [rooms, byType] = await Promise.all([
    pool.query(
      `${perRoomCte}
   SELECT
     room_id,
     room_number,
     room_type,
     price_per_night,

     $4::int AS nights_available,
     nights_sold::int AS nights_sold,
     room_revenue,

     COALESCE(
       ROUND(
         nights_sold::numeric / NULLIF($4::int, 0) * 100,
         2
       ),
       0
     ) AS occupancy_percent,

     CASE
       WHEN nights_sold > 0
       THEN ROUND(room_revenue / nights_sold, 2)
       ELSE 0
     END AS adr,

     COALESCE(
       ROUND(room_revenue / NULLIF($4::int, 0), 2),
       0
     ) AS revpar

   FROM per_room
   ORDER BY room_revenue DESC, room_number`,
      [from, to, hotelId, windowDays]
    ),

    pool.query(
      `${perRoomCte}
   SELECT
     room_type,

     COUNT(*)::int AS room_count,
     (COUNT(*) * $4::int)::int AS nights_available,

     SUM(nights_sold)::int AS nights_sold,
     SUM(room_revenue) AS room_revenue,

     COALESCE(
       ROUND(
         SUM(nights_sold)::numeric /
         NULLIF(COUNT(*) * $4::int, 0) * 100,
         2
       ),
       0
     ) AS occupancy_percent,

     CASE
       WHEN SUM(nights_sold) > 0
       THEN ROUND(
         SUM(room_revenue) / SUM(nights_sold),
         2
       )
       ELSE 0
     END AS adr,

     COALESCE(
       ROUND(
         SUM(room_revenue) /
         NULLIF(COUNT(*) * $4::int, 0),
         2
       ),
       0
     ) AS revpar

   FROM per_room
   GROUP BY room_type
   ORDER BY room_revenue DESC, room_type`,
      [from, to, hotelId, windowDays]
    ),
  ]);

  return {
    from,
    to,
    window_days: windowDays,
    by_type: byType.rows,
    rooms: rooms.rows,
  };
}

/* ======================================================================
 * PHASE 3A — restaurant sales + payment summary
 * ==================================================================== */

/**
 * Restaurant (F&B) sales for a period.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * BASIS — the operational ORDER, by order_time, excluding Cancelled orders.
 * This is deliberately NOT the billed food_revenue of summary()/revenueSeries:
 *   • those bucket food by the INVOICE date (generated_at) and only for stays
 *     that were actually invoiced;
 *   • this buckets by when the order was PLACED, and counts every non-cancelled
 *     order whether or not its stay has been invoiced yet.
 * So this total will not tie to summary.food_revenue for the same window, and
 * it is not meant to — it answers "what did the kitchen sell", not "what did we
 * bill". Both are correct; they are different questions.
 *
 * NO DOUBLE COUNT / RECONCILIATION. total_sales, by_category and top_items are
 * all computed from the SAME line rows (food_order_items of non-cancelled
 * orders in the window), as Σ(quantity × price) using the price STAMPED on the
 * line at order time (never a live menu lookup — a repriced dish must not move
 * last week's sale). Because every breakdown draws on the identical row set,
 * the category rows sum EXACTLY to total_sales — including the Unattributed
 * bucket — so nothing is dropped or counted twice.
 *
 * UNATTRIBUTED. A line's category comes from its menu_item_id → menu_items →
 * menu_categories. menu_item_id is NULL for orders placed before the menu
 * feature existed (migration 017), and resolves to NULL if the linked item was
 * later hard-deleted; either way the line's sale is still counted, under the
 * category label "Unattributed", so the breakdown never silently under-sums the
 * headline. (Retired items are is_active=false but still present, so they keep
 * their real category.)
 *
 * order_count counts DISTINCT non-cancelled orders in the window (an order with
 * no line items still counts as an order but contributes 0 to sales). Money is
 * Postgres numeric returned as strings; quantities and counts are integers.
 * Three independent aggregates run in parallel; no N+1.
 */
const UNATTRIBUTED = "Unattributed";
const TOP_ITEMS_LIMIT = 10;

export async function restaurantSales({ from, to }, hotelId) {
  const windowDays = parseWindow(from, to);

  const [totals, byCategory, topItems] = await Promise.all([
    // total_sales from the line rows; order_count from the orders themselves.
    // LEFT JOIN so an order with no lines still counts, contributing 0 sales.
    pool.query(
      `SELECT
         COALESCE(SUM(fi.quantity * fi.price), 0) AS total_sales,
         COUNT(DISTINCT fo.order_id)::int AS order_count
       FROM food_orders fo
       LEFT JOIN food_order_items fi
         ON fi.order_id = fo.order_id
        AND fi.hotel_id = fo.hotel_id
       WHERE fo.hotel_id = $3
         AND fo.status <> 'Cancelled'
         AND fo.order_time >= $1::date
         AND fo.order_time < $2::date`,
      [from, to, hotelId]
    ),

    // by_category: only lines contribute; sums to total_sales exactly.
    pool.query(
      `SELECT COALESCE(c.name, $3) AS category,
              COALESCE(SUM(fi.quantity * fi.price), 0) AS sales,
              COALESCE(SUM(fi.quantity), 0)::int AS quantity
       FROM food_orders fo
       JOIN food_order_items fi
         ON fi.order_id = fo.order_id
        AND fi.hotel_id = fo.hotel_id
       LEFT JOIN menu_items mi
         ON mi.menu_item_id = fi.menu_item_id
        AND mi.hotel_id = fi.hotel_id
       LEFT JOIN menu_categories c
         ON c.category_id = mi.category_id
        AND c.hotel_id = mi.hotel_id
       WHERE fo.hotel_id = $4
         AND fo.status <> 'Cancelled'
         AND fo.order_time >= $1::date
         AND fo.order_time < $2::date
       GROUP BY COALESCE(c.name, $3)
       ORDER BY sales DESC, category`,
      [from, to, UNATTRIBUTED, hotelId]
    ),

    // top_items by sales; the STAMPED name/category as charged.
    pool.query(
      `SELECT fi.menu_item_id AS menu_item_id,
              fi.food_name AS name,
              COALESCE(c.name, $3) AS category,
              SUM(fi.quantity)::int AS quantity,
              SUM(fi.quantity * fi.price) AS sales
       FROM food_orders fo
       JOIN food_order_items fi
         ON fi.order_id = fo.order_id
        AND fi.hotel_id = fo.hotel_id
       LEFT JOIN menu_items mi
         ON mi.menu_item_id = fi.menu_item_id
        AND mi.hotel_id = fi.hotel_id
       LEFT JOIN menu_categories c
         ON c.category_id = mi.category_id
        AND c.hotel_id = mi.hotel_id
       WHERE fo.hotel_id = $4
         AND fo.status <> 'Cancelled'
         AND fo.order_time >= $1::date
         AND fo.order_time < $2::date
       GROUP BY fi.menu_item_id, fi.food_name, COALESCE(c.name, $3)
       ORDER BY sales DESC, name
       LIMIT ${TOP_ITEMS_LIMIT}`,
      [from, to, UNATTRIBUTED, hotelId]
    ),
  ]);

  return {
    from,
    to,
    window_days: windowDays,
    total_sales: totals.rows[0].total_sales,
    order_count: totals.rows[0].order_count,
    by_category: byCategory.rows,
    top_items: topItems.rows,
  };
}

/**
 * Payment summary for a period — cash in and refunds out, by paid_at.
 *
 * BASIS. paid_at, the cash date, the same basis as summary.payments_collected.
 * A payment row's payment_status is one of Pending / Completed / Failed /
 * Refunded, and a refund FLIPS the same row to 'Refunded' (there is no separate
 * negative row). So the statuses are mutually exclusive per row and never
 * overlap:
 *   collected_total = Σ amount WHERE payment_status = 'Completed'
 *   refunds_total   = Σ amount WHERE payment_status = 'Refunded'
 *   net_collected   = collected_total − refunds_total
 * collected_total here is identical in definition to summary.payments_collected,
 * so the two reconcile for the same window.
 *
 * by_method breaks the COLLECTED (Completed) figure down by payment_method,
 * each with its amount and payment count; the amounts sum to collected_total.
 * Pending and Failed payments are cash that never arrived and are excluded from
 * every figure here. Money is numeric-as-string; counts are integers.
 *
 * LIMITATION (documented, by design of the schema): because a refund flips the
 * row's status, a payment collected in one window and refunded in a later one
 * is attributed by its ORIGINAL paid_at — it leaves collected_total (its status
 * is no longer Completed) and appears in refunds_total on the original date, not
 * the refund date. There is no separate refund timestamp basis without a schema
 * change, which is out of scope.
 */
export async function paymentsSummary({ from, to }, hotelId) {
  const windowDays = parseWindow(from, to);

  const [totals, byMethod] = await Promise.all([
    pool.query(
      `SELECT
         COALESCE(SUM(amount) FILTER (WHERE payment_status = 'Completed'), 0) AS collected_total,
         COALESCE(SUM(amount) FILTER (WHERE payment_status = 'Refunded'), 0) AS refunds_total,
         COALESCE(SUM(amount) FILTER (WHERE payment_status = 'Completed'), 0)
           - COALESCE(SUM(amount) FILTER (WHERE payment_status = 'Refunded'), 0) AS net_collected
       FROM payments
       WHERE hotel_id = $3
         AND paid_at >= $1::date
         AND paid_at < $2::date`,
      [from, to, hotelId]
    ),

    pool.query(
      `SELECT payment_method AS method,
              COALESCE(SUM(amount), 0) AS amount,
              COUNT(*)::int AS count
       FROM payments
       WHERE hotel_id = $3
         AND payment_status = 'Completed'
         AND paid_at >= $1::date
         AND paid_at < $2::date
       GROUP BY payment_method
       ORDER BY amount DESC, method`,
      [from, to, hotelId]
    ),
  ]);

  const tot = totals.rows[0];

  return {
    from,
    to,
    window_days: windowDays,
    collected_total: tot.collected_total,
    refunds_total: tot.refunds_total,
    net_collected: tot.net_collected,
    by_method: byMethod.rows,
  };
}
