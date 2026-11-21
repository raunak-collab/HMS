
import { requireFields, str, int, decimal, oneOf } from "./common.js";

export const PAYMENT_METHODS = ["Cash", "Card", "UPI", "NetBanking", "Wallet"];
export const PAYMENT_STATUSES = ["Pending", "Completed", "Failed", "Refunded"];

export function validateCreatePayment(body = {}) {
  requireFields(body, ["booking_id", "amount", "payment_method"]);

  return {
    booking_id: int(body.booking_id, "booking_id", { min: 1 }),

    // The CHECK constraint says amount > 0; say so here in plain English too.
    amount: decimal(body.amount, "amount", { min: 0.01 }),

    payment_method: oneOf(
      body.payment_method,
      "payment_method",
      PAYMENT_METHODS
    ),

    // Only two are sensible at creation: the money has arrived, or it is
    // awaiting a gateway. A payment cannot be BORN Refunded or Failed.
    payment_status:
      body.payment_status === undefined || body.payment_status === null
        ? "Completed"
        : oneOf(body.payment_status, "payment_status", ["Completed", "Pending"]),

    transaction_id:
      body.transaction_id === undefined || body.transaction_id === null
        ? null
        : str(body.transaction_id, "transaction_id", { max: 100 }),
  };
}

export function validatePaymentStatus(body = {}) {
  requireFields(body, ["payment_status"]);

  return {
    payment_status: oneOf(
      body.payment_status,
      "payment_status",
      PAYMENT_STATUSES
    ),

    // Required for a refund; the service enforces that, because only it knows
    // which transition is being made.
    reason:
      body.reason === undefined || body.reason === null
        ? null
        : str(body.reason, "reason", { max: 300 }),
  };
}
