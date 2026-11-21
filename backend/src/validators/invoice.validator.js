import { decimal, int } from "./common.js";

/**
 * gst_percent is an INPUT with a configurable default, not a constant.
 *
 * GST on hotel rooms in India depends on the tariff and on legislation that
 * changes. Leaving it undefined here means the service falls back to
 * GST_PERCENT from the environment (see lib/billing.js), and whatever rate is
 * actually used gets stamped onto the invoice row - so changing the default
 * next year never rewrites last year's bills.
 */
export function validateGenerateInvoice(body = {}) {
  const clean = {};
  if (body.gst_percent !== undefined) {
    clean.gst_percent = int(body.gst_percent, "gst_percent", { min: 0, max: 50 });
  }
  clean.discount =
    body.discount === undefined ? "0" : decimal(body.discount, "discount", { min: 0 });
  return clean;
}
