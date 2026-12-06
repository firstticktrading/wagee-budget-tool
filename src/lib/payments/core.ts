import { and, eq } from "drizzle-orm";
import type { Db } from "@/db";
import { cateringOrders } from "@/db/schema";
import {
  type PaidSession,
  type PaymentDecision,
  checkoutSessionExpiry,
  decidePayment,
} from "@/domain/payment";

/**
 * The few things this app asks of Stripe Checkout. Written as an interface so
 * tests can stand in for Stripe; `stripe-gateway.ts` is the real one.
 */
export interface CheckoutGateway {
  createSession(input: {
    orderId: string;
    cafeId: string;
    reference: string;
    description: string;
    amountCents: number;
    customerEmail: string | null;
    successUrl: string;
    cancelUrl: string;
    expiresAt: Date;
  }): Promise<{ id: string; url: string }>;
  retrieveSession(sessionId: string): Promise<PaidSession>;
  /** Closes an open session so it can no longer be paid. False if it was already complete. */
  expireSession(sessionId: string): Promise<boolean>;
}

export type StartPaymentResult = { ok: true; url: string } | { ok: false; error: string };

/**
 * Opens a Stripe Checkout Session for a just-placed card order and records it
 * on the order. If Stripe cannot be reached the order is cancelled on the spot,
 * so a failed attempt does not sit in the Slot until its Payment Hold lapses.
 */
export async function startCardPayment(
  db: Db,
  gateway: CheckoutGateway,
  input: { orderId: string; cafeName: string; baseUrl: string },
  now: Date = new Date(),
): Promise<StartPaymentResult> {
  const [order] = await db.select().from(cateringOrders).where(eq(cateringOrders.id, input.orderId)).limit(1);
  if (!order || order.paymentMethod !== "card" || order.paymentStatus !== "unpaid") {
    return { ok: false, error: "This order cannot be paid for by card." };
  }

  let session: { id: string; url: string };
  try {
    session = await gateway.createSession({
      orderId: order.id,
      cafeId: order.cafeId,
      reference: order.reference,
      description: `${input.cafeName} catering order ${order.reference}`,
      amountCents: order.totalCents,
      customerEmail: order.customerEmail,
      successUrl: `${input.baseUrl}/orders/${order.id}?session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${input.baseUrl}/checkout/cancel?order=${order.id}`,
      expiresAt: checkoutSessionExpiry(now),
    });
  } catch (err) {
    console.error(`[payments] Could not open a Checkout Session for ${order.reference}`, err);
    await releaseUnpaidOrder(db, { orderId: order.id }, now);
    return { ok: false, error: "We couldn't start the card payment. Nothing was charged. Please try again." };
  }

  await db
    .update(cateringOrders)
    .set({ stripeCheckoutSessionId: session.id, updatedAt: now })
    .where(eq(cateringOrders.id, order.id));
  return { ok: true, url: session.url };
}

export type ConfirmResult = PaymentDecision | { action: "nothing"; reason: "no_such_order" };

/**
 * Marks an order paid and confirmed from a paid Checkout Session.
 *
 * Safe to call any number of times, from the webhook and from the customer's
 * return to the site in either order: the row is locked and checked, and the
 * update only happens while the order is still unpaid.
 */
export async function confirmPaidOrder(db: Db, session: PaidSession, now: Date = new Date()): Promise<ConfirmResult> {
  return db.transaction(async (tx) => {
    const [order] = await tx
      .select()
      .from(cateringOrders)
      .where(eq(cateringOrders.stripeCheckoutSessionId, session.sessionId))
      .for("update");
    if (!order) return { action: "nothing", reason: "no_such_order" } as const;

    const decision = decidePayment(order, session);
    if (decision.action !== "confirm") {
      if (decision.action === "refuse") {
        console.error(`[payments] Refused payment for ${order.reference}: ${decision.reason}`, session);
      }
      return decision;
    }

    // An order cancelled while its payment was in flight stays cancelled, but
    // is recorded as paid so the cafe can see it and refund it.
    if (order.status === "cancelled") {
      console.error(`[payments] ${order.reference} was paid after it was cancelled. It needs a refund.`);
    }
    await tx
      .update(cateringOrders)
      .set({
        paymentStatus: "paid",
        stripePaymentIntentId: session.paymentIntentId,
        paymentHoldExpiresAt: null,
        status: order.status === "pending" ? "confirmed" : order.status,
        confirmedAt: order.status === "pending" ? now : order.confirmedAt,
        updatedAt: now,
      })
      .where(and(eq(cateringOrders.id, order.id), eq(cateringOrders.paymentStatus, "unpaid")));
    return decision;
  });
}

/**
 * Cancels a card order that was never paid for, giving its room in the Slot
 * back. Does nothing to an order that has been paid, confirmed or already
 * cancelled, so it is safe to call from a duplicate or late event.
 */
export async function releaseUnpaidOrder(
  db: Db,
  where: { orderId: string } | { sessionId: string },
  now: Date = new Date(),
): Promise<boolean> {
  const match =
    "orderId" in where
      ? eq(cateringOrders.id, where.orderId)
      : eq(cateringOrders.stripeCheckoutSessionId, where.sessionId);
  const rows = await db
    .update(cateringOrders)
    .set({ status: "cancelled", cancelledAt: now, paymentHoldExpiresAt: null, updatedAt: now })
    .where(
      and(
        match,
        eq(cateringOrders.paymentMethod, "card"),
        eq(cateringOrders.paymentStatus, "unpaid"),
        eq(cateringOrders.status, "pending"),
      ),
    )
    .returning({ id: cateringOrders.id });
  return rows.length > 0;
}

/**
 * The customer pressed back on Stripe's page. Close the session first, so it
 * cannot be paid after we have given the room away, then cancel the order.
 */
export async function abandonCardPayment(
  db: Db,
  gateway: CheckoutGateway,
  orderId: string,
  now: Date = new Date(),
): Promise<"cancelled" | "already_settled"> {
  const [order] = await db
    .select({ sessionId: cateringOrders.stripeCheckoutSessionId })
    .from(cateringOrders)
    .where(
      and(
        eq(cateringOrders.id, orderId),
        eq(cateringOrders.paymentStatus, "unpaid"),
        eq(cateringOrders.status, "pending"),
      ),
    )
    .limit(1);
  if (!order) return "already_settled";

  if (order.sessionId) {
    const closed = await gateway.expireSession(order.sessionId);
    if (!closed) {
      // Paid in another tab, or the payment is just landing: let the
      // confirmation decide, never cancel an order that may be paid.
      const session = await gateway.retrieveSession(order.sessionId);
      if (session.paymentStatus === "paid") {
        await confirmPaidOrder(db, session, now);
        return "already_settled";
      }
    }
  }
  return (await releaseUnpaidOrder(db, { orderId }, now)) ? "cancelled" : "already_settled";
}

/** The subset of a Stripe event the webhook acts on. */
export type CheckoutEvent = { type: string; session: PaidSession };

/** Applies one Stripe webhook event. Unknown events are ignored. */
export async function handleCheckoutEvent(db: Db, event: CheckoutEvent, now: Date = new Date()): Promise<string> {
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const result = await confirmPaidOrder(db, event.session, now);
      return "reason" in result ? `${result.action}:${result.reason}` : result.action;
    }
    case "checkout.session.expired":
    case "checkout.session.async_payment_failed": {
      const released = await releaseUnpaidOrder(db, { sessionId: event.session.sessionId }, now);
      return released ? "released" : "nothing";
    }
    default:
      return "ignored";
  }
}
