"use server";

import { after } from "next/server";
import { appBaseUrl } from "@/lib/app-url";
import { getDb } from "@/db";
import { CheckoutInput } from "@/domain/checkout";
import { getViewer } from "@/lib/auth/session";
import { getCurrentCafe } from "@/lib/cafe";
import { getMailer } from "@/lib/email";
import { sendOrderEmails } from "@/lib/orders/emails";
import { startCardPayment } from "@/lib/payments/core";
import { getStripe, stripeGateway } from "@/lib/payments/stripe-gateway";
import { placeCateringOrder } from "@/lib/place-order";
import type { UnavailableReason } from "@/domain/slots";

export type PlaceOrderResponse =
  /** Where to go next: Stripe to pay by card, or the order itself when it is on invoice. */
  | { ok: true; nextUrl: string }
  | { ok: false; error: string; slotReason?: UnavailableReason };

/**
 * Places the order and hands back where to go next. A card order gets a Stripe
 * Checkout Session to pay on. An order on an Account's invoice is already
 * confirmed, so its emails go out and the customer sees the order. It does not redirect itself: the browser keeps the Cart until
 * the order is confirmed, so a customer who goes back can try again.
 */
export async function placeOrder(raw: unknown): Promise<PlaceOrderResponse> {
  const parsed = CheckoutInput.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Something in the form is not right." };
  }

  const onInvoice = parsed.data.paymentMethod === "invoice";
  const stripe = getStripe();
  if (!stripe && !onInvoice) {
    console.error("[payments] STRIPE_SECRET_KEY is not set, so orders cannot be paid for.");
    return { ok: false, error: "Card payments aren't set up yet, so we can't take orders online right now." };
  }

  const cafe = await getCurrentCafe();
  const db = getDb();
  const viewer = await getViewer();
  const orderer = viewer?.kind === "orderer" ? viewer : null;
  const placed = await placeCateringOrder(db, cafe.id, parsed.data, new Date(), orderer);
  if (!placed.ok) return placed;

  if (onInvoice || !stripe) {
    const baseUrl = await appBaseUrl();
    after(() => sendOrderEmails(db, getMailer(), { orderId: placed.orderId }, baseUrl));
    return { ok: true, nextUrl: `/orders/${placed.orderId}` };
  }

  const payment = await startCardPayment(db, stripeGateway(stripe), {
    orderId: placed.orderId,
    cafeName: cafe.name,
    baseUrl: await appBaseUrl(),
  });
  return payment.ok ? { ok: true, nextUrl: payment.url } : payment;
}
