import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import { moveOrder, type OrdersDb } from "./core";

/**
 * Runs against a real Postgres, because the guarantee under test is a row
 * lock: two staff tapping the same button at once record one change, not two.
 * Opt in with TEST_DATABASE_URL pointing at a migrated database.
 */
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("moveOrder against Postgres", () => {
  const client = postgres(url ?? "", { max: 10, onnotice: () => {} });
  const db = drizzle(client, { schema }) as unknown as OrdersDb;
  const s = schema;
  let cafeId: string;

  beforeAll(async () => {
    const [cafe] = await db.insert(s.cafes).values({ name: "Test", slug: `test-${crypto.randomUUID()}` }).returning();
    cafeId = cafe.id;
  });

  afterAll(async () => {
    if (cafeId) {
      await db.delete(s.cateringOrders).where(eq(s.cateringOrders.cafeId, cafeId));
      await db.delete(s.cafes).where(eq(s.cafes.id, cafeId));
    }
    await client.end();
  });

  it("records one move when two people make the same one at once", async () => {
    const [sam, kim] = await db
      .insert(s.staffUsers)
      .values([
        { cafeId, name: "Sam", email: "sam@t.test" },
        { cafeId, name: "Kim", email: "kim@t.test" },
      ])
      .returning();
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
    const [order] = await db
      .insert(s.cateringOrders)
      .values({ cafeId, reference: "T-1", slotId: slot.id, totalServes: 10 })
      .returning();

    // Ready → Collected is the one move that can only happen once from "ready".
    await db.update(s.cateringOrders).set({ status: "ready" }).where(eq(s.cateringOrders.id, order.id));
    const results = await Promise.all([
      moveOrder(db, { cafeId, staffUserId: sam.id }, order.id, "fulfilled"),
      moveOrder(db, { cafeId, staffUserId: kim.id }, order.id, "fulfilled"),
    ]);

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const events = await db
      .select()
      .from(s.cateringOrderEvents)
      .where(eq(s.cateringOrderEvents.orderId, order.id));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ fromStatus: "ready", toStatus: "fulfilled" });
  });
});
