import Stripe from "stripe";
import { CHECKOUT_CURRENCY, type PaidSession } from "@/domain/payment";
import type { CheckoutEvent, CheckoutGateway } from "./core";

const cache = globalThis as unknown as { __stripe?: Stripe };

/** Null when STRIPE_SECRET_KEY is not set, so the caller can say so plainly. */
export function getStripe(): Stripe | null {
  if (cache.__stripe) return cache.__stripe;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  cache.__stripe = new Stripe(key, localApi());
  return cache.__stripe;
}

/**
 * Outside production, STRIPE_API_BASE can point the SDK at a local stand-in
 * such as stripe-mock, for testing without reaching Stripe.
 */
function localApi(): Stripe.StripeConfig {
  const base = process.env.STRIPE_API_BASE;
  if (!base || process.env.NODE_ENV === "production") return {};
  const u = new URL(base);
  return {
    host: u.hostname,
    port: Number(u.port || (u.protocol === "https:" ? 443 : 80)),
    protocol: u.protocol === "https:" ? "https" : "http",
  };
}

export function toPaidSession(s: Stripe.Checkout.Session): PaidSession {
  return {
    sessionId: s.id,
    orderId: s.client_reference_id ?? s.metadata?.orderId ?? null,
    paymentStatus: s.payment_status,
    amountTotal: s.amount_total,
    currency: s.currency,
    paymentIntentId: typeof s.payment_intent === "string" ? s.payment_intent : (s.payment_intent?.id ?? null),
  };
}

export function stripeGateway(stripe: Stripe): CheckoutGateway {
  return {
    async createSession(input) {
      const metadata = { orderId: input.orderId, cafeId: input.cafeId, reference: input.reference };
      const session = await stripe.checkout.sessions.create(
        {
          mode: "payment",
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: CHECKOUT_CURRENCY,
                unit_amount: input.amountCents,
                product_data: { name: input.description },
              },
            },
          ],
          client_reference_id: input.orderId,
          customer_email: input.customerEmail ?? undefined,
          metadata,
          payment_intent_data: { metadata, description: input.description },
          success_url: input.successUrl,
          cancel_url: input.cancelUrl,
          expires_at: Math.floor(input.expiresAt.getTime() / 1000),
        },
        // A retried request for the same order gets the same session back.
        { idempotencyKey: `catering-order-checkout:${input.orderId}` },
      );
      if (!session.url) throw new Error("Stripe returned a Checkout Session without a URL.");
      return { id: session.id, url: session.url };
    },

    async retrieveSession(sessionId) {
      return toPaidSession(await stripe.checkout.sessions.retrieve(sessionId));
    },

    async expireSession(sessionId) {
      const session = await stripe.checkout.sessions.retrieve(sessionId);
      if (session.status !== "open") return session.status === "expired";
      try {
        await stripe.checkout.sessions.expire(sessionId);
        return true;
      } catch (err) {
        // Completed between the two calls.
        console.warn(`[payments] Could not expire ${sessionId}`, err);
        return false;
      }
    },
  };
}

/**
 * Checks a webhook's signature and turns it into the event the app acts on.
 * Throws if the signature is wrong, which the route answers with a 400.
 */
export async function parseWebhook(
  stripe: Stripe,
  payload: string,
  signature: string,
  secret: string,
): Promise<CheckoutEvent | null> {
  const event = await stripe.webhooks.constructEventAsync(payload, signature, secret);
  if (!event.type.startsWith("checkout.session.")) return null;
  return { type: event.type, session: toPaidSession(event.data.object as Stripe.Checkout.Session) };
}
