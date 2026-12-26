import type Stripe from "stripe";
import { expect, it, vi } from "vitest";
import { stripeGateway } from "./stripe-gateway";

it("asks Stripe to email the customer a receipt", async () => {
  const create = vi.fn().mockResolvedValue({ id: "cs_1", url: "https://checkout.stripe.test/cs_1" });
  const stripe = { checkout: { sessions: { create } } } as unknown as Stripe;

  await stripeGateway(stripe).createSession({
    orderId: "order-1",
    cafeId: "cafe-1",
    reference: "MS-1001",
    description: "Mad Shak's catering order MS-1001",
    amountCents: 5_000,
    customerEmail: "ana@example.com",
    successUrl: "https://example.com/ok",
    cancelUrl: "https://example.com/cancel",
    expiresAt: new Date("2027-01-15T00:00:00Z"),
  });

  expect(create.mock.calls[0][0].payment_intent_data.receipt_email).toBe("ana@example.com");
});
