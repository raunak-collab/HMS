import {
  requireFields,
  str,
  int,
  decimal,
  oneOf,
  dateOnly,
} from "./common.js";

import { badRequest } from "../middleware/error.js";

export const RATE_PLAN_ROOM_TYPES = [
  "Standard",
  "Deluxe",
  "Suite",
];

export const MEAL_PLANS = [
  "RoomOnly",
  "Breakfast",
  "HalfBoard",
  "FullBoard",
  "AllInclusive",
];

export const CANCELLATION_TYPES = [
  "Flexible",
  "Moderate",
  "Strict",
  "NonRefundable",
];

function validateStayRange(minStay, maxStay) {
  if (maxStay !== null && maxStay !== undefined && maxStay < minStay) {
    throw badRequest("max_stay cannot be less than min_stay.");
  }
}

export function validateCreateRatePlan(body = {}) {
  requireFields(body, [
    "name",
    "code",
    "room_type",
    "base_rate",
  ]);

  const minStay =
    body.min_stay === undefined
      ? 1
      : int(body.min_stay, "min_stay", { min: 1, max: 365 });

  const maxStay =
    body.max_stay === undefined || body.max_stay === null
      ? null
      : int(body.max_stay, "max_stay", { min: 1, max: 365 });

  validateStayRange(minStay, maxStay);

  return {
    name: str(body.name, "name", { max: 80 }),

    code: str(body.code, "code", { max: 30 })
      .toUpperCase(),

    room_type: oneOf(
      body.room_type,
      "room_type",
      RATE_PLAN_ROOM_TYPES
    ),

    description:
      body.description === undefined || body.description === null
        ? null
        : str(body.description, "description", {
          max: 1000,
          min: 0,
        }),

    meal_plan:
      body.meal_plan === undefined
        ? "RoomOnly"
        : oneOf(body.meal_plan, "meal_plan", MEAL_PLANS),

    cancellation_type:
      body.cancellation_type === undefined
        ? "Flexible"
        : oneOf(
          body.cancellation_type,
          "cancellation_type",
          CANCELLATION_TYPES
        ),

    cancellation_hours:
      body.cancellation_hours === undefined
        ? 24
        : int(body.cancellation_hours, "cancellation_hours", {
          min: 0,
          max: 720,
        }),

    base_rate: decimal(body.base_rate, "base_rate", { min: 0.01 }),

    min_stay: minStay,
    max_stay: maxStay,
  };
}

export function validateUpdateRatePlan(body = {}) {
  const clean = {};

  if (body.is_public !== undefined) {
    if (typeof body.is_public !== "boolean") {
      throw badRequest("is_public must be true or false.");
    }

    clean.is_public = body.is_public;
  }

  if (body.name !== undefined) {
    clean.name = str(body.name, "name", { max: 80 });
  }

  if (body.code !== undefined) {
    clean.code = str(body.code, "code", { max: 30 }).toUpperCase();
  }

  if (body.room_type !== undefined) {
    clean.room_type = oneOf(
      body.room_type,
      "room_type",
      RATE_PLAN_ROOM_TYPES
    );
  }

  if (body.description !== undefined) {
    clean.description =
      body.description === null
        ? null
        : str(body.description, "description", {
          max: 1000,
          min: 0,
        });
  }

  if (body.meal_plan !== undefined) {
    clean.meal_plan = oneOf(body.meal_plan, "meal_plan", MEAL_PLANS);
  }

  if (body.cancellation_type !== undefined) {
    clean.cancellation_type = oneOf(
      body.cancellation_type,
      "cancellation_type",
      CANCELLATION_TYPES
    );
  }

  if (body.cancellation_hours !== undefined) {
    clean.cancellation_hours = int(
      body.cancellation_hours,
      "cancellation_hours",
      { min: 0, max: 720 }
    );
  }

  if (body.base_rate !== undefined) {
    clean.base_rate = decimal(body.base_rate, "base_rate", {
      min: 0.01,
    });
  }

  if (body.min_stay !== undefined) {
    clean.min_stay = int(body.min_stay, "min_stay", {
      min: 1,
      max: 365,
    });
  }

  if (body.max_stay !== undefined) {
    clean.max_stay =
      body.max_stay === null
        ? null
        : int(body.max_stay, "max_stay", {
          min: 1,
          max: 365,
        });
  }

  if (body.is_active !== undefined) {
    if (typeof body.is_active !== "boolean") {
      throw badRequest("is_active must be true or false.");
    }

    clean.is_active = body.is_active;
  }

  if (Object.keys(clean).length === 0) {
    throw badRequest("At least one field is required to update the rate plan.");
  }

  return clean;
}

export function validateRatePlanListQuery(query = {}) {
  const clean = {};

  const page = query.page === undefined || query.page === ""
    ? 1
    : int(query.page, "page", { min: 1, max: 1000000 });

  const limit = query.limit === undefined || query.limit === ""
    ? 20
    : int(query.limit, "limit", { min: 1, max: 100 });

  const search = query.search === undefined
    ? ""
    : str(query.search, "search", { max: 100, min: 0 }).trim();

  if (query.room_type !== undefined && query.room_type !== "") {
    clean.room_type = oneOf(
      query.room_type,
      "room_type",
      RATE_PLAN_ROOM_TYPES
    );
  }

  if (query.is_active !== undefined && query.is_active !== "") {
    if (!["true", "false"].includes(query.is_active)) {
      throw badRequest("is_active must be true or false.");
    }

    clean.is_active = query.is_active === "true";
  }

  return {
    ...clean,
    page,
    limit,
    search,
  };
}

export function validateDailyRateRange(query = {}) {
  requireFields(query, ["from", "to"]);

  const from = dateOnly(query.from, "from");
  const to = dateOnly(query.to, "to");

  if (from > to) {
    throw badRequest("from cannot be after to.");
  }

  const days =
    (Date.parse(`${to}T00:00:00Z`) -
      Date.parse(`${from}T00:00:00Z`)) /
    86400000;

  if (days > 365) {
    throw badRequest("Daily rate range cannot exceed 366 days.");
  }

  return { from, to };
}

export function validateDailyRates(body = {}) {
  if (!Array.isArray(body.rates) || body.rates.length === 0) {
    throw badRequest("rates must contain at least one daily rate.");
  }

  if (body.rates.length > 366) {
    throw badRequest("A maximum of 366 daily rates can be saved at once.");
  }

  const seenDates = new Set();

  return body.rates.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw badRequest(`rates[${index}] must be an object.`);
    }

    const stay_date = dateOnly(
      item.stay_date,
      `rates[${index}].stay_date`
    );

    if (seenDates.has(stay_date)) {
      throw badRequest(`Duplicate stay_date: ${stay_date}.`);
    }

    seenDates.add(stay_date);

    return {
      stay_date,
      rate: decimal(item.rate, `rates[${index}].rate`, {
        min: 0.01,
      }),
    };
  });
}
