import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import Stripe from "stripe";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { CheckoutInput } from "@/domain/checkout";
import type { PaidSession } from "@/domain/payment";
import { placeCateringOrder, slotUsage } from "../place-order";
import {
  type CheckoutGateway,
  abandonCardPayment,
  confirmPaidOrder,
  handleCheckoutEvent,
  startCardPayment,
} from "./core";
import { parseWebhook } from "./stripe-gateway";

/**
 * Card payment against a real Postgres, with Stripe stood in for by a fake
 * that behaves like Checkout: sessions open, get paid, or expire.
 *
 * Opt in with TEST_DATABASE_URL pointing at a migrated database.
 */
const url = process.env.TEST_DATABASE_URL;

class FakeCheckout implements CheckoutGateway {
  sessions = new Map<string, PaidSession & { status: "open" | "complete" | "expired"; expiresAt: Date }>();
  created: Parameters<CheckoutGateway["createSession"]>[0][] = [];
  failNext = false;

  async createSession(input: Parameters<CheckoutGateway["createSession"]>[0]) {
    if (this.failNext) {
      this.failNext = false;
      throw new Error("Stripe is down");
    }
    this.created.push(input);
    const id = `cs_test_${this.sessions.size + 1}`;
    this.sessions.set(id, {
      sessionId: id,
      orderId: input.orderId,
      paymentStatus: "unpaid",
      amountTotal: input.amountCents,
      currency: "aud",
      paymentIntentId: null,
      status: "open",
      expiresAt: input.expiresAt,
    });
    return { id, url: `https://checkout.stripe.com/c/pay/${id}` };
  }
  async retrieveSession(id: string) {
    return this.sessions.get(id)!;
  }
  async expireSession(id: string) {
    const s = this.sessions.get(id)!;
    if (s.status === "complete") return false;
    s.status = "expired";
    return true;
  }
  /** The customer pays on Stripe's page. */
  pay(id: string): PaidSession {
    const s = this.sessions.get(id)!;
    Object.assign(s, { status: "complete", paymentStatus: "paid", paymentIntentId: `pi_${id}` });
    return { ...s };
  }
}

describe.skipIf(!url)("card payment against Postgres", () => {
  const client = postgres(url ?? "", { max: 10, onnotice: () => {} });
  const db = drizzle(client, { schema }) as unknown as Db;
  const s = schema;
  const now = new Date("2026-12-04T02:00:00Z");
  const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);

  let cafeId: string;
  let platterId: string;
  let slotId: string;
  let stripe: FakeCheckout;

  beforeAll(async () => {
    const [cafe] = await db
      .insert(s.cafes)
      .values({ name: "Pay Cafe", slug: `pay-${crypto.randomUUID()}`, branding: { orderPrefix: "PAY" } })
      .returning();
    cafeId = cafe.id;
    const [platter] = await db
      .insert(s.packages)
      .values({ cafeId, name: "Grazing platter", mode: "platter", priceCents: 9_000, serves: 10, leadTimeDays: 2 })
      .returning();
    platterId = platter.id;
  });

  beforeEach(async () => {
    stripe = new FakeCheckout();
    await db.delete(s.cateringOrders).where(eq(s.cateringOrders.cafeId, cafeId));
    await db.delete(s.slots).where(eq(s.slots.cafeId, cafeId));
    const [slot] = await db
      .insert(s.slots)
      .values({
        cafeId,
        serviceDate: "2026-12-08",
        startTime: "12:00",
        endTime: "13:00",
        capacityServes: 30,
        maxOrders: 10,
        cutoffAt: new Date("2026-12-07T07:00:00Z"),
      })
      .returning();
    slotId = slot.id;
  });

  afterAll(async () => {
    if (cafeId) {
      await db.delete(s.cateringOrders).where(eq(s.cateringOrders.cafeId, cafeId));
      await db.delete(s.cafes).where(eq(s.cafes.id, cafeId));
    }
    await client.end();
  });

  /** Takes a raw form payload through the same parsing the server action does. */
  const raw = (extra: Record<string, unknown> = {}) => ({
    cart: [{ packageId: platterId, choiceId: null, quantity: 2 }],
    slotId,
    fulfilment: "pickup",
    delivery: null,
    contact: { name: "Ana", email: "ana@example.com", phone: "0400 000 000" },
    notes: "",
    recipients: {},
    ...extra,
  });

  async function checkout(at = now) {
    const placed = await placeCateringOrder(db, cafeId, CheckoutInput.parse(raw()), at);
    if (!placed.ok) throw new Error(placed.error);
    const started = await startCardPayment(
      db,
      stripe,
      { orderId: placed.orderId, cafeName: "Pay Cafe", baseUrl: "http://localhost:3000" },
      at,
    );
    const [order] = await db.select().from(s.cateringOrders).where(eq(s.cateringOrders.id, placed.orderId));
    return { orderId: placed.orderId, started, sessionId: order.stripeCheckoutSessionId! };
  }

  const load = async (id: string) =>
    (await db.select().from(s.cateringOrders).where(eq(s.cateringOrders.id, id)))[0];

  it("confirms an order end to end when its payment arrives", async () => {
    const { orderId, started, sessionId } = await checkout();
    expect(started).toEqual({ ok: true, url: `https://checkout.stripe.com/c/pay/${sessionId}` });
    expect(stripe.created[0]).toMatchObject({
      amountCents: 18_000,
      customerEmail: "ana@example.com",
      successUrl: `http://localhost:3000/orders/${orderId}?session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `http://localhost:3000/checkout/cancel?order=${orderId}`,
    });
    expect(await load(orderId)).toMatchObject({ status: "pending", paymentStatus: "unpaid", paymentMethod: "card" });

    const outcome = await handleCheckoutEvent(db, { type: "checkout.session.completed", session: stripe.pay(sessionId) }, later(2));
    expect(outcome).toBe("confirm");
    expect(await load(orderId)).toMatchObject({
      status: "confirmed",
      paymentStatus: "paid",
      stripePaymentIntentId: `pi_${sessionId}`,
      paymentHoldExpiresAt: null,
      confirmedAt: later(2),
    });
  });

  it("changes nothing when the webhook is replayed, or lands after the customer's return", async () => {
    const { orderId, sessionId } = await checkout();
    const paid = stripe.pay(sessionId);

    // The customer gets back to the site first and the page confirms it ...
    expect(await confirmPaidOrder(db, paid, later(1))).toEqual({ action: "confirm" });
    const first = await load(orderId);

    // ... then the webhook arrives, twice, and again at once.
    const event = { type: "checkout.session.completed", session: paid };
    const replays = await Promise.all([
      handleCheckoutEvent(db, event, later(3)),
      handleCheckoutEvent(db, event, later(3)),
      handleCheckoutEvent(db, event, later(4)),
    ]);
    expect(replays).toEqual(["nothing:already_paid", "nothing:already_paid", "nothing:already_paid"]);
    expect(await load(orderId)).toEqual(first);
  });

  it("refuses a payment that does not match the order's total", async () => {
    const { orderId, sessionId } = await checkout();
    const paid = { ...stripe.pay(sessionId), amountTotal: 100 };
    expect(await confirmPaidOrder(db, paid, later(1))).toMatchObject({ action: "refuse", reason: "wrong_amount" });
    expect(await load(orderId)).toMatchObject({ paymentStatus: "unpaid", status: "pending" });
  });

  it("holds the Slot while the customer pays", async () => {
    await checkout();
    // 20 of 30 servings taken by the unpaid order; another 20 does not fit.
    const second = await placeCateringOrder(db, cafeId, CheckoutInput.parse(raw()), later(5));
    expect(second).toMatchObject({ ok: false, slotReason: "not_enough_capacity" });
  });

  it("gives the room back when Stripe says the checkout expired", async () => {
    const { orderId, sessionId } = await checkout();
    const expired = { type: "checkout.session.expired", session: await stripe.retrieveSession(sessionId) };
    expect(await handleCheckoutEvent(db, expired, later(31))).toBe("released");
    expect(await handleCheckoutEvent(db, expired, later(32))).toBe("nothing");
    expect(await load(orderId)).toMatchObject({ status: "cancelled", paymentStatus: "unpaid" });
    expect((await placeCateringOrder(db, cafeId, CheckoutInput.parse(raw()), later(33))).ok).toBe(true);
  });

  it("gives the room back when the Payment Hold lapses, even if Stripe's word is lost", async () => {
    await checkout();
    expect((await slotUsage(db, [slotId], later(10))).get(slotId)?.servesBooked).toBe(20);
    expect((await slotUsage(db, [slotId], later(36))).get(slotId)).toBeUndefined();
    expect((await placeCateringOrder(db, cafeId, CheckoutInput.parse(raw()), later(36))).ok).toBe(true);
  });

  it("keeps a paid order in the Slot for good", async () => {
    const { sessionId } = await checkout();
    await confirmPaidOrder(db, stripe.pay(sessionId), later(2));
    expect((await slotUsage(db, [slotId], later(600))).get(slotId)?.servesBooked).toBe(20);
  });

  it("cancels the order when the customer goes back from Stripe, and the session can't be paid after", async () => {
    const { orderId, sessionId } = await checkout();
    expect(await abandonCardPayment(db, stripe, orderId, later(1))).toBe("cancelled");
    expect((await stripe.retrieveSession(sessionId)).status).toBe("expired");
    expect(await load(orderId)).toMatchObject({ status: "cancelled" });
    expect(await abandonCardPayment(db, stripe, orderId, later(2))).toBe("already_settled");
  });

  it("never cancels an order that was paid in another tab", async () => {
    const { orderId, sessionId } = await checkout();
    stripe.pay(sessionId);
    expect(await abandonCardPayment(db, stripe, orderId, later(1))).toBe("already_settled");
    expect(await load(orderId)).toMatchObject({ status: "confirmed", paymentStatus: "paid" });
  });

  it("cancels the order straight away if Stripe can't be reached", async () => {
    stripe.failNext = true;
    const { orderId, started } = await checkout();
    expect(started.ok).toBe(false);
    expect(await load(orderId)).toMatchObject({ status: "cancelled" });
  });

  it("does not let a customer choose to pay by invoice", async () => {
    const parsed = CheckoutInput.parse(raw({ paymentMethod: "invoice", paymentStatus: "paid", accountId: crypto.randomUUID() }));
    const placed = await placeCateringOrder(db, cafeId, parsed, now);
    if (!placed.ok) throw new Error(placed.error);
    expect(await load(placed.orderId)).toMatchObject({ paymentMethod: "card", paymentStatus: "unpaid", accountId: null });
  });

  it("accepts a correctly signed webhook and rejects a forged one", async () => {
    const real = new Stripe("sk_test_not_a_real_key");
    const secret = "whsec_test_secret";
    const { sessionId } = await checkout();
    const payload = JSON.stringify({
      id: "evt_test_1",
      object: "event",
      type: "checkout.session.completed",
      data: {
        object: {
          id: sessionId,
          object: "checkout.session",
          client_reference_id: "x",
          payment_status: "paid",
          amount_total: 18_000,
          currency: "aud",
          payment_intent: "pi_signed",
          metadata: {},
        },
      },
    });
    const header = await real.webhooks.generateTestHeaderStringAsync({ payload, secret });
    const event = await parseWebhook(real, payload, header, secret);
    expect(event).toMatchObject({ type: "checkout.session.completed", session: { sessionId, amountTotal: 18_000 } });

    await expect(parseWebhook(real, payload.replace("18000", "1"), header, secret)).rejects.toThrow();
    await expect(parseWebhook(real, payload, header, "whsec_wrong")).rejects.toThrow();
  });
});
