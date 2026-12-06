"use server";

import { headers } from "next/headers";
import { getDb } from "@/db";
import { CheckoutInput } from "@/domain/checkout";
import { getCurrentCafe } from "@/lib/cafe";
import { startCardPayment } from "@/lib/payments/core";
import { getStripe, stripeGateway } from "@/lib/payments/stripe-gateway";
import { placeCateringOrder } from "@/lib/place-order";
import type { UnavailableReason } from "@/domain/slots";

export type PlaceOrderResponse =
  | { ok: true; paymentUrl: string }
  | { ok: false; error: string; slotReason?: UnavailableReason };

/**
 * Places the order, opens a Stripe Checkout Session for it, and hands back the
 * page to pay on. It does not redirect itself: the browser keeps the Cart until
 * payment succeeds, so a customer who goes back can try again.
 */
export async function placeOrder(raw: unknown): Promise<PlaceOrderResponse> {
  const parsed = CheckoutInput.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Something in the form is not right." };
  }

  const stripe = getStripe();
  if (!stripe) {
    console.error("[payments] STRIPE_SECRET_KEY is not set, so orders cannot be paid for.");
    return { ok: false, error: "Card payments aren't set up yet, so we can't take orders online right now." };
  }

  const cafe = await getCurrentCafe();
  const db = getDb();
  const placed = await placeCateringOrder(db, cafe.id, parsed.data);
  if (!placed.ok) return placed;

  const payment = await startCardPayment(db, stripeGateway(stripe), {
    orderId: placed.orderId,
    cafeName: cafe.name,
    baseUrl: await baseUrl(),
  });
  return payment.ok ? { ok: true, paymentUrl: payment.url } : payment;
}

/** The site's own address, for Stripe to send the customer back to. */
async function baseUrl(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_APP_URL;
  if (configured) return configured.replace(/\/+$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}
