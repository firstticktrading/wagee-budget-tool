import { and, asc, eq, gte, lte, ne } from "drizzle-orm";
import { slots, slotTemplates } from "@/db/schema";
import type { IsoDate } from "@/domain/lead-time";
import {
  findOverlap,
  planSlots,
  type SlotOverride,
  type SlotTemplate,
  WEEKDAY_NAMES,
} from "@/domain/slot-templates";
import { formatSlotTime } from "@/domain/menu-copy";
import type { AuthDb } from "@/lib/auth/core";
import { slotUsage } from "@/lib/place-order";

/**
 * The staff side of Slots and Slot Templates, free of Next.js so it can be
 * tested against a real Postgres. Every function scopes by the cafe of the
 * signed-in staff member, never by anything in the form.
 */

export type SlotsDb = AuthDb;
export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export async function listTemplates(db: SlotsDb, cafeId: string) {
  return db
    .select()
    .from(slotTemplates)
    .where(eq(slotTemplates.cafeId, cafeId))
    .orderBy(asc(slotTemplates.weekday), asc(slotTemplates.startTime));
}

/**
 * Creates a Slot Template, or changes one when `templateId` is given. Slots
 * already generated are left exactly as they are.
 */
export async function saveTemplate(
  db: SlotsDb,
  cafeId: string,
  templateId: string | null,
  template: SlotTemplate,
): Promise<Result<{ templateId: string }>> {
  const others = await db
    .select()
    .from(slotTemplates)
    .where(
      templateId
        ? and(eq(slotTemplates.cafeId, cafeId), ne(slotTemplates.id, templateId))
        : eq(slotTemplates.cafeId, cafeId),
    );
  const clash = findOverlap(template, others);
  if (clash) {
    return {
      ok: false,
      error: `That overlaps ${WEEKDAY_NAMES[clash.weekday]} ${formatSlotTime(clash.startTime, clash.endTime)}. Change the times, or switch one of them off.`,
    };
  }

  if (templateId) {
    const [row] = await db
      .update(slotTemplates)
      .set(template)
      .where(and(eq(slotTemplates.id, templateId), eq(slotTemplates.cafeId, cafeId)))
      .returning({ id: slotTemplates.id });
    if (!row) return { ok: false, error: "That template wasn't found." };
    return { ok: true, templateId: row.id };
  }

  const [row] = await db
    .insert(slotTemplates)
    .values({ ...template, cafeId })
    .returning({ id: slotTemplates.id });
  return { ok: true, templateId: row.id };
}

/** Removes a template. Slots made from it stay, along with any orders in them. */
export async function deleteTemplate(db: SlotsDb, cafeId: string, templateId: string): Promise<Result> {
  const rows = await db
    .delete(slotTemplates)
    .where(and(eq(slotTemplates.id, templateId), eq(slotTemplates.cafeId, cafeId)))
    .returning({ id: slotTemplates.id });
  return rows.length ? { ok: true } : { ok: false, error: "That template wasn't found." };
}

/**
 * Makes the Slots the active templates call for over the coming days. A Slot
 * that already exists for that date and start time is skipped, never changed,
 * so generating again is always safe and a hand-made change survives it.
 */
export async function generateSlots(
  db: SlotsDb,
  cafeId: string,
  input: { fromDate: IsoDate; days: number; timeZone: string },
): Promise<{ created: number; existing: number }> {
  const templates = await db
    .select()
    .from(slotTemplates)
    .where(and(eq(slotTemplates.cafeId, cafeId), eq(slotTemplates.active, true)));
  const planned = planSlots({ templates, ...input });
  if (planned.length === 0) return { created: 0, existing: 0 };

  const inserted = await db
    .insert(slots)
    .values(planned.map((p) => ({ ...p, cafeId })))
    .onConflictDoNothing({ target: [slots.cafeId, slots.serviceDate, slots.startTime] })
    .returning({ id: slots.id });
  return { created: inserted.length, existing: planned.length - inserted.length };
}

/**
 * Overrides one Slot's Capacity, or closes or reopens it. Checkout reads Slots
 * fresh and re-checks under a row lock, so a closed Slot takes no further order
 * from the moment this returns. Orders already in it are kept.
 */
export async function updateSlot(
  db: SlotsDb,
  cafeId: string,
  slotId: string,
  override: SlotOverride,
): Promise<Result> {
  const rows = await db
    .update(slots)
    .set(override)
    .where(and(eq(slots.id, slotId), eq(slots.cafeId, cafeId)))
    .returning({ id: slots.id });
  return rows.length ? { ok: true } : { ok: false, error: "That slot wasn't found." };
}

/**
 * Closes every Slot from one date to another, both included, for a holiday or a
 * shutdown. Slots the templates call for but nobody has generated yet are made
 * first, already closed, so generating later cannot quietly put a closed day on
 * sale. Orders already booked are kept and counted, for staff to deal with.
 */
export async function closeDays(
  db: SlotsDb,
  cafeId: string,
  input: { fromDate: IsoDate; toDate: IsoDate; days: number; note: string | null; timeZone: string },
  now: Date = new Date(),
): Promise<{ closed: number; ordersBooked: number }> {
  return db.transaction(async (tx) => {
    await generateSlots(tx, cafeId, input);
    const rows = await tx
      .update(slots)
      .set({ closed: true, ...(input.note ? { note: input.note } : {}) })
      .where(betweenDates(cafeId, input))
      .returning({ id: slots.id });
    const usage = await slotUsage(tx, rows.map((r) => r.id), now);
    const ordersBooked = [...usage.values()].reduce((sum, u) => sum + u.orderCount, 0);
    return { closed: rows.length, ordersBooked };
  });
}

/** Undoes closeDays. It reopens every Slot in those days, however it was closed. */
export async function reopenDays(
  db: SlotsDb,
  cafeId: string,
  input: { fromDate: IsoDate; toDate: IsoDate },
): Promise<{ reopened: number }> {
  const rows = await db
    .update(slots)
    .set({ closed: false, note: null })
    .where(and(betweenDates(cafeId, input), eq(slots.closed, true)))
    .returning({ id: slots.id });
  return { reopened: rows.length };
}

const betweenDates = (cafeId: string, range: { fromDate: IsoDate; toDate: IsoDate }) =>
  and(eq(slots.cafeId, cafeId), gte(slots.serviceDate, range.fromDate), lte(slots.serviceDate, range.toDate));

/** Slots between two dates with what is booked into each, for the day view. */
export async function slotsWithUsage(
  db: SlotsDb,
  cafeId: string,
  fromDate: IsoDate,
  toDate: IsoDate,
  now: Date = new Date(),
) {
  const rows = await db
    .select()
    .from(slots)
    .where(and(eq(slots.cafeId, cafeId), gte(slots.serviceDate, fromDate), lte(slots.serviceDate, toDate)))
    .orderBy(asc(slots.serviceDate), asc(slots.startTime));
  const usage = await slotUsage(db, rows.map((r) => r.id), now);
  return rows.map((r) => ({ ...r, usage: usage.get(r.id) ?? { servesBooked: 0, orderCount: 0 } }));
}
