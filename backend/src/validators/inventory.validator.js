import { requireFields, str, decimal, oneOf } from "./common.js";
import { badRequest } from "../middleware/error.js";

export const ITEM_STATUSES = ["Active", "Discontinued"];

export function validateCreateItem(body) {
  requireFields(body, ["item_name", "unit"]);

  return {
    item_name: str(body.item_name, "item_name", { max: 100 }),
    unit: str(body.unit, "unit", { max: 20 }),

    quantity: decimal(body.quantity ?? 0, "quantity", { min: 0 }),

    minimum_stock: decimal(
      body.minimum_stock ?? 0,
      "minimum_stock",
      { min: 0 }
    ),

    supplier:
      body.supplier === undefined || body.supplier === null
        ? null
        : str(body.supplier, "supplier", { max: 100 }),

    status:
      body.status === undefined || body.status === null
        ? "Active"
        : oneOf(body.status, "status", ITEM_STATUSES),
  };
}

export function validateUpdateItem(body) {
  const clean = {};

  if (body.item_name !== undefined) {
    clean.item_name = str(body.item_name, "item_name", { max: 100 });
  }

  if (body.unit !== undefined) {
    clean.unit = str(body.unit, "unit", { max: 20 });
  }

  if (body.minimum_stock !== undefined) {
    clean.minimum_stock = decimal(
      body.minimum_stock,
      "minimum_stock",
      { min: 0 }
    );
  }

  if (body.supplier !== undefined) {
    clean.supplier =
      body.supplier === null
        ? null
        : str(body.supplier, "supplier", { max: 100 });
  }

  if (body.status !== undefined) {
    clean.status = oneOf(body.status, "status", ITEM_STATUSES);
  }

  if (Object.keys(clean).length === 0) {
    throw badRequest("Send at least one field to update.");
  }

  return clean;
}

/**
 * Note what is NOT updatable above: quantity.
 *
 * Setting a stock level to an absolute number loses the reason it changed and
 * silently overwrites anyone else's concurrent change. Stock moves through
 * /adjust, by a delta, so "+50 delivered" and "-2 broken" are what the system
 * actually records - and every one of them writes a row to
 * inventory_movements.
 */
export function validateAdjust(body) {
  requireFields(body, ["change", "reason"]);

  const change = decimal(body.change, "change");

  if (Number(change) === 0) {
    throw badRequest("change must be a non-zero number, e.g. 50 or -2.");
  }

  /**
   * A reason is REQUIRED. It used to be optional and then thrown away, which
   * is how a stock ledger becomes a list of unexplained numbers. If someone
   * cannot say why the count changed, the count should not change.
   */
  return {
    change,
    reason: str(body.reason, "reason", { max: 300 }),
  };
}
