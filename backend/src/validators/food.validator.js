import { requireFields, int, oneOf, str, dateOnly } from "./common.js";
import { badRequest } from "../middleware/error.js";

export const ORDER_STATUSES = ["Pending", "Preparing", "Served", "Cancelled"];

export const MAX_ITEM_QUANTITY = 99;
export const MAX_ORDER_LINES = 50;

/**
 * A food order now names MENU ITEMS, not prices.
 *
 * The client sends only what it is allowed to decide - which item, how many.
 * It sends no price, no unit_price and no total_amount, and if it does they are
 * ignored. The price is the menu's to state, and the total is the server's to
 * compute from the menu. This is the whole point of the menu feature: there is
 * now an authoritative source of truth, so the client stops being one.
 */
export function validateCreateOrder(body) {
  requireFields(body, ["booking_id", "items"]);

  if (!Array.isArray(body.items) || body.items.length === 0) {
    throw badRequest("items must be a non-empty array.");
  }
  if (body.items.length > MAX_ORDER_LINES) {
    throw badRequest(`An order cannot have more than ${MAX_ORDER_LINES} lines.`);
  }

  return {
    booking_id: int(body.booking_id, "booking_id", { min: 1 }),
    items: body.items.map((item, index) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        throw badRequest(`items[${index}] must be an object.`);
      }
      requireFields(item, ["menu_item_id", "quantity"]);
      return {
        menu_item_id: int(item.menu_item_id, `items[${index}].menu_item_id`, { min: 1 }),
        quantity: int(item.quantity, `items[${index}].quantity`, {
          min: 1, max: MAX_ITEM_QUANTITY,
        }),
      };
    }),
  };
}

export function validateOrderStatus(body) {
  requireFields(body, ["status"]);
  return oneOf(body.status, "status", ORDER_STATUSES);
}


/** Validate GET /food-orders filters and pagination before they reach SQL. */
export function validateOrderListQuery(query = {}) {
  const clean = {};

  if (query.status !== undefined && query.status !== "") {
    clean.status = oneOf(query.status, "status", ORDER_STATUSES);
  }

  if (query.booking_id !== undefined && query.booking_id !== "") {
    clean.booking_id = int(query.booking_id, "booking_id", { min: 1 });
  }

  if (query.search !== undefined && query.search !== "") {
    clean.search = str(query.search, "search", { max: 100 });
  }

  if (query.date !== undefined && query.date !== "") {
    clean.date = dateOnly(query.date, "date");
  }

  clean.page = query.page === undefined || query.page === ""
    ? 1
    : int(query.page, "page", { min: 1 });
  clean.limit = query.limit === undefined || query.limit === ""
    ? 30
    : int(query.limit, "limit", { min: 1, max: 100 });

  return clean;
}