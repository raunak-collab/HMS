
import { requireFields, str, int, decimal } from "./common.js";
import { badRequest } from "../middleware/error.js";

/**
 * Menu prices are NUMERIC and validated as decimal strings - never parsed into
 * a JavaScript float on the way in, for the same reason the rest of the money
 * in this system never is.
 */
export const MAX_MENU_PRICE = 100000; // a sane ceiling; a lakh-rupee dish is a typo

export function validateCreateCategory(body = {}) {
  requireFields(body, ["name"]);

  return {
    name: str(body.name, "name", { max: 60 }),

    description:
      body.description === undefined || body.description === null
        ? null
        : str(body.description, "description", { max: 1000 }),

    display_order:
      body.display_order === undefined
        ? 0
        : int(body.display_order, "display_order", { min: 0, max: 9999 }),
  };
}

export function validateUpdateCategory(body = {}) {
  const clean = {};

  if (body.name !== undefined) {
    clean.name = str(body.name, "name", { max: 60 });
  }

  if (body.description !== undefined) {
    clean.description =
      body.description === null
        ? null
        : str(body.description, "description", { max: 1000 });
  }

  if (body.display_order !== undefined) {
    clean.display_order = int(body.display_order, "display_order", {
      min: 0,
      max: 9999,
    });
  }

  if (Object.keys(clean).length === 0) {
    throw badRequest("At least one field is required to update the category.");
  }

  return clean;
}

export function validateCreateItem(body = {}) {
  requireFields(body, ["category_id", "name", "price"]);

  return {
    category_id: int(body.category_id, "category_id", { min: 1 }),
    name: str(body.name, "name", { max: 100 }),

    description:
      body.description === undefined || body.description === null
        ? null
        : str(body.description, "description", { max: 1000 }),

    price: validatePrice(body.price),

    is_available:
      body.is_available === undefined
        ? true
        : bool(body.is_available, "is_available"),
  };
}

export function validateUpdateItem(body = {}) {
  const clean = {};

  if (body.category_id !== undefined) {
    clean.category_id = int(body.category_id, "category_id", { min: 1 });
  }

  if (body.name !== undefined) {
    clean.name = str(body.name, "name", { max: 100 });
  }

  if (body.description !== undefined) {
    clean.description =
      body.description === null
        ? null
        : str(body.description, "description", { max: 1000 });
  }

  if (body.price !== undefined) {
    clean.price = validatePrice(body.price);
  }

  if (body.is_available !== undefined) {
    clean.is_available = bool(body.is_available, "is_available");
  }

  if (Object.keys(clean).length === 0) {
    throw badRequest("At least one field is required to update the menu item.");
  }

  return clean;
}

export function validateAvailability(body = {}) {
  requireFields(body, ["is_available"]);
  return bool(body.is_available, "is_available");
}

export function validateActiveState(body = {}) {
  requireFields(body, ["is_active"]);
  return bool(body.is_active, "is_active");
}

/** Strictly positive, capped, and never a float. */
function validatePrice(value) {
  const price = decimal(value, "price", { min: 0 });

  // Compare decimal strings without converting money to a JavaScript float.
  const [wholePart, fractionPart = ""] = price.split(".");
  const whole = wholePart.replace(/^-/, "");

  if (
    whole === "0" &&
    !/[1-9]/.test(fractionPart)
  ) {
    throw badRequest("price must be greater than zero.");
  }

  const normalizedWhole = whole.replace(/^0+(?=\d)/, "");
  const maxWhole = String(MAX_MENU_PRICE);

  if (
    normalizedWhole.length > maxWhole.length ||
    (normalizedWhole.length === maxWhole.length &&
      normalizedWhole > maxWhole)
  ) {
    throw badRequest(
      `price of ${price} is above the ${MAX_MENU_PRICE} limit. Check the amount.`
    );
  }

  return price;
}

/** Accepts real booleans and the "true"/"false" strings a form sends. */
function bool(value, field) {
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;

  throw badRequest(`${field} must be true or false.`);
}

function optionalQueryBool(value, field) {
  if (value === undefined) return undefined;

  if (value === "true") return true;
  if (value === "false") return false;

  throw badRequest(`${field} must be true or false.`);
}

function validateMenuListQuery(query = {}) {
  const rawSearch =
    typeof query.search === "string" ? query.search.trim() : "";

  if (query.search !== undefined && typeof query.search !== "string") {
    throw badRequest("search must be text.");
  }

  const search = rawSearch
    ? str(rawSearch, "search", { min: 1, max: 100 })
    : undefined;

  const paginated =
    query.page !== undefined ||
    query.limit !== undefined ||
    query.search !== undefined;

  const page =
    query.page === undefined
      ? 1
      : int(query.page, "page", { min: 1, max: 1000000 });

  const limit =
    query.limit === undefined
      ? 30
      : int(query.limit, "limit", { min: 1, max: 100 });

  return { search, page, limit, paginated };
}

export function validateListCategoriesQuery(query = {}) {
  const base = validateMenuListQuery(query);

  return {
    ...base,
    active: optionalQueryBool(query.active, "active"),
  };
}

export function validateListItemsQuery(query = {}) {
  const base = validateMenuListQuery(query);

  return {
    ...base,
    category_id:
      query.category_id === undefined
        ? undefined
        : int(query.category_id, "category_id", { min: 1 }),
    active: optionalQueryBool(query.active, "active"),
    available: optionalQueryBool(query.available, "available"),
  };
}