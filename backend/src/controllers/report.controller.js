import * as reports from "../services/report.service.js";
import { dateOnly } from "../validators/common.js";
import { badRequest } from "../middleware/error.js";

export async function summary(req, res) {
  const { from, to } = window(req);

  res.json(
    await reports.summary({ from, to }, req.user.hotel_id)
  );
}

function window(req) {
  if (!req.query.from || !req.query.to) {
    throw badRequest("Both `from` and `to` dates are required.");
  }

  return {
    from: dateOnly(req.query.from, "from"),
    to: dateOnly(req.query.to, "to"),
  };
}

function pagination(req) {
  const parseInteger = (value, fallback, field) => {
    if (value === undefined) return fallback;

    const parsed = Number(value);

    if (!Number.isSafeInteger(parsed) || parsed < 1) {
      throw badRequest(`Invalid ${field}. It must be a positive integer.`);
    }

    return parsed;
  };

  const page = parseInteger(req.query.page, 1, "page");
  const limit = parseInteger(req.query.limit, 20, "limit");

  if (limit > 100) {
    throw badRequest("Limit cannot be greater than 100.");
  }

  const offset = (page - 1) * limit;

  if (!Number.isSafeInteger(offset)) {
    throw badRequest("Requested page is too large.");
  }

  return { page, limit, offset };
}

export async function revenue(req, res) {
  const { from, to } = window(req);
  const granularity = req.query.granularity ?? "day";

  res.json(
    await reports.revenueSeries(
      { from, to, granularity },
      req.user.hotel_id
    )
  );
}

export async function rooms(req, res) {
  const { from, to } = window(req);

  res.json(
    await reports.roomPerformance(
      { from, to },
      req.user.hotel_id
    )
  );
}

export async function restaurant(req, res) {
  const { from, to } = window(req);

  res.json(
    await reports.restaurantSales(
      { from, to },
      req.user.hotel_id
    )
  );
}

export async function payments(req, res) {
  const { from, to } = window(req);

  res.json(
    await reports.paymentsSummary(
      { from, to },
      req.user.hotel_id
    )
  );
}

export async function bookingChannels(req, res) {
  const { from, to } = window(req);

  res.json(
    await reports.bookingChannelReport(
      { from, to },
      req.user.hotel_id
    )
  );
}

// Paginated endpoints

export async function roomTypes(req, res) {
  const { from, to } = window(req);
  const page = pagination(req);

  res.json(
    await reports.roomTypesPage(
      { from, to, ...page },
      req.user.hotel_id
    )
  );
}

export async function roomList(req, res) {
  const { from, to } = window(req);
  const page = pagination(req);

  res.json(
    await reports.roomListPage(
      { from, to, ...page },
      req.user.hotel_id
    )
  );
}

export async function restaurantCategories(req, res) {
  const { from, to } = window(req);
  const page = pagination(req);

  res.json(
    await reports.restaurantCategoriesPage(
      { from, to, ...page },
      req.user.hotel_id
    )
  );
}

export async function restaurantItems(req, res) {
  const { from, to } = window(req);
  const page = pagination(req);

  res.json(
    await reports.restaurantItemsPage(
      { from, to, ...page },
      req.user.hotel_id
    )
  );
}

export async function restaurantSummary(req, res) {
  const { from, to } = window(req);

  res.json(
    await reports.restaurantSummary(
      { from, to },
      req.user.hotel_id
    )
  );
}