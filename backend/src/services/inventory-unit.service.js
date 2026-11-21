/**
 * Inventory units - a predefined list, extensible by Manager/Admin.
 *
 * `unit` on the inventory table stays free VARCHAR(20) (no schema change
 * there); this table is the list of names that are considered valid, so a
 * new item cannot be given a made-up unit that means something different to
 * every person who types it.
 *
 * Each hotel's custom units belong to that hotel. The hotel_id is always
 * supplied by the authenticated backend, never trusted from the client.
 */
import { pool } from "../config/db.js";
import { badRequest, conflict } from "../middleware/error.js";

export async function listUnits(hotelId) {
  const { rows } = await pool.query(
    `SELECT unit_id, unit_name, is_custom
       FROM inventory_units
      WHERE hotel_id = $1
      ORDER BY is_custom, unit_name`,
    [hotelId]
  );

  return rows;
}

export async function unitExists(client, unitName, hotelId) {
  const { rows } = await client.query(
    `SELECT 1
       FROM inventory_units
      WHERE unit_name = $1
        AND hotel_id = $2`,
    [unitName, hotelId]
  );

  return Boolean(rows[0]);
}

export async function assertValidUnit(client, unitName, hotelId) {
  if (!(await unitExists(client, unitName, hotelId))) {
    throw badRequest(
      `"${unitName}" is not a recognised unit. Pick one from the list, or add it as a custom unit first.`
    );
  }
}

/** Manager/Admin only (enforced in the route) - a new custom unit. */
export async function createUnit(unitName, actor = null, hotelId) {
  const { rows } = await pool.query(
    `INSERT INTO inventory_units
       (hotel_id, unit_name, is_custom, created_by)
     VALUES ($1, $2, TRUE, $3)
     ON CONFLICT (hotel_id, unit_name) DO NOTHING
     RETURNING unit_id, unit_name, is_custom`,
    [hotelId, unitName, actor?.user_id ?? null]
  );

  if (!rows[0]) {
    throw conflict(`"${unitName}" already exists.`);
  }

  return rows[0];
}
