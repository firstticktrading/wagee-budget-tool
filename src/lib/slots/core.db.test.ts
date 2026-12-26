import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import type { SlotTemplate } from "@/domain/slot-templates";
import { placeCateringOrder } from "@/lib/place-order";
import { closeDays, generateSlots, reopenDays, saveTemplate, slotsWithUsage, updateSlot, type SlotsDb } from "./core";

/**
 * Runs against a real Postgres: the promises under test are about rows that
 * already exist, and about checkout seeing a change the moment it is saved.
 * Opt in with TEST_DATABASE_URL pointing at a migrated database.
 */
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("slots editor against Postgres", () => {
  const client = postgres(url ?? "", { max: 5, onnotice: () => {} });
  const db = drizzle(client, { schema }) as unknown as SlotsDb;
  const s = schema;
  const timeZone = "Australia/Melbourne";
  // Friday 1pm in Melbourne.
  const now = new Date("2026-12-04T02:00:00Z");
  let cafeId: string;
  let platterId: string;

  const monday9am: SlotTemplate = {
    weekday: 1,
    startTime: "09:00:00",
    endTime: "10:00:00",
    capacityServes: 120,
    maxOrders: 4,
    cutoffHoursBefore: 18,
    active: true,
  };

  beforeAll(async () => {
    const [cafe] = await db
      .insert(s.cafes)
      .values({ name: "Slots Test", slug: `test-${crypto.randomUUID()}`, timezone: timeZone })
      .returning();
    cafeId = cafe.id;
    const [platter] = await db
      .insert(s.packages)
      .values({ cafeId, name: "Platter", mode: "platter", priceCents: 9_000, serves: 10, leadTimeDays: 1 })
      .returning();
    platterId = platter.id;
  });

  beforeEach(async () => {
    await db.delete(s.cateringOrders).where(eq(s.cateringOrders.cafeId, cafeId));
    await db.delete(s.slots).where(eq(s.slots.cafeId, cafeId));
    await db.delete(s.slotTemplates).where(eq(s.slotTemplates.cafeId, cafeId));
  });

  afterAll(async () => {
    if (cafeId) {
      await db.delete(s.cateringOrders).where(eq(s.cateringOrders.cafeId, cafeId));
      await db.delete(s.cafes).where(eq(s.cafes.id, cafeId));
    }
    await client.end();
  });

  const mondaySlot = async () => {
    const [slot] = await db
      .select()
      .from(s.slots)
      .where(and(eq(s.slots.cafeId, cafeId), eq(s.slots.serviceDate, "2026-12-07")));
    return slot;
  };

  it("generates Slots from the templates and skips ones that already exist", async () => {
    await saveTemplate(db, cafeId, null, monday9am);
    const first = await generateSlots(db, cafeId, { fromDate: "2026-12-04", days: 14, timeZone });
    expect(first).toEqual({ created: 2, existing: 0 });
    const again = await generateSlots(db, cafeId, { fromDate: "2026-12-04", days: 21, timeZone });
    expect(again).toEqual({ created: 1, existing: 2 });

    const slot = await mondaySlot();
    // 9am AEDT on Monday 7 December is 22:00 UTC Sunday; 18 hours before is 04:00 UTC.
    expect(slot.cutoffAt.toISOString()).toBe("2026-12-06T04:00:00.000Z");
  });

  it("changing a template affects only Slots generated afterwards", async () => {
    const saved = await saveTemplate(db, cafeId, null, monday9am);
    if (!saved.ok) throw new Error(saved.error);
    await generateSlots(db, cafeId, { fromDate: "2026-12-04", days: 7, timeZone });

    await saveTemplate(db, cafeId, saved.templateId, { ...monday9am, capacityServes: 40, maxOrders: 2 });
    await generateSlots(db, cafeId, { fromDate: "2026-12-04", days: 14, timeZone });

    const rows = await db.select().from(s.slots).where(eq(s.slots.cafeId, cafeId));
    const byDate = Object.fromEntries(rows.map((r) => [r.serviceDate, r.capacityServes]));
    expect(byDate).toEqual({ "2026-12-07": 120, "2026-12-14": 40 });
  });

  it("refuses a template that overlaps another on the same day", async () => {
    await saveTemplate(db, cafeId, null, monday9am);
    const clash = await saveTemplate(db, cafeId, null, { ...monday9am, startTime: "09:30:00", endTime: "10:30:00" });
    expect(clash.ok).toBe(false);
  });

  it("closing a Slot stops checkout taking orders into it at once", async () => {
    await saveTemplate(db, cafeId, null, monday9am);
    await generateSlots(db, cafeId, { fromDate: "2026-12-04", days: 7, timeZone });
    const slot = await mondaySlot();
    const order = () =>
      placeCateringOrder(
        db as unknown as Db,
        cafeId,
        {
          cart: [{ packageId: platterId, choiceId: null, quantity: 1 }],
          slotId: slot.id,
          fulfilment: "pickup",
          delivery: null,
          contact: { name: "Ana", email: "ana@example.com", phone: "0400 000 000" },
          notes: null,
          recipients: {},
          paymentMethod: "card",
          purchaseOrderRef: null,
        },
        now,
      );

    expect((await order()).ok).toBe(true);
    await updateSlot(db, cafeId, slot.id, { capacityServes: 120, maxOrders: 4, closed: true, note: "Staff away" });
    expect(await order()).toMatchObject({ ok: false, slotReason: "closed" });

    // The order already in it is kept, and still counts.
    const [day] = await slotsWithUsage(db, cafeId, "2026-12-07", "2026-12-07", now);
    expect(day).toMatchObject({ closed: true, note: "Staff away", usage: { servesBooked: 10, orderCount: 1 } });
  });

  it("closes a run of days, including ones not generated yet, and reopens them", async () => {
    await saveTemplate(db, cafeId, null, monday9am);
    await generateSlots(db, cafeId, { fromDate: "2026-12-04", days: 7, timeZone });
    const break_ = { fromDate: "2026-12-05", toDate: "2026-12-14", days: 10, note: "Break", timeZone };
    expect(await closeDays(db, cafeId, break_, now)).toEqual({ closed: 2, ordersBooked: 0 });

    // Generating afterwards leaves the closed days closed and opens only the next one.
    await generateSlots(db, cafeId, { fromDate: "2026-12-04", days: 21, timeZone });
    const closedByDate = async () => {
      const rows = await db.select().from(s.slots).where(eq(s.slots.cafeId, cafeId));
      return Object.fromEntries(rows.map((r) => [r.serviceDate, r.closed]));
    };
    expect(await closedByDate()).toEqual({ "2026-12-07": true, "2026-12-14": true, "2026-12-21": false });

    expect(await reopenDays(db, crypto.randomUUID(), break_)).toEqual({ reopened: 0 });
    expect(await reopenDays(db, cafeId, break_)).toEqual({ reopened: 2 });
    expect(Object.values(await closedByDate())).toEqual([false, false, false]);
  });

  it("will not touch another cafe's Slot", async () => {
    await saveTemplate(db, cafeId, null, monday9am);
    await generateSlots(db, cafeId, { fromDate: "2026-12-04", days: 7, timeZone });
    const slot = await mondaySlot();
    const result = await updateSlot(db, crypto.randomUUID(), slot.id, {
      capacityServes: 1,
      maxOrders: 1,
      closed: true,
      note: null,
    });
    expect(result.ok).toBe(false);
    expect((await mondaySlot()).closed).toBe(false);
  });
});
