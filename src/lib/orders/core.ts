import { and, asc, desc, eq, gte, inArray, lt, type SQL } from "drizzle-orm";
import {
  accounts,
  cafes,
  cateringOrderEvents,
  cateringOrderItems,
  cateringOrders,
  invoiceLines,
  invoices,
  slots,
  staffUsers,
} from "@/db/schema";
import type { IsoDate } from "@/domain/lead-time";
import {
  CancelReason,
  type CateringOrderStatus,
  mayCancelOrder,
  mayMoveOrder,
  type OrderFilters,
  paymentStatusAfterRefund,
  refundableCents,
  statusesFor,
  statusLabel,
} from "@/domain/orders";
import { formatCents } from "@/domain/money";
import type { AuthDb } from "@/lib/auth/core";

/**
 * The staff side of Catering Orders, free of Next.js so it can be tested
 * against a real Postgres. Every function takes the cafe from the signed-in
 * staff member and scopes by it, never by anything in the form.
 */

export type OrdersDb = AuthDb;

/** The signed-in staff member, as requireStaff() returns them. */
export type StaffActor = { cafeId: string; staffUserId: string };

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const NOT_FOUND = "That order wasn't found.";

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/**
 * The orders list. Upcoming runs soonest first, so today's first Slot is at
 * the top; past runs most recent first. A chosen date overrides both.
 */
export async function listOrders(
  db: OrdersDb,
  cafeId: string,
  filters: OrderFilters,
  today: IsoDate,
) {
  const where: SQL[] = [
    eq(cateringOrders.cafeId, cafeId),
    inArray(cateringOrders.status, statusesFor(filters.status)),
  ];
  if (filters.date) where.push(eq(slots.serviceDate, filters.date));
  else if (filters.when === "past") where.push(lt(slots.serviceDate, today));
  else where.push(gte(slots.serviceDate, today));
  if (filters.slot) where.push(eq(cateringOrders.slotId, filters.slot));
  if (filters.payment) where.push(eq(cateringOrders.paymentStatus, filters.payment));

  const newestFirst = !filters.date && filters.when === "past";
  const dir = newestFirst ? desc : asc;

  return db
    .select({
      id: cateringOrders.id,
      reference: cateringOrders.reference,
      status: cateringOrders.status,
      fulfilment: cateringOrders.fulfilment,
      paymentMethod: cateringOrders.paymentMethod,
      paymentStatus: cateringOrders.paymentStatus,
      paymentHoldExpiresAt: cateringOrders.paymentHoldExpiresAt,
      totalCents: cateringOrders.totalCents,
      totalServes: cateringOrders.totalServes,
      customerName: cateringOrders.customerName,
      businessName: accounts.businessName,
      serviceDate: slots.serviceDate,
      startTime: slots.startTime,
      endTime: slots.endTime,
      placedAt: cateringOrders.placedAt,
    })
    .from(cateringOrders)
    .innerJoin(slots, eq(slots.id, cateringOrders.slotId))
    .leftJoin(accounts, eq(accounts.id, cateringOrders.accountId))
    .where(and(...where))
    .orderBy(dir(slots.serviceDate), dir(slots.startTime), asc(cateringOrders.placedAt))
    .limit(500);
}

/** "Today" is the cafe's today, not the server's. */
export async function cafeTimezone(db: OrdersDb, cafeId: string): Promise<string> {
  const [cafe] = await db.select({ timezone: cafes.timezone }).from(cafes).where(eq(cafes.id, cafeId));
  if (!cafe) throw new Error(`No cafe ${cafeId}`);
  return cafe.timezone;
}

/** The Slots on one day, for the list's Slot filter. */
export async function slotsOn(db: OrdersDb, cafeId: string, date: IsoDate) {
  return db
    .select({ id: slots.id, startTime: slots.startTime, endTime: slots.endTime })
    .from(slots)
    .where(and(eq(slots.cafeId, cafeId), eq(slots.serviceDate, date)))
    .orderBy(asc(slots.startTime));
}

/** One order with its lines, Slot, Account and history, or null. */
export async function getOrder(db: OrdersDb, cafeId: string, orderId: string) {
  const [row] = await db
    .select({ order: cateringOrders, slot: slots, account: accounts, timezone: cafes.timezone })
    .from(cateringOrders)
    .innerJoin(slots, eq(slots.id, cateringOrders.slotId))
    .innerJoin(cafes, eq(cafes.id, cateringOrders.cafeId))
    .leftJoin(accounts, eq(accounts.id, cateringOrders.accountId))
    .where(and(eq(cateringOrders.id, orderId), eq(cateringOrders.cafeId, cafeId)))
    .limit(1);
  if (!row) return null;

  const [items, events] = await Promise.all([
    db
      .select()
      .from(cateringOrderItems)
      .where(eq(cateringOrderItems.orderId, orderId))
      .orderBy(asc(cateringOrderItems.sortOrder)),
    db
      .select({ event: cateringOrderEvents, staffName: staffUsers.name })
      .from(cateringOrderEvents)
      .leftJoin(staffUsers, eq(staffUsers.id, cateringOrderEvents.staffUserId))
      .where(eq(cateringOrderEvents.orderId, orderId))
      .orderBy(asc(cateringOrderEvents.createdAt)),
  ]);
  return { ...row, items, events };
}

// ---------------------------------------------------------------------------
// Changing
// ---------------------------------------------------------------------------

type Tx = Parameters<Parameters<OrdersDb["transaction"]>[0]>[0];

/** The order row, locked for the rest of the transaction. */
async function lockOrder(tx: Tx, cafeId: string, orderId: string) {
  const [order] = await tx
    .select()
    .from(cateringOrders)
    .where(and(eq(cateringOrders.id, orderId), eq(cateringOrders.cafeId, cafeId)))
    .for("update");
  return order ?? null;
}

/**
 * Moves an order to another status and records who did it. The row is locked
 * first, so two people tapping at once cannot both move it from the same
 * status: the second sees the first's change and is refused if it no longer
 * makes sense.
 */
export async function moveOrder(
  db: OrdersDb,
  actor: StaffActor,
  orderId: string,
  to: CateringOrderStatus,
  now: Date = new Date(),
): Promise<Result> {
  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, actor.cafeId, orderId);
    if (!order) return { ok: false, error: NOT_FOUND };
    if (!mayMoveOrder(order.status, to)) {
      return {
        ok: false,
        error: `It's ${statusLabel(order.status, order.fulfilment).toLowerCase()} now, so it can't be moved there. Reload to see the latest.`,
      };
    }

    await tx
      .update(cateringOrders)
      .set({
        status: to,
        updatedAt: now,
        // The first confirmation is the one that counts.
        ...(to === "confirmed" && !order.confirmedAt ? { confirmedAt: now } : {}),
      })
      .where(eq(cateringOrders.id, order.id));
    await tx.insert(cateringOrderEvents).values({
      cafeId: actor.cafeId,
      orderId: order.id,
      staffUserId: actor.staffUserId,
      fromStatus: order.status,
      toStatus: to,
      createdAt: now,
    });
    return { ok: true };
  });
}

/**
 * Cancels an order, with a reason. Its servings go back to the Slot at once,
 * because a cancelled order is not among CAPACITY_HOLDING_STATUSES, which is
 * what checkout counts.
 *
 * Money is not touched here. An order that was to be invoiced is simply never
 * billed: createInvoice() leaves cancelled orders off. One already on an Invoice
 * is refused until that Invoice is discarded or voided, so no Invoice ever bills
 * for food that was cancelled. A card-paid order is
 * refunded separately with refundOrder, so that cancelling and giving money
 * back stay two deliberate steps.
 */
export async function cancelOrder(
  db: OrdersDb,
  actor: StaffActor,
  orderId: string,
  reason: string,
  now: Date = new Date(),
): Promise<Result<{ refundableCents: number }>> {
  const parsed = CancelReason.safeParse(reason);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };

  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, actor.cafeId, orderId);
    if (!order) return { ok: false, error: NOT_FOUND };
    if (!mayCancelOrder(order.status)) {
      return {
        ok: false,
        error:
          order.status === "cancelled"
            ? "It's already cancelled."
            : "Food that's been handed over can't be cancelled.",
      };
    }

    const [billed] = await tx
      .select({ reference: invoices.reference, status: invoices.status })
      .from(invoiceLines)
      .innerJoin(invoices, eq(invoices.id, invoiceLines.invoiceId))
      .where(eq(invoiceLines.cateringOrderId, order.id))
      .limit(1);
    if (billed) {
      return {
        ok: false,
        error:
          billed.status === "paid"
            ? `It's on invoice ${billed.reference}, which has been paid. Undo that on the invoice and void it first.`
            : `It's on invoice ${billed.reference}. ${billed.status === "draft" ? "Discard" : "Void"} that invoice first, then cancel this and make the invoice again.`,
      };
    }

    await tx
      .update(cateringOrders)
      .set({ status: "cancelled", cancelledAt: now, cancellationReason: parsed.data, updatedAt: now })
      .where(eq(cateringOrders.id, order.id));
    await tx.insert(cateringOrderEvents).values({
      cafeId: actor.cafeId,
      orderId: order.id,
      staffUserId: actor.staffUserId,
      fromStatus: order.status,
      toStatus: "cancelled",
      note: parsed.data,
      createdAt: now,
    });
    return { ok: true, refundableCents: refundableCents(order) };
  });
}

// ---------------------------------------------------------------------------
// Refunds: the hook for card payments (T6)
// ---------------------------------------------------------------------------

/**
 * Gives card money back through the payment provider: stripeRefunder() in
 * src/lib/payments/stripe-gateway.ts. It returns the provider's message for a
 * refusal rather than throwing, and passes idempotencyKey through, so a
 * retried request cannot refund twice.
 */
export type CardRefunder = (input: {
  paymentIntentId: string;
  amountCents: number;
  idempotencyKey: string;
}) => Promise<{ ok: true; refundReference: string } | { ok: false; error: string }>;

/**
 * Refunds all or part of a card-paid order and records it. The order row stays
 * locked while the provider is asked, so two refunds of the same order queue
 * and the second sees what the first gave back.
 */
export async function refundOrder(
  db: OrdersDb,
  actor: StaffActor,
  orderId: string,
  amountCents: number,
  refunder: CardRefunder,
  /**
   * One per press of the Refund button, made when the form is drawn. A
   * double-click or a retried request sends the same one, so the provider
   * returns the same refund instead of making a second.
   */
  requestId: string,
  now: Date = new Date(),
): Promise<Result<{ refundReference: string }>> {
  if (!Number.isInteger(amountCents) || amountCents <= 0) {
    return { ok: false, error: "Enter an amount to refund" };
  }

  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, actor.cafeId, orderId);
    if (!order) return { ok: false, error: NOT_FOUND };
    if (order.paymentMethod !== "card") {
      return { ok: false, error: "Invoiced orders aren't refunded. Cancel it and it stays off the invoice." };
    }
    const available = refundableCents(order);
    if (available === 0 || !order.stripePaymentIntentId) {
      return { ok: false, error: "Nothing has been paid by card on this order." };
    }
    if (amountCents > available) {
      return { ok: false, error: `At most ${formatCents(available)} can be refunded.` };
    }

    const refund = await refunder({
      paymentIntentId: order.stripePaymentIntentId,
      amountCents,
      idempotencyKey: `catering-order-refund:${order.id}:${requestId}:${amountCents}`,
    });
    if (!refund.ok) return refund;

    // A repeated request got back a refund that is already recorded.
    const [seen] = await tx
      .select({ id: cateringOrderEvents.id })
      .from(cateringOrderEvents)
      .where(
        and(
          eq(cateringOrderEvents.orderId, order.id),
          eq(cateringOrderEvents.refundReference, refund.refundReference),
        ),
      )
      .limit(1);
    if (seen) return { ok: true, refundReference: refund.refundReference };

    await tx
      .update(cateringOrders)
      .set({
        refundedCents: order.refundedCents + amountCents,
        paymentStatus: paymentStatusAfterRefund(order.paymentStatus, available, amountCents),
        updatedAt: now,
      })
      .where(eq(cateringOrders.id, order.id));
    await tx.insert(cateringOrderEvents).values({
      cafeId: actor.cafeId,
      orderId: order.id,
      staffUserId: actor.staffUserId,
      refundCents: amountCents,
      refundReference: refund.refundReference,
      createdAt: now,
    });
    return { ok: true, refundReference: refund.refundReference };
  });
}
