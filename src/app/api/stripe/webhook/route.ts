import { getDb } from "@/db";
import { getMailer } from "@/lib/email";
import { sendOrderEmails } from "@/lib/orders/emails";
import { handleCheckoutEvent } from "@/lib/payments/core";
import { getStripe, parseWebhook } from "@/lib/payments/stripe-gateway";

/**
 * Stripe tells us here when a Checkout Session is paid or expires. Stripe
 * retries anything that is not a 2xx and may send an event more than once, so
 * everything this calls is safe to repeat.
 */
export async function POST(request: Request) {
  const stripe = getStripe();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!stripe || !secret) {
    console.error("[payments] Webhook received but STRIPE_SECRET_KEY or STRIPE_WEBHOOK_SECRET is not set.");
    return new Response("Payments are not configured", { status: 503 });
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) return new Response("Missing signature", { status: 400 });

  const payload = await request.text();
  let event;
  try {
    event = await parseWebhook(stripe, payload, signature, secret);
  } catch {
    return new Response("Bad signature", { status: 400 });
  }
  if (!event) return new Response("Ignored", { status: 200 });

  const db = getDb();
  const outcome = await handleCheckoutEvent(db, event);
  // Paid: send the Order Confirmation and New Order Alert. Each goes once, so a
  // replayed event sends nothing new, and a mail failure never fails the webhook.
  if (outcome === "confirm" || outcome === "nothing:already_paid") {
    await sendOrderEmails(db, getMailer(), { sessionId: event.session.sessionId }, appUrl());
  }
  return Response.json({ received: true, outcome });
}

function appUrl() {
  return process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
}
