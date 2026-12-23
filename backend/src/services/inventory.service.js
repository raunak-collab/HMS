/**
 * Inventory and stock movements.
 *
 * `needs_reorder` is COMPUTED, never stored.
 *
 * A stored flag is a second copy of a fact that already exists, and the two
 * drift apart the moment someone updates quantity without updating the flag.
 * Derive it in the SELECT and it cannot be wrong.
 *
 * Every inventory item and stock movement belongs to one hotel. The hotel ID
 * is supplied by the authenticated controller, never by the client.
 */
import { pool } from "../config/db.js";
import { notFoundError, badRequest } from "../middleware/error.js";
import { buildUpdate } from "../utils/sql.js";
import { assertValidUnit } from "./inventory-unit.service.js";

const COLUMNS = `item_id, item_name, quantity, unit, minimum_stock, supplier, status,
                 (quantity <= minimum_stock) AS needs_reorder`;

const UPDATABLE = ["item_name", "unit", "minimum_stock", "supplier", "status"];

/**
 * List inventory for the current hotel.
 */
/**
 * List inventory for the current hotel.
 *
 * Supports:
 * - Server-side search: item name, supplier and unit.
 * - Server-side status filter.
 * - Server-side low-stock filter.
 * - Optional server-side pagination.
 *
 * needs_reorder is always computed by PostgreSQL.
 * hotelId always comes from authenticated user context.
 */
export async function listItems(query = {}, hotelId) {
  const conditions = ["hotel_id = $1"];
  const values = [hotelId];

  if (query.status) {
    values.push(query.status);
    conditions.push(`status = $${values.length}`);
  }

  if (query.low_stock !== undefined) {
    values.push(query.low_stock === "true");
    conditions.push(
      `(quantity <= minimum_stock) = $${values.length}`
    );
  }

  if (query.search) {
    values.push(`%${query.search}%`);
    const searchParam = `$${values.length}`;

    conditions.push(`
      (
        item_name ILIKE ${searchParam}
        OR COALESCE(supplier, '') ILIKE ${searchParam}
        OR unit ILIKE ${searchParam}
      )
    `);
  }

  const where = conditions.join(" AND ");

  // Backward compatibility:
  // Without page/limit, return the original array response.
  if (query.page === undefined && query.limit === undefined) {
    const { rows } = await pool.query(
      `SELECT ${COLUMNS}
         FROM inventory
        WHERE ${where}
        ORDER BY
        (quantity <= minimum_stock) DESC,
        item_name ASC,
        item_id ASC`,
      values
    );

    return rows;
  }

  const page = query.page ?? 1;
  const limit = query.limit ?? 30;
  const offset = (page - 1) * limit;

  // Count matching records using exactly the same filters.
  const { rows: countRows } = await pool.query(
    `SELECT COUNT(*)::int AS total
       FROM inventory
      WHERE ${where}`,
    values
  );

  const total = countRows[0].total;
  const pages = Math.ceil(total / limit);

  // Fetch only the requested page.
  // Low-stock items are globally prioritized BEFORE LIMIT/OFFSET,
  // so they appear on the first page even if their names sort later.
  const { rows } = await pool.query(
    `SELECT ${COLUMNS}
     FROM inventory
    WHERE ${where}
    ORDER BY
      (quantity <= minimum_stock) DESC,
      item_name ASC,
      item_id ASC
    LIMIT $${values.length + 1}
    OFFSET $${values.length + 2}`,
    [...values, limit, offset]
  );

  return {
    data: rows,
    meta: {
      page,
      limit,
      total,
      pages,
    },
  };
}

/**
 * Items that have reached or fallen below their reorder threshold.
 */
export async function lowStock(hotelId) {
  const { rows } = await pool.query(
    `SELECT ${COLUMNS}
       FROM inventory
      WHERE hotel_id = $1
        AND quantity <= minimum_stock
        AND status = 'Active'
      ORDER BY (minimum_stock - quantity) DESC, item_name`,
    [hotelId]
  );

  return rows;
}

/**
 * Get one inventory item belonging to the current hotel.
 */
export async function getItem(id, hotelId) {
  const { rows } = await pool.query(
    `SELECT ${COLUMNS}
       FROM inventory
      WHERE item_id = $1
        AND hotel_id = $2`,
    [id, hotelId]
  );

  if (!rows[0]) {
    throw notFoundError(`No inventory item with id ${id}.`);
  }

  return rows[0];
}

/**
 * Create an inventory item.
 *
 * Opening stock is a movement like any other. Without this row the ledger
 * starts mid-story and nothing after it reconciles.
 */
export async function createItem(data, actor = null, hotelId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // The unit must belong to this hotel or be a permitted shared unit.
    await assertValidUnit(client, data.unit, hotelId);

    const { rows } = await client.query(
      `INSERT INTO inventory
         (hotel_id, item_name, quantity, unit, minimum_stock, supplier, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING ${COLUMNS}`,
      [
        hotelId,
        data.item_name,
        data.quantity,
        data.unit,
        data.minimum_stock,
        data.supplier,
        data.status,
      ]
    );

    // Opening stock is recorded in the same transaction as the item.
    if (Number(data.quantity) > 0) {
      await client.query(
        `INSERT INTO inventory_movements
           (hotel_id, item_id, quantity_before, change, quantity_after, reason, created_by)
         VALUES ($1, $2, 0, $3, $3, 'Opening stock', $4)`,
        [
          hotelId,
          rows[0].item_id,
          data.quantity,
          actor?.user_id ?? null,
        ]
      );
    }

    await client.query("COMMIT");
    return rows[0];
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("Inventory create rollback failed:", rollbackError);
    }

    throw err;
  } finally {
    client.release();
  }
}

/**
 * Update an inventory item's descriptive and configuration fields.
 * Quantity changes must go through adjustQuantity so the ledger stays intact.
 */
export async function updateItem(id, data, hotelId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    if (data.unit !== undefined) {
      await assertValidUnit(client, data.unit, hotelId);
    }

    const { clause, values } = buildUpdate(UPDATABLE, data);
    const hotelPlaceholder = `$${values.length + 2}`;

    const { rows } = await client.query(
      `UPDATE inventory
          SET ${clause}
        WHERE item_id = $1
          AND hotel_id = ${hotelPlaceholder}
        RETURNING ${COLUMNS}`,
      [id, ...values, hotelId]
    );

    if (!rows[0]) {
      throw notFoundError(`No inventory item with id ${id}.`);
    }

    await client.query("COMMIT");
    return rows[0];
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("Inventory update rollback failed:", rollbackError);
    }

    throw err;
  } finally {
    client.release();
  }
}

/**
 * Move stock by a DELTA, and write the ledger row in the same transaction.
 *
 * Two things make the ledger trustworthy:
 *
 * - The row is written in the SAME transaction as the balance change, so the
 *   two can never disagree. Either both happened or neither did.
 *
 * - quantity_before and quantity_after are both recorded, and a CHECK
 *   constraint enforces after = before + change. Reading the history does not
 *   require replaying every row from the beginning, and a gap or a tampered
 *   row is immediately visible.
 *
 * The delta itself matters too: `SET quantity = quantity + $2` is computed by
 * Postgres while the row is locked, so two staff adjusting at once both land.
 * Read-then-write in JavaScript silently loses one.
 */
export async function adjustQuantity(
  id,
  { change, reason },
  actor = null,
  hotelId
) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const { rows: current } = await client.query(
      `SELECT item_id, item_name, quantity, unit
         FROM inventory
        WHERE item_id = $1
          AND hotel_id = $2
        FOR UPDATE`,
      [id, hotelId]
    );

    if (!current[0]) {
      throw notFoundError(`No inventory item with id ${id}.`);
    }

    const { rows: updated } = await client.query(
      `UPDATE inventory
          SET quantity = quantity + $3
        WHERE item_id = $1
          AND hotel_id = $2
          AND quantity + $3 >= 0
        RETURNING ${COLUMNS}`,
      [id, hotelId, change]
    );

    if (!updated[0]) {
      throw badRequest(
        `Cannot change ${current[0].item_name} by ${change} - only ` +
        `${current[0].quantity} ${current[0].unit} in stock. ` +
        `Stock cannot go negative.`
      );
    }

    const { rows: movement } = await client.query(
      `INSERT INTO inventory_movements
         (hotel_id, item_id, quantity_before, change, quantity_after, reason, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING movement_id, quantity_before, change, quantity_after, reason, created_at`,
      [
        hotelId,
        id,
        current[0].quantity,
        change,
        updated[0].quantity,
        reason ?? null,
        actor?.user_id ?? null,
      ]
    );

    await client.query("COMMIT");

    return { ...updated[0], movement: movement[0] };
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("Inventory adjustment rollback failed:", rollbackError);
    }

    throw err;
  } finally {
    client.release();
  }
}

/**
 * The audit trail for one item: every change, who made it and why.
 */
export async function movements(id, query = {}, hotelId) {
  // 404 early rather than returning an empty list.
  await getItem(id, hotelId);

  const limit = Math.min(
    200,
    Math.max(1, Number.parseInt(query.limit, 10) || 50)
  );

  const { rows } = await pool.query(
    `SELECT m.movement_id, m.quantity_before, m.change, m.quantity_after,
            m.reason, m.created_at,
            u.user_id AS created_by, u.full_name AS created_by_name
       FROM inventory_movements m
       LEFT JOIN users u
         ON u.user_id = m.created_by
        AND u.hotel_id = m.hotel_id
      WHERE m.item_id = $1
        AND m.hotel_id = $2
      ORDER BY m.created_at DESC, m.movement_id DESC
      LIMIT $3`,
    [id, hotelId, limit]
  );

  return rows;
}

/**
 * Deleting an item deletes its history with it (ON DELETE CASCADE), so this is
 * only allowed while the item has never moved. Anything with a ledger is
 * discontinued instead.
 *
 * The item row is locked while checking the ledger to prevent a concurrent
 * stock adjustment from creating a movement during deletion.
 */
export async function deleteItem(id, hotelId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const { rows: item } = await client.query(
      `SELECT item_id
         FROM inventory
        WHERE item_id = $1
          AND hotel_id = $2
        FOR UPDATE`,
      [id, hotelId]
    );

    if (!item[0]) {
      throw notFoundError(`No inventory item with id ${id}.`);
    }

    const { rows } = await client.query(
      `SELECT COUNT(*)::int AS count
         FROM inventory_movements
        WHERE item_id = $1
          AND hotel_id = $2`,
      [id, hotelId]
    );

    if (rows[0].count > 0) {
      throw badRequest(
        `This item has ${rows[0].count} stock movements and cannot be deleted. ` +
        `Set its status to 'Discontinued' instead.`
      );
    }

    await client.query(
      `DELETE FROM inventory
        WHERE item_id = $1
          AND hotel_id = $2`,
      [id, hotelId]
    );

    await client.query("COMMIT");
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("Inventory delete rollback failed:", rollbackError);
    }

    throw err;
  } finally {
    client.release();
  }
}
