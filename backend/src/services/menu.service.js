/**
 * The restaurant menu: categories and the items within them.
 *
 * This file owns the AUTHORITATIVE price. When a food order is created, the
 * order service reads the price from here and stamps it onto the order line -
 * it never trusts a price from the client. Everything else in this module
 * exists to keep that authoritative price correct and current.
 */
import { pool } from "../config/db.js";
import { notFoundError, badRequest } from "../middleware/error.js";
import { buildUpdate } from "../utils/sql.js";

// ============================================================ categories

const CATEGORY_COLS = `category_id, name, description, display_order, is_active,
                       created_at, updated_at`;

export async function listCategories(query = {}, hotelId) {
  const active = query.active ?? null;

  // Backward compatibility: old callers still receive an array.
  if (!query.paginated) {
    const { rows } = await pool.query(
      `SELECT ${CATEGORY_COLS},
        (
          SELECT COUNT(*)::int
          FROM menu_items i
          WHERE i.category_id = c.category_id
            AND i.hotel_id = c.hotel_id
            AND i.is_active
        ) AS item_count
       FROM menu_categories c
       WHERE c.hotel_id = $1
         AND ($2::bool IS NULL OR c.is_active = $2)
       ORDER BY c.display_order, c.name`,
      [hotelId, active]
    );

    return rows;
  }

  const page = query.page ?? 1;
  const limit = query.limit ?? 30;
  const offset = (page - 1) * limit;
  const search = query.search
    ? `%${query.search}%`
    : null;

  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS total
     FROM menu_categories c
     WHERE c.hotel_id = $1
       AND ($2::bool IS NULL OR c.is_active = $2)
       AND (
         $3::text IS NULL
         OR c.name ILIKE $3
         OR COALESCE(c.description, '') ILIKE $3
       )`,
    [hotelId, active, search]
  );

  const total = countResult.rows[0].total;

  const { rows } = await pool.query(
    `SELECT ${CATEGORY_COLS},
      (
        SELECT COUNT(*)::int
        FROM menu_items i
        WHERE i.category_id = c.category_id
          AND i.hotel_id = c.hotel_id
          AND i.is_active
      ) AS item_count
     FROM menu_categories c
     WHERE c.hotel_id = $1
       AND ($2::bool IS NULL OR c.is_active = $2)
       AND (
         $3::text IS NULL
         OR c.name ILIKE $3
         OR COALESCE(c.description, '') ILIKE $3
       )
     ORDER BY c.display_order, c.name
     LIMIT $4 OFFSET $5`,
    [hotelId, active, search, limit, offset]
  );

  return {
    data: rows,
    meta: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  };
}

export async function getCategory(id, hotelId) {
  const { rows } = await pool.query(
    `SELECT ${CATEGORY_COLS}
       FROM menu_categories
      WHERE category_id = $1
        AND hotel_id = $2`,
    [id, hotelId]
  );

  if (!rows[0]) {
    throw notFoundError(`No menu category with id ${id}.`);
  }

  return rows[0];
}

export async function createCategory(data, hotelId) {
  const { rows } = await pool.query(
    `INSERT INTO menu_categories
       (hotel_id, name, description, display_order)
     VALUES ($1, $2, $3, $4)
     RETURNING ${CATEGORY_COLS}`,
    [hotelId, data.name, data.description, data.display_order]
  );

  return rows[0];
}

export async function updateCategory(id, data, hotelId) {
  const { clause, values } = buildUpdate(
    ["name", "description", "display_order"],
    data
  );

  const hotelPlaceholder = values.length + 2;

  const { rows } = await pool.query(
    `UPDATE menu_categories
        SET ${clause}, updated_at = NOW()
      WHERE category_id = $1
        AND hotel_id = $${hotelPlaceholder}
      RETURNING ${CATEGORY_COLS}`,
    [id, ...values, hotelId]
  );

  if (!rows[0]) {
    throw notFoundError(`No menu category with id ${id}.`);
  }

  return rows[0];
}

/**
 * Activate or deactivate a category.
 *
 * Deactivating one also hides its items from ordering - a category nobody can
 * see should not have orderable items leaking through. The items keep their
 * own is_active flag, so reactivating the category brings back exactly what was
 * there. Existing orders are untouched: they carry stamped names and prices,
 * not live references.
 */
export async function setCategoryActive(id, isActive, hotelId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const { rows } = await client.query(
      `UPDATE menu_categories
          SET is_active = $3, updated_at = NOW()
        WHERE category_id = $1
          AND hotel_id = $2
        RETURNING ${CATEGORY_COLS}`,
      [id, hotelId, isActive]
    );

    if (!rows[0]) {
      throw notFoundError(`No menu category with id ${id}.`);
    }

    // if (!isActive) {
    //   // Take the whole category off the menu. `is_active` on the items is left
    //   // alone; is_available is the "can be ordered now" switch, and that is
    //   // what the order form checks together with the category.
    //   await client.query(
    //     `UPDATE menu_items
    //         SET is_available = false, updated_at = NOW()
    //       WHERE category_id = $1
    //         AND hotel_id = $2`,
    //     [id, hotelId]
    //   );
    // }

    await client.query("COMMIT");
    return rows[0];
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("Menu transaction rollback failed:", rollbackError);
    }
    throw err;
  } finally {
    client.release();
  }
}

// ============================================================ items

const ITEM_COLS = `i.menu_item_id, i.category_id, i.name, i.description, i.price,
                   i.is_available, i.is_active, i.created_at, i.updated_at,
                   c.name AS category_name`;

export async function listItems(query = {}, hotelId) {
  const categoryId = query.category_id ?? null;
  const active = query.active ?? null;
  const available = query.available ?? null;

  // Backward compatibility: old callers still receive an array.
  if (!query.paginated) {
    const { rows } = await pool.query(
      `SELECT ${ITEM_COLS}
       FROM menu_items i
       JOIN menu_categories c
         ON c.category_id = i.category_id
        AND c.hotel_id = i.hotel_id
       WHERE i.hotel_id = $1
         AND ($2::int IS NULL OR i.category_id = $2)
         AND ($3::bool IS NULL OR i.is_active = $3)
         AND ($4::bool IS NULL OR i.is_available = $4)
       ORDER BY c.display_order, c.name, i.name`,
      [hotelId, categoryId, active, available]
    );

    return rows;
  }

  const page = query.page ?? 1;
  const limit = query.limit ?? 30;
  const offset = (page - 1) * limit;
  const search = query.search
    ? `%${query.search}%`
    : null;

  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS total
     FROM menu_items i
     JOIN menu_categories c
       ON c.category_id = i.category_id
      AND c.hotel_id = i.hotel_id
     WHERE i.hotel_id = $1
       AND ($2::int IS NULL OR i.category_id = $2)
       AND ($3::bool IS NULL OR i.is_active = $3)
       AND ($4::bool IS NULL OR i.is_available = $4)
       AND (
         $5::text IS NULL
         OR i.name ILIKE $5
         OR COALESCE(i.description, '') ILIKE $5
         OR c.name ILIKE $5
       )`,
    [hotelId, categoryId, active, available, search]
  );

  const total = countResult.rows[0].total;

  const { rows } = await pool.query(
    `SELECT ${ITEM_COLS}
     FROM menu_items i
     JOIN menu_categories c
       ON c.category_id = i.category_id
      AND c.hotel_id = i.hotel_id
     WHERE i.hotel_id = $1
       AND ($2::int IS NULL OR i.category_id = $2)
       AND ($3::bool IS NULL OR i.is_active = $3)
       AND ($4::bool IS NULL OR i.is_available = $4)
       AND (
         $5::text IS NULL
         OR i.name ILIKE $5
         OR COALESCE(i.description, '') ILIKE $5
         OR c.name ILIKE $5
       )
     ORDER BY c.display_order, c.name, i.name
     LIMIT $6 OFFSET $7`,
    [hotelId, categoryId, active, available, search, limit, offset]
  );

  return {
    data: rows,
    meta: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  };
}

export async function getItem(id, hotelId) {
  const { rows } = await pool.query(
    `SELECT ${ITEM_COLS}
       FROM menu_items i
       JOIN menu_categories c
         ON c.category_id = i.category_id
        AND c.hotel_id = i.hotel_id
      WHERE i.menu_item_id = $1
        AND i.hotel_id = $2`,
    [id, hotelId]
  );

  if (!rows[0]) {
    throw notFoundError(`No menu item with id ${id}.`);
  }

  return rows[0];
}

/** The category must exist and be active before an item can hang off it. */
async function assertCategoryUsable(client, categoryId, hotelId) {
  const { rows } = await client.query(
    `SELECT is_active
       FROM menu_categories
      WHERE category_id = $1
        AND hotel_id = $2
      FOR UPDATE`,
    [categoryId, hotelId]
  );

  if (!rows[0]) {
    throw badRequest(`No menu category with id ${categoryId}.`);
  }

  if (!rows[0].is_active) {
    throw badRequest("That category is inactive.");
  }
}

export async function createItem(data, hotelId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    await assertCategoryUsable(client, data.category_id, hotelId);

    const { rows } = await client.query(
      `INSERT INTO menu_items
         (hotel_id, category_id, name, description, price, is_available)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING menu_item_id`,
      [
        hotelId,
        data.category_id,
        data.name,
        data.description,
        data.price,
        data.is_available,
      ]
    );

    await client.query("COMMIT");

    return getItem(rows[0].menu_item_id, hotelId);
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("Menu transaction rollback failed:", rollbackError);
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Update an item, price included.
 *
 * Changing the price here changes it for FUTURE orders only. Orders already
 * placed carry a stamped copy of the price they were charged and are never
 * touched by this - that is the whole point of stamping, and it is tested.
 */
export async function updateItem(id, data, hotelId) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    if (data.category_id !== undefined) {
      await assertCategoryUsable(client, data.category_id, hotelId);
    }

    const { clause, values } = buildUpdate(
      ["category_id", "name", "description", "price", "is_available"],
      data
    );

    const hotelPlaceholder = values.length + 2;

    const { rows } = await client.query(
      `UPDATE menu_items
          SET ${clause}, updated_at = NOW()
        WHERE menu_item_id = $1
          AND hotel_id = $${hotelPlaceholder}
        RETURNING menu_item_id`,
      [id, ...values, hotelId]
    );

    if (!rows[0]) {
      throw notFoundError(`No menu item with id ${id}.`);
    }

    await client.query("COMMIT");

    return getItem(id, hotelId);
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("Menu transaction rollback failed:", rollbackError);
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function setItemAvailability(id, isAvailable, hotelId) {
  const { rows } = await pool.query(
    `UPDATE menu_items
        SET is_available = $3, updated_at = NOW()
      WHERE menu_item_id = $1
        AND hotel_id = $2
      RETURNING menu_item_id`,
    [id, hotelId, isAvailable]
  );

  if (!rows[0]) {
    throw notFoundError(`No menu item with id ${id}.`);
  }

  return getItem(id, hotelId);
}

/**
 * Retire or restore an item. A retired item is is_active=false: it stays in the
 * database (old orders still reference it) but drops out of the orderable menu.
 *
 * The two flags move together here, symmetrically: retiring clears
 * is_available (so no stale path can order it), and restoring sets it back to
 * available (an item you deliberately bring back should be sellable, not
 * silently active-but-hidden). Day-to-day "Unavailable" toggles (out of paneer today) use the
 * availability endpoint instead, which leaves is_active alone.
 */
export async function setItemActive(id, isActive, hotelId) {
  const { rows } = await pool.query(
    `UPDATE menu_items
        SET is_active = $3, is_available = $3, updated_at = NOW()
      WHERE menu_item_id = $1
        AND hotel_id = $2
      RETURNING menu_item_id`,
    [id, hotelId, isActive]
  );

  if (!rows[0]) {
    throw notFoundError(`No menu item with id ${id}.`);
  }

  return getItem(id, hotelId);
}

/**
 * Read an item FOR ORDERING, inside the caller's transaction.
 *
 * This is the gate the order service goes through. It returns the authoritative
 * price and refuses anything that cannot legitimately be sold, with a message
 * that says which of the three reasons it was.
 */
export async function resolveOrderableItem(client, menuItemId, hotelId) {
  const { rows } = await client.query(
    `SELECT i.menu_item_id, i.name, i.price, i.is_active, i.is_available,
            c.is_active AS category_is_active
       FROM menu_items i
       JOIN menu_categories c
         ON c.category_id = i.category_id
        AND c.hotel_id = i.hotel_id
      WHERE i.menu_item_id = $1
        AND i.hotel_id = $2`,
    [menuItemId, hotelId]
  );

  const item = rows[0];

  if (!item) {
    throw badRequest(`No menu item with id ${menuItemId}.`);
  }

  if (!item.is_active) {
    throw badRequest(`"${item.name}" is no longer on the menu.`);
  }

  if (!item.category_is_active) {
    throw badRequest(`The category for "${item.name}" is inactive.`);
  }

  if (!item.is_available) {
    throw badRequest(`"${item.name}" is not available right now.`);
  }

  return item;
}