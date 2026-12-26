import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { parseOrderFilters } from "@/domain/orders";
import { placeCateringOrder, slotUsage } from "@/lib/place-order";
import {
  cancelOrder,
  getOrder,
  listOrders,
  moveOrder,
  refundOrder,
  type CardRefunder,
  type OrdersDb,
  type StaffActor,
} from "./core";

const s = schema;
// Friday 4 December 2026, 1 pm in Melbourne. The Slot is the next Tuesday.
const NOW = new Date("2026-12-04T02:00:00Z");
const TODAY = "2026-12-04";

let db: OrdersDb;
let cafeId: string;
let staff: StaffActor;
let otherCafeStaff: StaffActor;
let platterId: string;
let slotId: string;

beforeAll(async () => {
  const pg = drizzle(new PGlite(), { schema });
  await migrate(pg, { migrationsFolder: "./drizzle" });
  db = pg as unknown as OrdersDb;

  const [cafe] = await db
    .insert(s.cafes)
    .values({ name: "Cafe", slug: "c", branding: { orderPrefix: "TST" } })
    .returning();
  cafeId = cafe.id;
  const [sam] = await db
    .insert(s.staffUsers)
    .values({ cafeId, name: "Sam", email: "sam@cafe.test", role: "owner" })
    .returning();
  staff = { cafeId, staffUserId: sam.id };

  const [other] = await db.insert(s.cafes).values({ name: "Other", slug: "o" }).returning();
  const [olly] = await db
    .insert(s.staffUsers)
    .values({ cafeId: other.id, name: "Olly", email: "olly@other.test", role: "owner" })
    .returning();
  otherCafeStaff = { cafeId: other.id, staffUserId: olly.id };

  const [platter] = await db
    .insert(s.packages)
    .values({ cafeId, name: "Grazing platter", mode: "platter", priceCents: 9_000, serves: 10 })
    .returning();
  platterId = platter.id;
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

/** Places a two-platter (20 servings) order through the real checkout path. */
async function place() {
  const result = await placeCateringOrder(
    db as unknown as Db,
    cafeId,
    {
      cart: [{ packageId: platterId, choiceId: null, quantity: 2 }],
      slotId,
      fulfilment: "pickup",
      delivery: null,
      contact: { name: "Ana", email: "ana@example.com", phone: "0400 000 000" },
      notes: null,
      recipients: {},
      paymentMethod: "card",
      purchaseOrderRef: null,
    },
    NOW,
  );
  if (!result.ok) throw new Error(result.error);
  return result;
}

describe("listOrders", () => {
  it("shows a newly placed order straight away", async () => {
    const { reference } = await place();
    const rows = await listOrders(db, cafeId, parseOrderFilters({}), TODAY);
    expect(rows.map((r) => r.reference)).toEqual([reference]);
    expect(rows[0]).toMatchObject({ customerName: "Ana", totalServes: 20, totalCents: 18_000 });
  });

  it("filters by status, date, Slot and payment, and leaves cancelled out by default", async () => {
    const a = await place();
    await db.update(s.slots).set({ capacityServes: 100 }).where(eq(s.slots.id, slotId));
    const b = await place();
    await cancelOrder(db, staff, b.orderId, "Changed their mind", NOW);

    const refs = async (params: Record<string, string>) =>
      (await listOrders(db, cafeId, parseOrderFilters(params), TODAY)).map((r) => r.reference);

    expect(await refs({})).toEqual([a.reference]);
    expect(await refs({ status: "all" })).toEqual([a.reference, b.reference]);
    expect(await refs({ status: "cancelled" })).toEqual([b.reference]);
    expect(await refs({ date: "2026-12-08", slot: slotId })).toEqual([a.reference]);
    expect(await refs({ date: "2026-12-09" })).toEqual([]);
    expect(await refs({ payment: "paid" })).toEqual([]);
    expect(await refs({ when: "past" })).toEqual([]);
  });

  it("never shows another cafe's orders", async () => {
    await place();
    expect(await listOrders(db, otherCafeStaff.cafeId, parseOrderFilters({}), TODAY)).toEqual([]);
  });
});

describe("moveOrder", () => {
  it("moves an order and records who did it and when", async () => {
    const { orderId } = await place();
    const later = new Date("2026-12-04T03:00:00Z");
    expect(await moveOrder(db, staff, orderId, "confirmed", later)).toEqual({ ok: true });

    const found = await getOrder(db, cafeId, orderId);
    expect(found?.order).toMatchObject({ status: "confirmed", confirmedAt: later });
    expect(found?.events).toHaveLength(1);
    expect(found?.events[0]).toMatchObject({
      staffName: "Sam",
      event: { fromStatus: "pending", toStatus: "confirmed", staffUserId: staff.staffUserId, createdAt: later },
    });
  });

  it("refuses a move that the order's status does not allow", async () => {
    const { orderId } = await place();
    await moveOrder(db, staff, orderId, "fulfilled", NOW);
    const result = await moveOrder(db, staff, orderId, "confirmed", NOW);
    expect(result.ok).toBe(false);
    expect((await getOrder(db, cafeId, orderId))?.order.status).toBe("fulfilled");
  });

  it("cannot touch another cafe's order", async () => {
    const { orderId } = await place();
    expect(await moveOrder(db, otherCafeStaff, orderId, "confirmed", NOW)).toMatchObject({ ok: false });
    expect(await cancelOrder(db, otherCafeStaff, orderId, "nope", NOW)).toMatchObject({ ok: false });
    expect(await getOrder(db, otherCafeStaff.cafeId, orderId)).toBeNull();
  });
});

describe("cancelOrder", () => {
  it("needs a reason", async () => {
    const { orderId } = await place();
    expect(await cancelOrder(db, staff, orderId, "   ", NOW)).toMatchObject({ ok: false });
  });

  it("records the reason and gives the servings back to checkout", async () => {
    // 30 servings; the first order takes 20, so a second 20 does not fit.
    const first = await place();
    await expect(place()).rejects.toThrow();
    expect((await slotUsage(db as unknown as Db, [slotId], NOW)).get(slotId)?.servesBooked).toBe(20);

    expect(await cancelOrder(db, staff, first.orderId, "Office closed that day", NOW)).toEqual({
      ok: true,
      refundableCents: 0,
    });
    const found = await getOrder(db, cafeId, first.orderId);
    expect(found?.order).toMatchObject({
      status: "cancelled",
      cancellationReason: "Office closed that day",
      cancelledAt: NOW,
    });
    expect(found?.events.at(-1)?.event).toMatchObject({
      fromStatus: "pending",
      toStatus: "cancelled",
      note: "Office closed that day",
      staffUserId: staff.staffUserId,
    });

    expect((await slotUsage(db as unknown as Db, [slotId], NOW)).get(slotId)).toBeUndefined();
    await expect(place()).resolves.toMatchObject({ reference: expect.any(String) });
  });

  it("refuses to cancel food already handed over, or cancel twice", async () => {
    const { orderId } = await place();
    await moveOrder(db, staff, orderId, "fulfilled", NOW);
    expect(await cancelOrder(db, staff, orderId, "Too late", NOW)).toMatchObject({ ok: false });
    await moveOrder(db, staff, orderId, "ready", NOW);
    expect((await cancelOrder(db, staff, orderId, "Fine", NOW)).ok).toBe(true);
    expect(await cancelOrder(db, staff, orderId, "Again", NOW)).toMatchObject({ ok: false });
  });
});

describe("refundOrder (the hook for card payments)", () => {
  const calls: Parameters<CardRefunder>[0][] = [];
  const fakeStripe: CardRefunder = async (input) => {
    calls.push(input);
    return { ok: true, refundReference: `re_${calls.length}` };
  };

  async function paidOrder() {
    const { orderId } = await place();
    await db
      .update(s.cateringOrders)
      .set({ paymentStatus: "paid", stripePaymentIntentId: "pi_test" })
      .where(eq(s.cateringOrders.id, orderId));
    return orderId;
  }

  it("refunds part, then the rest, and only then marks it refunded", async () => {
    const orderId = await paidOrder();
    expect(await refundOrder(db, staff, orderId, 5_000, fakeStripe, crypto.randomUUID(), NOW)).toEqual({
      ok: true,
      refundReference: "re_1",
    });
    let order = (await getOrder(db, cafeId, orderId))!.order;
    expect(order).toMatchObject({ paymentStatus: "paid", refundedCents: 5_000 });

    expect(await refundOrder(db, staff, orderId, 13_001, fakeStripe, crypto.randomUUID(), NOW)).toMatchObject({ ok: false });
    expect((await refundOrder(db, staff, orderId, 13_000, fakeStripe, crypto.randomUUID(), NOW)).ok).toBe(true);
    const found = (await getOrder(db, cafeId, orderId))!;
    order = found.order;
    expect(order).toMatchObject({ paymentStatus: "refunded", refundedCents: 18_000 });
    expect(found.events.map((e) => [e.event.refundCents, e.event.refundReference])).toEqual([
      [5_000, "re_1"],
      [13_000, "re_2"],
    ]);
    expect(calls.at(-1)).toMatchObject({ paymentIntentId: "pi_test", amountCents: 13_000 });
  });

  it("records a repeated request once, and asks the provider with the same key", async () => {
    const orderId = await paidOrder();
    const byKey = new Map<string, string>();
    const idempotent: CardRefunder = async (input) => {
      if (!byKey.has(input.idempotencyKey)) byKey.set(input.idempotencyKey, `re_${byKey.size + 1}`);
      return { ok: true, refundReference: byKey.get(input.idempotencyKey)! };
    };
    const press = crypto.randomUUID();
    const [a, b] = [
      await refundOrder(db, staff, orderId, 4_000, idempotent, press, NOW),
      await refundOrder(db, staff, orderId, 4_000, idempotent, press, NOW),
    ];
    expect(a).toEqual(b);
    expect(byKey.size).toBe(1);
    const found = (await getOrder(db, cafeId, orderId))!;
    expect(found.order.refundedCents).toBe(4_000);
    expect(found.events).toHaveLength(1);
  });

  it("records nothing when the provider refuses", async () => {
    const orderId = await paidOrder();
    const refuses: CardRefunder = async () => ({ ok: false, error: "Card declined the refund" });
    expect(await refundOrder(db, staff, orderId, 1_000, refuses, crypto.randomUUID(), NOW)).toEqual({
      ok: false,
      error: "Card declined the refund",
    });
    const found = (await getOrder(db, cafeId, orderId))!;
    expect(found.order.refundedCents).toBe(0);
    expect(found.events).toHaveLength(0);
  });

  it("refuses an unpaid or invoiced order", async () => {
    const { orderId } = await place();
    expect(await refundOrder(db, staff, orderId, 1_000, fakeStripe, crypto.randomUUID(), NOW)).toMatchObject({ ok: false });
    await db
      .update(s.cateringOrders)
      .set({ paymentMethod: "invoice", paymentStatus: "paid" })
      .where(eq(s.cateringOrders.id, orderId));
    expect(await refundOrder(db, staff, orderId, 1_000, fakeStripe, crypto.randomUUID(), NOW)).toMatchObject({ ok: false });
  });
});
