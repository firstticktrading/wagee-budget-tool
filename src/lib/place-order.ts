import { and, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { cafes, cateringOrderItems, cateringOrders, slots } from "@/db/schema";
import { resolveCart } from "@/domain/cart";
import {
  CAPACITY_HOLDING_STATUSES,
  type CheckoutInput,
  FIRST_ORDER_NUMBER,
  formatOrderReference,
  matchDeliverySuburb,
  orderItemRows,
  orderReferencePrefix,
  parseRecipientNames,
} from "@/domain/checkout";
import { earliestServiceDate } from "@/domain/lead-time";
import { paymentHoldExpiry } from "@/domain/payment";
import { priceOrder } from "@/domain/pricing";
import { type SlotUsage, type UnavailableReason, slotAvailability } from "@/domain/slots";
import { loadMenu } from "./menu";

export type PlaceOrderResult =
  | { ok: true; orderId: string; reference: string }
  | {
      ok: false;
      /** Said to the customer as is. */
      error: string;
      /** Set when the Slot was the problem, so the form can ask for another. */
      slotReason?: UnavailableReason;
    };

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Servings and order count already committed to each Slot. A card order that
 * is still waiting for payment counts only until its Payment Hold lapses, so an
 * abandoned checkout cannot keep the room even if Stripe's word of it is lost.
 */
export async function slotUsage(
  db: Pick<Db, "select">,
  slotIds: string[],
  now: Date = new Date(),
): Promise<Map<string, SlotUsage>> {
  const usage = new Map<string, SlotUsage>();
  if (slotIds.length === 0) return usage;

  const rows = await db
    .select({
      slotId: cateringOrders.slotId,
      servesBooked: sql<number>`coalesce(sum(${cateringOrders.totalServes}), 0)::int`,
      orderCount: sql<number>`count(*)::int`,
    })
    .from(cateringOrders)
    .where(
      and(
        inArray(cateringOrders.slotId, slotIds),
        inArray(cateringOrders.status, [...CAPACITY_HOLDING_STATUSES]),
        or(isNull(cateringOrders.paymentHoldExpiresAt), gt(cateringOrders.paymentHoldExpiresAt, now)),
      ),
    )
    .groupBy(cateringOrders.slotId);

  for (const r of rows) usage.set(r.slotId, { servesBooked: r.servesBooked, orderCount: r.orderCount });
  return usage;
}

/**
 * Places a Catering Order from a checked Cart.
 *
 * Everything the customer cannot be trusted with is worked out again here, from
 * the database, inside the one transaction that writes the order: the menu and
 * its prices, the Lead Time, delivery rules, and above all the Slot's remaining
 * Capacity. The Slot row is locked first (`for update`), so two people filling
 * the last of a Slot at once queue behind each other, and the second sees the
 * first's order when it counts what is left.
 */
export async function placeCateringOrder(
  db: Db,
  cafeId: string,
  input: CheckoutInput,
  now: Date = new Date(),
): Promise<PlaceOrderResult> {
  return db.transaction(async (tx) => {
    const [cafe] = await tx.select().from(cafes).where(eq(cafes.id, cafeId)).limit(1);
    if (!cafe) return { ok: false, error: "This cafe is not taking orders." };

    const menu = await loadMenu(tx, cafe.id);
    const { lines, dropped } = resolveCart(input.cart, menu);
    if (dropped.length > 0) {
      return {
        ok: false,
        error: "Something in your cart has come off the menu. Go back to the menu to check it.",
      };
    }
    if (lines.length === 0) return { ok: false, error: "Your cart is empty." };

    let deliverySuburb: string | null = null;
    if (input.fulfilment === "delivery") {
      if (!cafe.deliveryEnabled) return { ok: false, error: "Delivery is not offered right now." };
      deliverySuburb = matchDeliverySuburb(input.delivery?.suburb ?? "", cafe.deliverySuburbs);
      if (!deliverySuburb) {
        return { ok: false, error: "We don't deliver to that suburb. Pickup is still available." };
      }
    }

    const priced = priceOrder({
      lines,
      fulfilment: input.fulfilment,
      rules: cafe,
      gstBasisPoints: cafe.gstBasisPoints,
    });

    // Lock the Slot before counting what is left in it. See the comment above.
    const [slot] = await tx
      .select()
      .from(slots)
      .where(and(eq(slots.id, input.slotId), eq(slots.cafeId, cafe.id)))
      .for("update");
    if (!slot) return { ok: false, error: "That time is no longer offered.", slotReason: "closed" };

    const usage = (await slotUsage(tx, [slot.id], now)).get(slot.id) ?? { servesBooked: 0, orderCount: 0 };
    const availability = slotAvailability({
      slot,
      usage,
      requiredServes: priced.totalServes,
      earliestServiceDate: earliestServiceDate(lines, now, cafe.timezone),
      now,
    });
    if (!availability.available && availability.reason) {
      return {
        ok: false,
        error: "That time can't take this order any more. Please choose another.",
        slotReason: availability.reason,
      };
    }

    const reference = await nextOrderReference(tx, cafe);

    const recipients: Record<string, string[]> = {};
    for (const [key, text] of Object.entries(input.recipients)) {
      recipients[key] = parseRecipientNames(text);
    }

    const [order] = await tx
      .insert(cateringOrders)
      .values({
        cafeId: cafe.id,
        reference,
        slotId: slot.id,
        status: "pending",
        fulfilment: input.fulfilment,
        customerName: input.contact.name,
        customerEmail: input.contact.email,
        customerPhone: input.contact.phone,
        deliveryAddressLine1: deliverySuburb ? input.delivery!.addressLine1 : null,
        deliverySuburb,
        deliveryPostcode: deliverySuburb ? input.delivery!.postcode : null,
        deliveryInstructions: deliverySuburb ? input.delivery!.instructions : null,
        subtotalCents: priced.subtotalCents,
        deliveryFeeCents: priced.deliveryFeeCents,
        discountCents: priced.discountCents,
        totalCents: priced.totalCents,
        gstCents: priced.gstCents,
        totalServes: priced.totalServes,
        notes: input.notes,
        // Checkout takes card only. Invoice is for an Invoiced Account and is
        // never something the form can ask for.
        paymentMethod: "card",
        paymentStatus: "unpaid",
        paymentHoldExpiresAt: paymentHoldExpiry(now),
        placedAt: now,
        updatedAt: now,
      })
      .returning({ id: cateringOrders.id });

    await tx.insert(cateringOrderItems).values(
      orderItemRows(lines, recipients).map((row) => ({ ...row, cafeId: cafe.id, orderId: order.id })),
    );

    return { ok: true, orderId: order.id, reference };
  });
}

/**
 * The next reference for this cafe. A transaction-scoped advisory lock keyed on
 * the cafe makes the read-then-write safe; it is taken after the Slot lock in
 * every transaction, so the two locks cannot deadlock.
 */
async function nextOrderReference(
  tx: Tx,
  cafe: { id: string; slug: string; branding: Record<string, string> },
): Promise<string> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"catering_order_reference:" + cafe.id}))`);
  const [row] = await tx
    .select({
      last: sql<number | null>`max(substring(${cateringOrders.reference} from '-([0-9]+)$')::int)`,
    })
    .from(cateringOrders)
    .where(eq(cateringOrders.cafeId, cafe.id));
  const next = Math.max(FIRST_ORDER_NUMBER, (row?.last ?? 0) + 1);
  return formatOrderReference(orderReferencePrefix(cafe), next);
}
