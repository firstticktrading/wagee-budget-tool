import { describe, expect, it } from "vitest";
import {
  CHECKOUT_SESSION_MINUTES,
  PAYMENT_HOLD_MINUTES,
  type OrderAwaitingPayment,
  type PaidSession,
  checkoutSessionExpiry,
  decidePayment,
  paymentHoldExpiry,
} from "./payment";

const order: OrderAwaitingPayment = {
  id: "o1",
  status: "pending",
  paymentMethod: "card",
  paymentStatus: "unpaid",
  totalCents: 14_850,
  stripeCheckoutSessionId: "cs_test_1",
};
const session: PaidSession = {
  sessionId: "cs_test_1",
  orderId: "o1",
  paymentStatus: "paid",
  amountTotal: 14_850,
  currency: "aud",
  paymentIntentId: "pi_1",
};

describe("decidePayment", () => {
  it("confirms a paid session for the right amount", () => {
    expect(decidePayment(order, session)).toEqual({ action: "confirm" });
  });

  it("does nothing the second time, so a replayed webhook changes nothing", () => {
    expect(decidePayment({ ...order, paymentStatus: "paid" }, session)).toEqual({
      action: "nothing",
      reason: "already_paid",
    });
  });

  it("waits while the session is not paid yet", () => {
    expect(decidePayment(order, { ...session, paymentStatus: "unpaid" })).toMatchObject({ action: "nothing" });
  });

  it("refuses a session for a different amount or currency", () => {
    expect(decidePayment(order, { ...session, amountTotal: 100 })).toMatchObject({ reason: "wrong_amount" });
    expect(decidePayment(order, { ...session, currency: "usd" })).toMatchObject({ reason: "wrong_amount" });
  });

  it("refuses a session that is not the order's own", () => {
    expect(decidePayment(order, { ...session, sessionId: "cs_other" })).toMatchObject({ reason: "wrong_session" });
  });

  it("never marks an invoice order paid by card", () => {
    expect(decidePayment({ ...order, paymentMethod: "invoice" }, session)).toMatchObject({ reason: "not_card" });
  });
});

describe("Payment Hold", () => {
  it("outlasts the Checkout Session, so a last-second payment still finds its room", () => {
    const now = new Date("2026-12-06T00:00:00Z");
    expect(PAYMENT_HOLD_MINUTES).toBeGreaterThan(CHECKOUT_SESSION_MINUTES);
    expect(paymentHoldExpiry(now).getTime()).toBeGreaterThan(checkoutSessionExpiry(now).getTime());
    // Stripe refuses a Checkout Session that expires in under 30 minutes.
    expect(CHECKOUT_SESSION_MINUTES).toBeGreaterThanOrEqual(30);
  });
});
