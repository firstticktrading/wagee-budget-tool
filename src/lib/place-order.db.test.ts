import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import type { CheckoutInput } from "@/domain/checkout";
import { placeCateringOrder } from "./place-order";

/**
 * Runs against a real Postgres, because the thing under test is a database
 * guarantee: a Slot cannot be oversold however orders interleave.
 *
 * Opt in with TEST_DATABASE_URL pointing at a migrated database. Each run makes
 * its own cafe and deletes it afterwards, so it is safe on a dev database.
 */
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("placeCateringOrder against Postgres", () => {
  const client = postgres(url ?? "", { max: 10, onnotice: () => {} });
  const db = drizzle(client, { schema }) as unknown as Db;
  const s = schema;

  // Friday 1pm in Melbourne; the Slot is the following Tuesday.
  const now = new Date("2026-12-04T02:00:00Z");
  let cafeId: string;
  let platterId: string;
  let boxId: string;
  let falafelId: string;
  let slotId: string;

  beforeAll(async () => {
    const [cafe] = await db
      .insert(s.cafes)
      .values({
        name: "Test Cafe",
        slug: `test-${crypto.randomUUID()}`,
        branding: { orderPrefix: "TST" },
        deliverySuburbs: ["Bangholme"],
        deliveryFreeOverCents: 20_000,
        deliveryFeeCents: 1_500,
      })
      .returning();
    cafeId = cafe.id;

    const [platter] = await db
      .insert(s.packages)
      .values({ cafeId, name: "Grazing platter", mode: "platter", priceCents: 9_000, serves: 10, leadTimeDays: 2 })
      .returning();
    platterId = platter.id;

    const [box] = await db
      .insert(s.packages)
      .values({ cafeId, name: "Sandwich box", mode: "per_head", priceCents: 1_400, leadTimeDays: 1 })
      .returning();
    boxId = box.id;

    const [falafel] = await db
      .insert(s.packageChoices)
      .values({ cafeId, packageId: boxId, groupName: "Filling", name: "Falafel", priceDeltaCents: 50 })
      .returning();
    falafelId = falafel.id;
  });

  beforeEach(async () => {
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

  const input = (overrides: Partial<CheckoutInput> = {}): CheckoutInput => ({
    cart: [{ packageId: platterId, choiceId: null, quantity: 2 }],
    slotId,
    fulfilment: "pickup",
    delivery: null,
    contact: { name: "Ana", email: "ana@example.com", phone: "0400 000 000" },
    notes: null,
    recipients: {},
    paymentMethod: "card",
    purchaseOrderRef: null,
    ...overrides,
  });

  it("writes a complete order with correct totals, GST, servings and snapshots", async () => {
    const result = await placeCateringOrder(
      db,
      cafeId,
      input({
        cart: [
          { packageId: platterId, choiceId: null, quantity: 1 },
          { packageId: boxId, choiceId: falafelId, quantity: 3 },
        ],
        fulfilment: "delivery",
        delivery: { addressLine1: "1 Test St", suburb: "bangholme", postcode: "3175", instructions: null },
        recipients: { [`${boxId}:${falafelId}`]: "Ana\nBen" },
        notes: "Front desk",
      }),
      now,
    );
    expect(result).toMatchObject({ ok: true, reference: "TST-1001" });
    if (!result.ok) return;

    const [order] = await db.select().from(s.cateringOrders).where(eq(s.cateringOrders.id, result.orderId));
    // 90.00 + 3 x 14.50 = 133.50, under the free-delivery threshold, so + 15.00.
    expect(order).toMatchObject({
      subtotalCents: 13_350,
      deliveryFeeCents: 1_500,
      totalCents: 14_850,
      gstCents: 1_350,
      totalServes: 13,
      deliverySuburb: "Bangholme",
      status: "pending",
      notes: "Front desk",
    });

    const items = await db
      .select()
      .from(s.cateringOrderItems)
      .where(eq(s.cateringOrderItems.orderId, result.orderId))
      .orderBy(s.cateringOrderItems.sortOrder);
    expect(
      items.map((i) => [i.nameSnapshot, i.modeSnapshot, i.choiceSnapshot, i.unitPriceCents, i.quantity, i.recipientName]),
    ).toEqual([
      ["Grazing platter", "platter", null, 9_000, 1, null],
      ["Sandwich box", "per_head", "Falafel", 1_450, 1, "Ana"],
      ["Sandwich box", "per_head", "Falafel", 1_450, 1, "Ben"],
      ["Sandwich box", "per_head", "Falafel", 1_450, 1, null],
    ]);
  });

  it("numbers references in sequence", async () => {
    const a = await placeCateringOrder(db, cafeId, input({ cart: [{ packageId: boxId, choiceId: falafelId, quantity: 1 }] }), now);
    const b = await placeCateringOrder(db, cafeId, input({ cart: [{ packageId: boxId, choiceId: falafelId, quantity: 1 }] }), now);
    expect([a.ok && a.reference, b.ok && b.reference]).toEqual(["TST-1001", "TST-1002"]);
  });

  it("uses the longest Lead Time in the cart", async () => {
    // The Slot is Tuesday. Ordered Saturday, the 2-day platter makes Monday the earliest: fine.
    // Ordered Monday, the platter's 2 days push the earliest to Wednesday: too soon.
    const monday = new Date("2026-12-06T23:00:00Z");
    const result = await placeCateringOrder(
      db,
      cafeId,
      input({ cart: [{ packageId: boxId, choiceId: falafelId, quantity: 1 }, { packageId: platterId, choiceId: null, quantity: 1 }] }),
      monday,
    );
    expect(result).toMatchObject({ ok: false, slotReason: "too_soon" });
  });

  it("refuses delivery to a suburb the cafe does not serve", async () => {
    const result = await placeCateringOrder(
      db,
      cafeId,
      input({ fulfilment: "delivery", delivery: { addressLine1: "1 Far St", suburb: "Geelong", postcode: "3220", instructions: null } }),
      now,
    );
    expect(result.ok).toBe(false);
  });

  it("cannot oversell a Slot when orders for the last of it arrive at once", async () => {
    // 30 servings left; each order wants 20. Only one can fit.
    const attempts = await Promise.all(
      Array.from({ length: 6 }, () => placeCateringOrder(db, cafeId, input(), now)),
    );

    expect(attempts.filter((a) => a.ok)).toHaveLength(1);
    expect(attempts.filter((a) => !a.ok).every((a) => !a.ok && a.slotReason === "not_enough_capacity")).toBe(true);

    const orders = await db.select().from(s.cateringOrders).where(eq(s.cateringOrders.slotId, slotId));
    expect(orders).toHaveLength(1);
    expect(orders[0].totalServes).toBe(20);
  });

  it("ignores cancelled orders when counting what is left", async () => {
    const first = await placeCateringOrder(db, cafeId, input(), now);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    await db.update(s.cateringOrders).set({ status: "cancelled" }).where(eq(s.cateringOrders.id, first.orderId));
    expect((await placeCateringOrder(db, cafeId, input(), now)).ok).toBe(true);
  });

  describe("for a signed-in business", () => {
    /** An Account, approved for invoicing unless told otherwise, and its one Orderer. */
    async function business(account: Partial<typeof s.accounts.$inferInsert> = {}, authorised = true) {
      const [a] = await db
        .insert(s.accounts)
        .values({ cafeId, businessName: "Bolt & Co", status: "approved", invoicingEnabled: true, ...account })
        .returning();
      const [o] = await db
        .insert(s.orderers)
        .values({ cafeId, accountId: a.id, name: "Ana", email: `${crypto.randomUUID()}@bolt.test`, authorised })
        .returning();
      return { cafeId, accountId: a.id, ordererId: o.id };
    }
    const onInvoice = (extra: Partial<CheckoutInput> = {}) => input({ paymentMethod: "invoice", ...extra });
    const load = async (id: string) =>
      (await db.select().from(s.cateringOrders).where(eq(s.cateringOrders.id, id)))[0];

    it("confirms an order on invoice at once, linked to the Account, with no Payment Hold", async () => {
      const by = await business();
      const placed = await placeCateringOrder(db, cafeId, onInvoice({ purchaseOrderRef: "PO-77" }), now, by);
      if (!placed.ok) throw new Error(placed.error);
      expect(await load(placed.orderId)).toMatchObject({
        accountId: by.accountId,
        ordererId: by.ordererId,
        status: "confirmed",
        confirmedAt: now,
        paymentMethod: "invoice",
        paymentStatus: "unpaid",
        paymentHoldExpiresAt: null,
        purchaseOrderRef: "PO-77",
      });
    });

    it("links an order the business pays for by card, and still waits for the payment", async () => {
      const by = await business();
      const placed = await placeCateringOrder(db, cafeId, input(), now, by);
      if (!placed.ok) throw new Error(placed.error);
      const order = await load(placed.orderId);
      expect(order).toMatchObject({ accountId: by.accountId, status: "pending", paymentMethod: "card" });
      expect(order.paymentHoldExpiresAt).not.toBeNull();
    });

    it("refuses invoice to anyone the cafe or the Account has not approved for it", async () => {
      const refused = [
        null,
        await business({ status: "pending", invoicingEnabled: false }),
        await business({ invoicingEnabled: false }),
        await business({}, false),
        { ...(await business()), cafeId: crypto.randomUUID() },
      ];
      for (const by of refused) {
        expect((await placeCateringOrder(db, cafeId, onInvoice(), now, by)).ok).toBe(false);
      }
      expect(await db.select().from(s.cateringOrders).where(eq(s.cateringOrders.cafeId, cafeId))).toHaveLength(0);
    });

    it("asks for a purchase order number when the Account needs one, but only on invoice", async () => {
      const by = await business({ purchaseOrderRequired: true });
      expect(await placeCateringOrder(db, cafeId, onInvoice(), now, by)).toMatchObject({
        ok: false,
        error: expect.stringContaining("purchase order number"),
      });
      expect((await placeCateringOrder(db, cafeId, input({ cart: [{ packageId: boxId, choiceId: falafelId, quantity: 1 }] }), now, by)).ok).toBe(true);
    });

    it("keeps an Account inside its credit limit when orders race, and frees it again on cancellation", async () => {
      // Room for one $90 platter, not two.
      const by = await business({ creditLimitCents: 10_000 });
      const one = onInvoice({ cart: [{ packageId: platterId, choiceId: null, quantity: 1 }] });
      const [other] = await db
        .insert(s.slots)
        .values({
          cafeId,
          serviceDate: "2026-12-08",
          startTime: "13:00",
          endTime: "14:00",
          capacityServes: 30,
          maxOrders: 10,
          cutoffAt: new Date("2026-12-07T07:00:00Z"),
        })
        .returning();
      // Different Slots, so only the Account lock keeps them apart. The card
      // orders alongside must not deadlock with it.
      const card = input({ cart: [{ packageId: boxId, choiceId: falafelId, quantity: 1 }] });
      const [a, b, c, d] = await Promise.all([
        placeCateringOrder(db, cafeId, one, now, by),
        placeCateringOrder(db, cafeId, { ...one, slotId: other.id }, now, by),
        placeCateringOrder(db, cafeId, card, now, by),
        placeCateringOrder(db, cafeId, { ...card, slotId: other.id }, now, by),
      ]);
      expect([c.ok, d.ok]).toEqual([true, true]);
      expect([a, b].filter((r) => r.ok)).toHaveLength(1);
      expect([a, b].find((r) => !r.ok)).toMatchObject({ error: expect.stringContaining("credit limit") });

      const won = [a, b].find((r) => r.ok);
      if (!won?.ok) return;
      await db.update(s.cateringOrders).set({ status: "cancelled" }).where(eq(s.cateringOrders.id, won.orderId));
      expect((await placeCateringOrder(db, cafeId, one, now, by)).ok).toBe(true);
    });
  });
});
