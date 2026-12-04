import type { IsoDate } from "./lead-time";

/** Enough of a Slot to decide whether it can take an order. */
export type SlotLike = {
  serviceDate: IsoDate;
  /** Capacity counted in servings, not orders. */
  capacityServes: number;
  maxOrders: number;
  /** After this moment the Slot cannot be ordered into. */
  cutoffAt: Date;
  /** Closed by hand, whatever capacity remains. */
  closed: boolean;
};

export type SlotUsage = {
  servesBooked: number;
  orderCount: number;
};

export const UNAVAILABLE_REASONS = [
  "closed",
  "too_soon",
  "past_cutoff",
  "order_limit_reached",
  "not_enough_capacity",
] as const;
export type UnavailableReason = (typeof UNAVAILABLE_REASONS)[number];

export type SlotAvailability = {
  available: boolean;
  reason: UnavailableReason | null;
  servesRemaining: number;
  ordersRemaining: number;
};

export const UNAVAILABLE_MESSAGES: Record<UnavailableReason, string> = {
  closed: "Not available",
  too_soon: "Needs more notice",
  past_cutoff: "Orders have closed",
  order_limit_reached: "Fully booked",
  not_enough_capacity: "Not enough left for an order this size",
};

/**
 * Whether a Slot can take this order.
 *
 * Checks run in the order a customer would find most useful: a slot that is
 * closed or too soon is reported as such before we start talking about capacity.
 */
export function slotAvailability(input: {
  slot: SlotLike;
  usage: SlotUsage;
  requiredServes: number;
  earliestServiceDate: IsoDate;
  now: Date;
}): SlotAvailability {
  const { slot, usage, requiredServes, earliestServiceDate, now } = input;

  const servesRemaining = Math.max(0, slot.capacityServes - usage.servesBooked);
  const ordersRemaining = Math.max(0, slot.maxOrders - usage.orderCount);
  const base = { servesRemaining, ordersRemaining };

  const deny = (reason: UnavailableReason): SlotAvailability => ({
    available: false,
    reason,
    ...base,
  });

  if (slot.closed) return deny("closed");
  // String comparison is safe: both are YYYY-MM-DD.
  if (slot.serviceDate < earliestServiceDate) return deny("too_soon");
  if (now >= slot.cutoffAt) return deny("past_cutoff");
  if (ordersRemaining <= 0) return deny("order_limit_reached");
  if (requiredServes > servesRemaining) return deny("not_enough_capacity");

  return { available: true, reason: null, ...base };
}
