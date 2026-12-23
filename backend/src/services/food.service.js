/**
 * Restaurant / room-service orders.
 *
 * An order and its items are ONE thing written across two tables, so they are
 * written in one transaction. Half an order - a header with no lines, or lines
 * with no header - is worse than no order at all.
 *
 * Since the menu feature, the price on every line is the MENU'S price, read
 * inside this transaction and stamped onto the line. The client chooses items
 * and quantities; it does not get a vote on money.
 */
import { pool } from "../config/db.js";
import { notFoundError, conflict, badRequest } from "../middleware/error.js";
import { resolveOrderableItem } from "./menu.service.js";
import { pagination } from "../utils/sql.js";

export async function createOrder(data, hotelId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const { rows: booking } = await client.query(
      `SELECT booking_id, room_id, booking_status
         FROM bookings
        WHERE booking_id = $1
          AND hotel_id = $2
          FOR UPDATE`,

      [data.booking_id, hotelId],
    );

    if (!booking[0]) {
      throw badRequest(`No booking with id ${data.booking_id}.`);
    }

    // Room service is for guests who are actually in the building.
    if (booking[0].booking_status !== "CheckedIn") {
      throw conflict(
        `Food can only be ordered against a CheckedIn booking; ` +
        `this one is ${booking[0].booking_status}.`,
      );
    }

    const { rows: order } = await client.query(
      `INSERT INTO food_orders (hotel_id, booking_id, room_id, total_amount)
       VALUES ($1, $2, $3, 0)
       RETURNING order_id, booking_id, room_id, order_time, total_amount, status`,
      [hotelId, data.booking_id, booking[0].room_id],
    );

    const orderId = order[0].order_id;

    for (const line of data.items) {
      /**
       * The authoritative read. resolveOrderableItem refuses an item that does
       * not exist, is retired, or is unavailable - and returns the price the
       * kitchen currently charges. That price and that name are STAMPED onto
       * the order line: a later menu change cannot reach back and alter what
       * this guest was billed.
       *
       * hotelId ensures the item belongs to this hotel's menu.
       */
      const item = await resolveOrderableItem(
        client,
        line.menu_item_id,
        hotelId,
      );

      await client.query(
        `INSERT INTO food_order_items
           (hotel_id, order_id, menu_item_id, food_name, price, quantity)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          hotelId,
          orderId,
          item.menu_item_id,
          item.name,
          item.price,
          line.quantity,
        ],
      );
    }

    /**
     * THE TOTAL IS CALCULATED BY POSTGRES FROM THE STORED LINES.
     *
     * Not from the request, not in JavaScript, and now not from a client price
     * either - the lines hold the menu's price, and SUM(quantity * price) over
     * them is the only figure that cannot be argued with.
     */
    await client.query(
      `UPDATE food_orders
          SET total_amount = (
            SELECT COALESCE(SUM(quantity * price), 0)
              FROM food_order_items
             WHERE order_id = $1
               AND hotel_id = $2
          )
        WHERE order_id = $1
          AND hotel_id = $2
        RETURNING order_id, booking_id, room_id, order_time, total_amount, status`,
      [orderId, hotelId],
    );

    await client.query("COMMIT");

    return getOrder(orderId, hotelId);
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("Food order rollback failed:", rollbackError);
    }

    throw err;
  } finally {
    client.release();
  }
}


/**
 * Paginated restaurant order history. The default date is the database's
 * CURRENT_DATE; timezone-aware hotel boundaries are intentionally deferred.
 * display_order_number is assigned before filters, keeping ORD numbers stable.
 */
export async function listOrders(query = {}, hotelId) {
  const { page, limit, offset } = pagination(query);
  const search = query.search?.trim() || null;
  const pattern = search ? `%${search.replace(/[\\%_]/g, "\\$&")}%` : null;
  const orderNumber = search
    ? /^(?:ord-?)?0*(\d{1,15})$/i.exec(search)
    : null;
  const orderNumberValue = orderNumber ? Number(orderNumber[1]) : null;


  const filters = `
  WHERE fo.hotel_id = $1
    AND ($2::text IS NULL OR fo.status = $2)
    AND ($3::int IS NULL OR fo.booking_id = $3)

    AND (
      -- Explicit date: only that selected date
      (
        $4::date IS NOT NULL
        AND fo.order_time >= $4::date::timestamp
        AND fo.order_time < ($4::date + INTERVAL '1 day')::timestamp
      )

      OR

      -- Search without date: search all historical orders
      (
        $4::date IS NULL
        AND $5::text IS NOT NULL
      )

      OR

      -- No search and no date: today's orders only
      (
        $4::date IS NULL
        AND $5::text IS NULL
        AND fo.order_time >= CURRENT_DATE::timestamp
        AND fo.order_time < (CURRENT_DATE + INTERVAL '1 day')::timestamp
      )
    )

    AND (
      $5::text IS NULL
      OR g.full_name ILIKE $5 ESCAPE '\\'
      OR r.room_number ILIKE $5 ESCAPE '\\'
      OR ('ORD-' || LPAD(no.display_order_number::text, 3, '0')) ILIKE $5 ESCAPE '\\'
      OR ($6::bigint IS NOT NULL AND no.display_order_number = $6::bigint)
    )`;

  const from = `
    FROM food_orders fo
    JOIN (
      SELECT order_id, hotel_id,
        ROW_NUMBER() OVER (PARTITION BY hotel_id ORDER BY order_id ASC)::int AS display_order_number
      FROM food_orders
      WHERE hotel_id = $1
    ) no ON no.order_id = fo.order_id AND no.hotel_id = fo.hotel_id
    JOIN rooms r ON r.room_id = fo.room_id AND r.hotel_id = fo.hotel_id
    JOIN bookings b ON b.booking_id = fo.booking_id AND b.hotel_id = fo.hotel_id
    JOIN guests g ON g.guest_id = b.guest_id AND g.hotel_id = b.hotel_id`;

  const values = [
    hotelId,
    query.status ?? null,
    query.booking_id ?? null,
    query.date ?? null,
    pattern,
    orderNumberValue,
  ];

  const { rows: countRows } = await pool.query(
    `SELECT COUNT(*)::int AS total ${from} ${filters}`,
    values,
  );
  const total = countRows[0]?.total ?? 0;

  const { rows } = await pool.query(
    `SELECT
       fo.order_id,
       no.display_order_number,
       fo.booking_id,
       fo.room_id,
       fo.order_time,
       fo.total_amount,
       fo.status,
       r.room_number,
       g.full_name AS guest_name,
       COUNT(fi.item_id)::int AS item_count
     ${from}
     LEFT JOIN food_order_items fi
       ON fi.order_id = fo.order_id AND fi.hotel_id = fo.hotel_id
     ${filters}
     GROUP BY fo.order_id, no.display_order_number, r.room_number, g.full_name
     ORDER BY fo.order_time DESC, fo.order_id DESC
     LIMIT $7 OFFSET $8`,
    [...values, limit, offset],
  );

  return {
    data: rows,
    meta: { page, limit, total, pages: Math.ceil(total / limit) },
  };
}


export async function getOrder(orderId, hotelId) {
  const { rows } = await pool.query(
    `
    WITH numbered_orders AS (
      SELECT
        fo.order_id,
        fo.hotel_id,
        ROW_NUMBER() OVER (
          PARTITION BY fo.hotel_id
          ORDER BY fo.order_id ASC
        )::int AS display_order_number
      FROM food_orders fo
      WHERE fo.hotel_id = $2
    )
    SELECT
      fo.order_id,
      no.display_order_number,
      fo.booking_id,
      fo.room_id,
      fo.order_time,
      fo.total_amount,
      fo.status,
      r.room_number,
      g.full_name AS guest_name
    FROM food_orders fo
    JOIN numbered_orders no
      ON no.order_id = fo.order_id
     AND no.hotel_id = fo.hotel_id
    JOIN rooms r
      ON r.room_id = fo.room_id
     AND r.hotel_id = fo.hotel_id
    JOIN bookings b
      ON b.booking_id = fo.booking_id
     AND b.hotel_id = fo.hotel_id
    JOIN guests g
      ON g.guest_id = b.guest_id
     AND g.hotel_id = b.hotel_id
    WHERE fo.order_id = $1
      AND fo.hotel_id = $2
    `,
    [orderId, hotelId],
  );

  if (!rows[0]) {
    throw notFoundError(`No food order with id ${orderId}.`);
  }

  const { rows: items } = await pool.query(
    `
    SELECT
      fi.item_id,
      fi.menu_item_id,
      fi.food_name,
      fi.quantity,
      fi.price,
      fi.price AS unit_price,
      (fi.quantity * fi.price) AS line_total,
      c.name AS category_name
    FROM food_order_items fi
    LEFT JOIN menu_items mi
      ON mi.menu_item_id = fi.menu_item_id
     AND mi.hotel_id = fi.hotel_id
    LEFT JOIN menu_categories c
      ON c.category_id = mi.category_id
     AND c.hotel_id = mi.hotel_id
    WHERE fi.order_id = $1
      AND fi.hotel_id = $2
    ORDER BY fi.item_id
    `,
    [orderId, hotelId],
  );

  return { ...rows[0], items };
}

/**
 * Pending -> Preparing -> Served, or Cancelled from either. A Served order is
 * finished; cancelling it after the guest has eaten would silently remove the
 * charge from their bill.
 */
const ORDER_TRANSITIONS = {
  Pending: ["Preparing", "Cancelled"],
  Preparing: ["Served", "Cancelled"],
  Served: [],
  Cancelled: [],
};

export async function setOrderStatus(orderId, status, hotelId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const { rows: current } = await client.query(
      `SELECT status
         FROM food_orders
        WHERE order_id = $1
          AND hotel_id = $2
        FOR UPDATE`,
      [orderId, hotelId],
    );

    if (!current[0]) {
      throw notFoundError(`No food order with id ${orderId}.`);
    }

    const allowed = ORDER_TRANSITIONS[current[0].status] ?? [];

    if (!allowed.includes(status)) {
      throw badRequest(
        allowed.length
          ? `A ${current[0].status} order cannot become ${status}. Allowed: ${allowed.join(", ")}.`
          : `A ${current[0].status} order is final.`,
      );
    }

    const { rows } = await client.query(
      `UPDATE food_orders
          SET status = $3
        WHERE order_id = $1
          AND hotel_id = $2
        RETURNING order_id, booking_id, room_id, order_time, total_amount, status`,
      [orderId, hotelId, status],
    );

    await client.query("COMMIT");

    return rows[0];
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("Food order rollback failed:", rollbackError);
    }

    throw err;
  } finally {
    client.release();
  }
}
