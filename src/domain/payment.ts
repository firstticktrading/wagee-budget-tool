/**
 * Rules for paying for a Catering Order by card, kept free of Stripe and the
 * database so they can be tested on their own.
 */

/**
 * How long Stripe keeps a Checkout Session open. Thirty minutes is the shortest
 * Stripe allows, and the shorter it is, the sooner an abandoned checkout gives
 * its room in the Slot back.
 */
export const CHECKOUT_SESSION_MINUTES = 30;

/**
 * How long a card order holds its place in a Slot while unpaid. A little longer
 * than the Checkout Session, so a payment made in its last second still finds
 * its order holding the room when the confirmation arrives.
 */
export const PAYMENT_HOLD_MINUTES = CHECKOUT_SESSION_MINUTES + 5;

/** Stripe wants lower case ISO codes. Prices are in Australian dollars. */
export const CHECKOUT_CURRENCY = "aud";

export function paymentHoldExpiry(now: Date): Date {
  return new Date(now.getTime() + PAYMENT_HOLD_MINUTES * 60_000);
}

export function checkoutSessionExpiry(now: Date): Date {
  return new Date(now.getTime() + CHECKOUT_SESSION_MINUTES * 60_000);
}

/** What Stripe told us about a Checkout Session, in the fields we act on. */
export type PaidSession = {
  sessionId: string;
  orderId: string | null;
  paymentStatus: string;
  amountTotal: number | null;
  currency: string | null;
  paymentIntentId: string | null;
};

/** The order as it stands, in the fields a payment is checked against. */
export type OrderAwaitingPayment = {
  id: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  totalCents: number;
  stripeCheckoutSessionId: string | null;
};

export type PaymentDecision =
  | { action: "confirm" }
  | { action: "nothing"; reason: "already_paid" | "not_paid_yet" }
  | { action: "refuse"; reason: "wrong_session" | "wrong_amount" | "not_card" };

/**
 * Whether a Checkout Session's payment should mark this order paid.
 *
 * Stripe sends the same event more than once, and the customer's return to the
 * site can arrive before or after it, so this is asked repeatedly and must say
 * "nothing" every time after the first.
 */
export function decidePayment(order: OrderAwaitingPayment, session: PaidSession): PaymentDecision {
  if (order.paymentMethod !== "card") return { action: "refuse", reason: "not_card" };
  if (order.stripeCheckoutSessionId !== session.sessionId) return { action: "refuse", reason: "wrong_session" };
  if (order.paymentStatus === "paid") return { action: "nothing", reason: "already_paid" };
  if (session.paymentStatus !== "paid") return { action: "nothing", reason: "not_paid_yet" };
  if (session.amountTotal !== order.totalCents || session.currency?.toLowerCase() !== CHECKOUT_CURRENCY) {
    return { action: "refuse", reason: "wrong_amount" };
  }
  return { action: "confirm" };
}
