import { DEFAULT_GST_BASIS_POINTS, gstContainedIn } from "./money";

/**
 * Source of truth for the pricing modes. The database enum is built from this
 * list, so the two cannot drift apart.
 */
export const PRICING_MODES = ["per_head", "platter", "per_kg"] as const;

export type PricingMode = (typeof PRICING_MODES)[number];

/**
 * How each pricing mode is described to a person.
 *
 * This lives beside PRICING_MODES rather than in the form that renders it: a
 * value exported from a "use client" module reaches a Server Component as a
 * client reference, not as the object, so the labels came out blank on the
 * menu list.
 */
export const MODE_LABELS: Record<PricingMode, string> = {
  per_head: "Per person",
  platter: "Per platter",
  per_kg: "Per kilo",
};

export const FULFILMENT_METHODS = ["pickup", "delivery"] as const;
export type FulfilmentMethod = (typeof FULFILMENT_METHODS)[number];

/** Enough of a cart line to price it. A Package row plus a quantity satisfies this. */
export type CartLine = {
  mode: PricingMode;
  unitPriceCents: number;
  /**
   * How many units: people for per_head, trays for platter, whole kilograms
   * for per_kg. Kilograms are sold whole for now; fractional kilos would need
   * this to carry a scale.
   */
  quantity: number;
  /**
   * How many people one unit feeds. Always 1 for per_head. Null means nobody
   * has recorded it yet, and the line then counts as feeding nobody.
   */
  serves: number | null;
};

export type DeliveryRules = {
  deliveryEnabled: boolean;
  deliveryFeeCents: number;
  /** At or above this, after any discount, delivery is free. */
  deliveryFreeOverCents: number;
};

export type Discount = {
  discountType: "percent" | "fixed";
  /** Percentage points for "percent", cents for "fixed". */
  discountValue: number;
  minSpendCents: number;
};

export type PricedOrder = {
  subtotalCents: number;
  discountCents: number;
  deliveryFeeCents: number;
  totalCents: number;
  /** GST contained in totalCents. */
  gstCents: number;
  totalServes: number;
};

/**
 * What one unit costs once a Choice is picked: the Package's own price plus the
 * Choice's signed difference. Never below zero. The result is what a cart line
 * carries as `unitPriceCents` into {@link priceOrder}.
 */
export function unitPriceCents(
  packagePriceCents: number,
  choicePriceDeltaCents: number = 0,
): number {
  return Math.max(0, packagePriceCents + choicePriceDeltaCents);
}

export function lineTotalCents(line: CartLine): number {
  return line.unitPriceCents * line.quantity;
}

/**
 * How many people a line feeds. This, not the number of lines or orders, is
 * what a Slot's capacity is measured in: four small orders and four large ones
 * are not the same load on the kitchen.
 */
export function lineServes(line: CartLine): number {
  if (line.mode === "per_head") return line.quantity;
  // Platters and kilograms work the same way: one unit feeds `serves` people.
  return (line.serves ?? 0) * line.quantity;
}

export function discountFor(
  subtotalCents: number,
  discount: Discount | null,
): number {
  if (!discount) return 0;
  if (subtotalCents < discount.minSpendCents) return 0;

  const raw =
    discount.discountType === "percent"
      ? Math.round((subtotalCents * discount.discountValue) / 100)
      : discount.discountValue;

  // Never discount below zero, and never hand money back.
  return Math.max(0, Math.min(raw, subtotalCents));
}

/**
 * Prices a whole order.
 *
 * Order of operations, which matters and is a decision rather than an accident:
 *  1. Subtotal is the sum of the lines.
 *  2. Any discount comes off the subtotal.
 *  3. The free-delivery threshold is tested against the *discounted* subtotal,
 *     so a promo code cannot be used to reach it.
 *  4. GST is extracted from the final total, since prices include it.
 */
export function priceOrder(input: {
  lines: CartLine[];
  fulfilment: FulfilmentMethod;
  rules: DeliveryRules;
  discount?: Discount | null;
  gstBasisPoints?: number;
}): PricedOrder {
  const {
    lines,
    fulfilment,
    rules,
    discount = null,
    gstBasisPoints = DEFAULT_GST_BASIS_POINTS,
  } = input;

  const subtotalCents = lines.reduce((sum, line) => sum + lineTotalCents(line), 0);
  const totalServes = lines.reduce((sum, line) => sum + lineServes(line), 0);
  const discountCents = discountFor(subtotalCents, discount);
  const afterDiscount = subtotalCents - discountCents;

  const chargesDelivery =
    fulfilment === "delivery" &&
    rules.deliveryEnabled &&
    afterDiscount < rules.deliveryFreeOverCents;

  const deliveryFeeCents = chargesDelivery ? rules.deliveryFeeCents : 0;
  const totalCents = afterDiscount + deliveryFeeCents;

  return {
    subtotalCents,
    discountCents,
    deliveryFeeCents,
    totalCents,
    gstCents: gstContainedIn(totalCents, gstBasisPoints),
    totalServes,
  };
}
