import { and, asc, eq, isNull, type SQL } from "drizzle-orm";
import type { Db } from "@/db";
import { accounts, cafes, cateringOrderItems, cateringOrders, slots } from "@/db/schema";
import {
  type OrderEmailInput,
  type RenderedEmail,
  newOrderAlertEmail,
  orderConfirmationEmail,
} from "@/domain/order-emails";
import type { Mailer } from "@/lib/email";

export type OrderEmailOutcome = "sent" | "already_sent" | "not_due" | "no_address" | "failed";
export type OrderEmailsResult = { confirmation: OrderEmailOutcome; cafeAlert: OrderEmailOutcome };

/**
 * Sends a confirmed Catering Order's two emails, each exactly once: the Order
 * Confirmation to the customer and the New Order Alert to the cafe.
 *
 * Call it once the order is going ahead. For a card order that is after the
 * payment is recorded, from anywhere the payment is learned of: the webhook and
 * the customer's return both do. For an order on invoice it is as soon as it is
 * placed. It never throws, because the order already stands and a mail problem
 * must not undo or hide that.
 *
 * Each email is claimed by stamping its column before sending, so concurrent
 * or replayed calls send it once. A failed send clears the stamp again, so the
 * next call retries it.
 */
export async function sendOrderEmails(
  db: Db,
  mailer: Mailer,
  where: { orderId: string } | { sessionId: string },
  baseUrl: string,
  now: Date = new Date(),
): Promise<OrderEmailsResult> {
  const result: OrderEmailsResult = { confirmation: "not_due", cafeAlert: "not_due" };
  try {
    const input = await loadOrder(db, where, baseUrl);
    if (!input) return result;
    const { order, cafe } = input;
    // Only an order that is paid for or on invoice, and still going ahead, is
    // confirmed to anyone.
    const settled = order.paymentStatus === "paid" || order.paymentMethod === "invoice";
    if (!settled || order.status === "cancelled") return result;

    result.confirmation = await sendOnce(db, mailer, {
      orderId: order.id,
      field: "confirmationEmailedAt",
      to: order.customerEmail,
      render: () => orderConfirmationEmail(input),
      label: `confirmation for ${order.reference}`,
      now,
    });
    result.cafeAlert = await sendOnce(db, mailer, {
      orderId: order.id,
      field: "cafeAlertEmailedAt",
      to: cafe.email,
      render: () => newOrderAlertEmail(input),
      label: `new order alert for ${order.reference}`,
      now,
    });
  } catch (err) {
    console.error("[email] Could not send order emails", where, err);
  }
  return result;
}

async function sendOnce(
  db: Db,
  mailer: Mailer,
  job: {
    orderId: string;
    field: "confirmationEmailedAt" | "cafeAlertEmailedAt";
    to: string | null;
    render: () => RenderedEmail;
    label: string;
    now: Date;
  },
): Promise<OrderEmailOutcome> {
  if (!job.to) {
    console.warn(`[email] No address to send the ${job.label} to.`);
    return "no_address";
  }

  const column = cateringOrders[job.field];
  const stamp = (value: Date | null, condition: SQL) =>
    db
      .update(cateringOrders)
      .set({ [job.field]: value })
      .where(and(eq(cateringOrders.id, job.orderId), condition))
      .returning({ id: cateringOrders.id });

  const claimed = await stamp(job.now, isNull(column));
  if (claimed.length === 0) return "already_sent";

  try {
    await mailer.send({ to: job.to, ...job.render() });
    return "sent";
  } catch (err) {
    console.error(`[email] Could not send the ${job.label}. It will be retried on the next attempt.`, err);
    await stamp(null, eq(column, job.now));
    return "failed";
  }
}

async function loadOrder(
  db: Db,
  where: { orderId: string } | { sessionId: string },
  baseUrl: string,
): Promise<(OrderEmailInput & { order: OrderEmailInput["order"] & { paymentStatus: string; status: string } }) | null> {
  const match =
    "orderId" in where
      ? eq(cateringOrders.id, where.orderId)
      : eq(cateringOrders.stripeCheckoutSessionId, where.sessionId);
  const [row] = await db
    .select({ order: cateringOrders, slot: slots, cafe: cafes, businessName: accounts.businessName })
    .from(cateringOrders)
    .innerJoin(slots, eq(slots.id, cateringOrders.slotId))
    .innerJoin(cafes, eq(cafes.id, cateringOrders.cafeId))
    .leftJoin(accounts, eq(accounts.id, cateringOrders.accountId))
    .where(match)
    .limit(1);
  if (!row) return null;
  const items = await db
    .select()
    .from(cateringOrderItems)
    .where(eq(cateringOrderItems.orderId, row.order.id))
    .orderBy(asc(cateringOrderItems.sortOrder));
  return {
    order: row.order,
    slot: row.slot,
    cafe: row.cafe,
    businessName: row.businessName,
    items,
    baseUrl: baseUrl.replace(/\/+$/, ""),
  };
}
