import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { CheckoutInput } from "@/domain/checkout";
import type { Email, Mailer } from "@/lib/email";
import { confirmPaidOrder } from "@/lib/payments/core";
import { placeCateringOrder } from "../place-order";
import { sendOrderEmails } from "./emails";

/**
 * The order emails against a real Postgres, with Resend stood in for.
 * Opt in with TEST_DATABASE_URL pointing at a migrated database.
 */
const url = process.env.TEST_DATABASE_URL;

class FakeMailer implements Mailer {
  sent: Email[] = [];
  failures = 0;
  async send(email: Email) {
    await new Promise((r) => setTimeout(r, 5));
    if (this.failures > 0) {
      this.failures--;
      throw new Error("Resend is down");
    }
    this.sent.push(email);
  }
}

describe.skipIf(!url)("order emails against Postgres", () => {
  const client = postgres(url ?? "", { max: 10, onnotice: () => {} });
  const db = drizzle(client, { schema }) as unknown as Db;
  const s = schema;
  const now = new Date("2026-12-04T02:00:00Z");
  const base = "https://catering.test";

  let cafeId: string;
  let platterId: string;
  let slotId: string;
  let mailer: FakeMailer;

  beforeAll(async () => {
    const [cafe] = await db
      .insert(s.cafes)
      .values({ name: "Mail Cafe", slug: `mail-${crypto.randomUUID()}`, email: "kitchen@cafe.test", branding: { orderPrefix: "ML" } })
      .returning();
    cafeId = cafe.id;
    const [platter] = await db
      .insert(s.packages)
      .values({ cafeId, name: "Grazing platter", mode: "platter", priceCents: 9_000, serves: 10, leadTimeDays: 2 })
      .returning();
    platterId = platter.id;
  });

  beforeEach(async () => {
    mailer = new FakeMailer();
    await db.update(s.cafes).set({ email: "kitchen@cafe.test" }).where(eq(s.cafes.id, cafeId));
    await db.delete(s.cateringOrders).where(eq(s.cateringOrders.cafeId, cafeId));
    await db.delete(s.slots).where(eq(s.slots.cafeId, cafeId));
    const [slot] = await db
      .insert(s.slots)
      .values({
        cafeId,
        serviceDate: "2026-12-08",
        startTime: "12:00",
        endTime: "13:00",
        capacityServes: 100,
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

  /** Places a card order and, unless told otherwise, records its payment. */
  async function order({ paid = true } = {}) {
    const placed = await placeCateringOrder(
      db,
      cafeId,
      CheckoutInput.parse({
        cart: [{ packageId: platterId, choiceId: null, quantity: 2 }],
        slotId,
        fulfilment: "pickup",
        delivery: null,
        contact: { name: "Ana", email: "ana@example.com", phone: "0400 000 000" },
        notes: "",
        recipients: {},
      }),
      now,
    );
    if (!placed.ok) throw new Error(placed.error);
    const sessionId = `cs_test_${crypto.randomUUID()}`;
    await db.update(s.cateringOrders).set({ stripeCheckoutSessionId: sessionId }).where(eq(s.cateringOrders.id, placed.orderId));
    if (paid) {
      const [row] = await db.select().from(s.cateringOrders).where(eq(s.cateringOrders.id, placed.orderId));
      await confirmPaidOrder(db, {
        sessionId,
        orderId: placed.orderId,
        paymentStatus: "paid",
        amountTotal: row.totalCents,
        currency: "aud",
        paymentIntentId: "pi_1",
      });
    }
    return { orderId: placed.orderId, sessionId };
  }

  const load = async (id: string) =>
    (await db.select().from(s.cateringOrders).where(eq(s.cateringOrders.id, id)))[0];

  it("sends the Order Confirmation to the customer and the New Order Alert to the cafe", async () => {
    const { sessionId, orderId } = await order();
    const result = await sendOrderEmails(db, mailer, { sessionId }, base, now);
    expect(result).toEqual({ confirmation: "sent", cafeAlert: "sent" });
    expect(mailer.sent.map((e) => e.to)).toEqual(["ana@example.com", "kitchen@cafe.test"]);
    expect(mailer.sent[0].subject).toMatch(/^Your catering order ML-\d+ is confirmed$/);
    expect(mailer.sent[1].text).toContain(`${base}/admin/orders/${orderId}`);
    expect(await load(orderId)).toMatchObject({ confirmationEmailedAt: now, cafeAlertEmailedAt: now });
  });

  it("sends each email once when the webhook and the customer's return race, and on replays", async () => {
    const { orderId, sessionId } = await order();
    const results = await Promise.all([
      sendOrderEmails(db, mailer, { sessionId }, base, now),
      sendOrderEmails(db, mailer, { orderId }, base, now),
      sendOrderEmails(db, mailer, { sessionId }, base, now),
    ]);
    await sendOrderEmails(db, mailer, { orderId }, base, now);
    expect(mailer.sent).toHaveLength(2);
    expect(results.filter((r) => r.confirmation === "sent")).toHaveLength(1);
  });

  it("sends nothing for an order that is not paid, or was cancelled", async () => {
    const unpaid = await order({ paid: false });
    expect(await sendOrderEmails(db, mailer, unpaid, base, now)).toEqual({ confirmation: "not_due", cafeAlert: "not_due" });

    const cancelled = await order();
    await db.update(s.cateringOrders).set({ status: "cancelled" }).where(eq(s.cateringOrders.id, cancelled.orderId));
    await sendOrderEmails(db, mailer, cancelled, base, now);
    expect(mailer.sent).toHaveLength(0);
  });

  it("sends both for an order on invoice, which is never paid at checkout", async () => {
    const { orderId } = await order({ paid: false });
    await db
      .update(s.cateringOrders)
      .set({ paymentMethod: "invoice", status: "confirmed" })
      .where(eq(s.cateringOrders.id, orderId));
    expect(await sendOrderEmails(db, mailer, { orderId }, base, now)).toEqual({ confirmation: "sent", cafeAlert: "sent" });
    expect(mailer.sent[0].text).toContain("nothing to pay now");
  });

  it("leaves a paid order paid when sending fails, and retries the failed email next time", async () => {
    const { orderId } = await order();
    mailer.failures = 1;
    expect(await sendOrderEmails(db, mailer, { orderId }, base, now)).toEqual({ confirmation: "failed", cafeAlert: "sent" });
    expect(await load(orderId)).toMatchObject({
      status: "confirmed",
      paymentStatus: "paid",
      confirmationEmailedAt: null,
      cafeAlertEmailedAt: now,
    });

    expect(await sendOrderEmails(db, mailer, { orderId }, base, now)).toEqual({ confirmation: "sent", cafeAlert: "already_sent" });
    expect(mailer.sent.map((e) => e.to)).toEqual(["kitchen@cafe.test", "ana@example.com"]);
  });

  it("still confirms to the customer when the cafe has no email address set", async () => {
    await db.update(s.cafes).set({ email: null }).where(eq(s.cafes.id, cafeId));
    const { orderId } = await order();
    expect(await sendOrderEmails(db, mailer, { orderId }, base, now)).toEqual({ confirmation: "sent", cafeAlert: "no_address" });
  });
});
