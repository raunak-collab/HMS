import { requireFields, str, decimal, oneOf, int } from "./common.js";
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
 * Stock moves through /adjust by a delta. Every change writes a movement
 * row with a mandatory reason.
 */
export function validateAdjust(body) {
  requireFields(body, ["change", "reason"]);

  const change = decimal(body.change, "change");

  if (Number(change) === 0) {
    throw badRequest("change must be a non-zero number, e.g. 50 or -2.");
  }

  return {
    change,
    reason: str(body.reason, "reason", { max: 300 }),
  };
}

/**
 * Validate inventory listing filters and optional pagination.
 *
 * Pagination is opt-in to preserve the existing array response for
 * callers that do not send page or limit.
 */
export function validateListItemsQuery(query = {}) {
  const clean = {};

  if (query.status !== undefined && query.status !== "") {
    clean.status = oneOf(query.status, "status", ITEM_STATUSES);
  }

  if (query.low_stock !== undefined && query.low_stock !== "") {
    if (query.low_stock !== "true" && query.low_stock !== "false") {
      throw badRequest("low_stock must be true or false.");
    }

    clean.low_stock = query.low_stock;
  }

  if (query.search !== undefined) {
    if (typeof query.search !== "string") {
      throw badRequest("search must be a string.");
    }

    const search = query.search.trim();

    if (search) {
      clean.search = str(search, "search", { max: 100 });
    }
  }

  if (query.page !== undefined || query.limit !== undefined) {
    clean.page =
      query.page === undefined
        ? 1
        : int(query.page, "page", { min: 1 });

    clean.limit =
      query.limit === undefined
        ? 30
        : int(query.limit, "limit", { min: 1, max: 100 });
  }

  return clean;
}