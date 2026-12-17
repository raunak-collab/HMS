
import * as reports from "../services/report.service.js";
import { dateOnly } from "../validators/common.js";
import { badRequest } from "../middleware/error.js";

/**
 * Management report summary. `from` and `to` are required, real dates; the
 * service owns the window rule (from < to, <= 366 days) and every aggregate.
 */
export async function summary(req, res) {
  if (!req.query.from || !req.query.to) {
    throw badRequest("Both `from` and `to` dates are required.");
  }

  const from = dateOnly(req.query.from, "from");
  const to = dateOnly(req.query.to, "to");

  res.json(await reports.summary(
    { from, to },
    req.user.hotel_id
  ));
}

/** Shared: both dates required and real. */
function window(req) {
  if (!req.query.from || !req.query.to) {
    throw badRequest("Both `from` and `to` dates are required.");
  }

  return {
    from: dateOnly(req.query.from, "from"),
    to: dateOnly(req.query.to, "to"),
  };
}

/** Phase 2: billed revenue bucketed by day or month. */
export async function revenue(req, res) {
  const { from, to } = window(req);
  const granularity = req.query.granularity ?? "day";

  res.json(await reports.revenueSeries(
    { from, to, granularity },
    req.user.hotel_id
  ));
}

/** Phase 2: room-night performance per room and per room type. */
export async function rooms(req, res) {
  const { from, to } = window(req);

  res.json(await reports.roomPerformance(
    { from, to },
    req.user.hotel_id
  ));
}

/** Phase 3A: restaurant (F&B) sales — total, by category, top items. */
export async function restaurant(req, res) {
  const { from, to } = window(req);

  res.json(await reports.restaurantSales(
    { from, to },
    req.user.hotel_id
  ));
}

/** Phase 3A: payment summary — collected, by method, refunds, net. */
export async function payments(req, res) {
  const { from, to } = window(req);

  res.json(await reports.paymentsSummary(
    { from, to },
    req.user.hotel_id
  ));
}

/**
 * Phase 2: booking-channel analytics.
 *
 * Date bases:
 * - Reservations: booking/reservation-group created_at
 * - Revenue: invoice generated_at
 * - Cancellations: cancelled bookings by check_in date
 */
export async function bookingChannels(req, res) {
  const { from, to } = window(req);

  res.json(await reports.bookingChannelReport(
    { from, to },
    req.user.hotel_id
  ));
}