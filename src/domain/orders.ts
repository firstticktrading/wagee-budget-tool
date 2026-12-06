import { z } from "zod";
import type { FulfilmentMethod } from "./pricing";

/**
 * Rules for the staff side of a Catering Order: which status it can move to,
 * when it may be cancelled or refunded, and how the orders list is filtered.
 * Nothing here touches the database.
 */

export const CATERING_ORDER_STATUSES = [
  "draft",
  "pending",
  "confirmed",
  "in_production",
  "ready",
  "fulfilled",
  "cancelled",
] as const;
export type CateringOrderStatus = (typeof CATERING_ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = ["unpaid", "deposit_paid", "paid", "refunded"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_METHODS = ["card", "invoice"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/**
 * The working order of a Catering Order, from placed to handed over. A draft
 * has not been placed and a cancelled order has left the line, so neither is
 * in it.
 */
export const STATUS_FLOW = ["pending", "confirmed", "in_production", "ready", "fulfilled"] as const;
type FlowStatus = (typeof STATUS_FLOW)[number];

/** What staff see. "fulfilled" reads as collected or delivered: see statusLabel. */
const STATUS_LABELS: Record<CateringOrderStatus, string> = {
  draft: "Draft",
  pending: "New",
  confirmed: "Confirmed",
  in_production: "In the kitchen",
  ready: "Ready",
  fulfilled: "Handed over",
  cancelled: "Cancelled",
};

export function statusLabel(status: CateringOrderStatus, fulfilment?: FulfilmentMethod): string {
  if (status === "fulfilled" && fulfilment) return fulfilment === "delivery" ? "Delivered" : "Collected";
  return STATUS_LABELS[status];
}

/**
 * A card order whose customer is still on the payment page, or walked away
 * from it and has not been swept up yet: it is in its Payment Hold, so the
 * kitchen should not start on it.
 */
export function awaitingPayment(order: {
  status: CateringOrderStatus;
  paymentHoldExpiresAt: Date | null;
}): boolean {
  return order.status === "pending" && order.paymentHoldExpiresAt !== null;
}

/** The button that moves an order into a status. */
export function moveLabel(to: CateringOrderStatus, fulfilment: FulfilmentMethod): string {
  switch (to) {
    case "confirmed":
      return "Confirm";
    case "in_production":
      return "Start in the kitchen";
    case "ready":
      return "Mark ready";
    case "fulfilled":
      return fulfilment === "delivery" ? "Mark delivered" : "Mark collected";
    default:
      return `Move to ${STATUS_LABELS[to].toLowerCase()}`;
  }
}

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  unpaid: "Unpaid",
  deposit_paid: "Deposit paid",
  paid: "Paid",
  refunded: "Refunded",
};

function isFlow(s: CateringOrderStatus): s is FlowStatus {
  return (STATUS_FLOW as readonly string[]).includes(s);
}

/**
 * Where staff may move an order. Forward to any later step, because a busy
 * kitchen skips "In the kitchen" as often as not, or back one step, to undo a
 * mis-tap ("Mark collected" on the wrong row is easy). Cancelling is separate,
 * because it needs a reason, and a cancelled order is finished.
 */
export function statusMoves(from: CateringOrderStatus): CateringOrderStatus[] {
  if (!isFlow(from)) return [];
  const i = STATUS_FLOW.indexOf(from);
  const back = i > 0 ? [STATUS_FLOW[i - 1]] : [];
  return [...STATUS_FLOW.slice(i + 1), ...back];
}

export function mayMoveOrder(from: CateringOrderStatus, to: CateringOrderStatus): boolean {
  return statusMoves(from).includes(to);
}

/** Food that has not been handed over can be cancelled. */
export function mayCancelOrder(status: CateringOrderStatus): boolean {
  return isFlow(status) && status !== "fulfilled";
}

export const MAX_CANCEL_REASON = 500;

export const CancelReason = z
  .string()
  .trim()
  .min(1, "Say why it's being cancelled")
  .max(MAX_CANCEL_REASON, "Keep the reason under 500 characters");

// ---------------------------------------------------------------------------
// Refunds
// ---------------------------------------------------------------------------

/**
 * What a refund can still return: what was taken by card, less what has
 * already gone back. An invoiced order was never charged, so it is cancelled
 * instead and simply left off the invoice.
 */
export function refundableCents(order: {
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  totalCents: number;
  depositCents: number;
  refundedCents: number;
}): number {
  if (order.paymentMethod !== "card" || order.paymentStatus === "refunded") return 0;
  const taken =
    order.paymentStatus === "paid"
      ? order.totalCents
      : order.paymentStatus === "deposit_paid"
        ? order.depositCents
        : 0;
  return Math.max(0, taken - order.refundedCents);
}

/** Payment status after a refund: "refunded" only once every cent is back. */
export function paymentStatusAfterRefund(
  current: PaymentStatus,
  refundableBefore: number,
  refundCents: number,
): PaymentStatus {
  return refundCents >= refundableBefore ? "refunded" : current;
}

// ---------------------------------------------------------------------------
// The orders list
// ---------------------------------------------------------------------------

export const ORDER_WHEN = ["upcoming", "past"] as const;

/** "open" is everything still in play: not cancelled, not a draft. The default. */
export const STATUS_FILTERS = ["open", "all", ...STATUS_FLOW, "cancelled"] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number];

export const STATUS_FILTER_LABELS: Record<StatusFilter, string> = {
  open: "All but cancelled",
  all: "Everything",
  pending: STATUS_LABELS.pending,
  confirmed: STATUS_LABELS.confirmed,
  in_production: STATUS_LABELS.in_production,
  ready: STATUS_LABELS.ready,
  fulfilled: "Collected or delivered",
  cancelled: STATUS_LABELS.cancelled,
};

const blankToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);
const one = (v: unknown) => (Array.isArray(v) ? v[0] : v);
/** A bad value in the address bar falls back to the default rather than erroring. */
const lenient = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => blankToUndefined(one(v)), schema.optional()).catch(undefined);

export const OrderFilters = z.object({
  when: lenient(z.enum(ORDER_WHEN)).transform((v) => v ?? "upcoming"),
  date: lenient(z.iso.date()),
  slot: lenient(z.uuid()),
  status: lenient(z.enum(STATUS_FILTERS)).transform((v) => v ?? "open"),
  payment: lenient(z.enum(PAYMENT_STATUSES)),
});
export type OrderFilters = z.output<typeof OrderFilters>;

export function parseOrderFilters(params: Record<string, string | string[] | undefined>): OrderFilters {
  return OrderFilters.parse(params);
}

/** Which order statuses a status filter lets through. */
export function statusesFor(filter: StatusFilter): CateringOrderStatus[] {
  if (filter === "all") return [...STATUS_FLOW, "cancelled"];
  if (filter === "open") return [...STATUS_FLOW];
  return [filter];
}
