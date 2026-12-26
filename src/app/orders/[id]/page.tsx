import { and, asc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { after, connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db";
import { cateringOrderItems, cateringOrders, slots } from "@/db/schema";
import { formatServiceDate, formatSlotTime, quantityLabel } from "@/domain/menu-copy";
import { formatCents } from "@/domain/money";
import { ClearCart } from "@/components/checkout/clear-cart";
import { appBaseUrl } from "@/lib/app-url";
import { getCurrentCafe } from "@/lib/cafe";
import { getMailer } from "@/lib/email";
import { sendOrderEmails } from "@/lib/orders/emails";
import { confirmPaidOrder } from "@/lib/payments/core";
import { getStripe, stripeGateway } from "@/lib/payments/stripe-gateway";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Params = Promise<{ id: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function OrderPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8">
      <Suspense fallback={<p className="text-sm text-neutral-500">Loading your order…</p>}>
        <OrderConfirmation params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

/**
 * The confirmation a customer lands on after checkout. It is found by the
 * order's id, not its Reference: references count up and are easy to guess,
 * and this page shows a name, email and address.
 */
async function OrderConfirmation({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  await connection();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const sessionId = (await searchParams).session_id;

  const cafe = await getCurrentCafe();
  const db = getDb();

  // Back from Stripe before its webhook has landed: ask Stripe directly, so
  // the customer sees their order confirmed rather than "waiting".
  if (typeof sessionId === "string") {
    await confirmOnReturn(id, sessionId);
    // Sends the order's emails if the webhook has not already, or retries one
    // that failed there. Each email goes once, however often this page loads.
    const baseUrl = await appBaseUrl();
    after(() => sendOrderEmails(db, getMailer(), { orderId: id }, baseUrl));
  }

  const [row] = await db
    .select({ order: cateringOrders, slot: slots })
    .from(cateringOrders)
    .innerJoin(slots, eq(slots.id, cateringOrders.slotId))
    .where(and(eq(cateringOrders.id, id), eq(cateringOrders.cafeId, cafe.id)))
    .limit(1);
  if (!row) notFound();
  const { order, slot } = row;

  const items = await db
    .select()
    .from(cateringOrderItems)
    .where(eq(cateringOrderItems.orderId, order.id))
    .orderBy(asc(cateringOrderItems.sortOrder));

  return (
    <div className="space-y-8">
      <OrderHeader
        order={order}
        cafe={{ name: cafe.name, phone: cafe.phone }}
      />

      <section className="space-y-1 rounded-xl bg-neutral-100 p-4 text-sm">
        <p className="font-medium">
          {order.fulfilment === "pickup" ? "Pickup" : "Delivery"} {formatServiceDate(slot.serviceDate)},{" "}
          {formatSlotTime(slot.startTime, slot.endTime)}
        </p>
        <p className="text-neutral-600">
          {order.fulfilment === "pickup"
            ? [cafe.addressLine1, cafe.suburb].filter(Boolean).join(", ")
            : [order.deliveryAddressLine1, order.deliverySuburb, order.deliveryPostcode].filter(Boolean).join(", ")}
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">What you ordered</h2>
        <ul className="divide-y divide-neutral-200">
          {items.map((item) => (
            <li key={item.id} className="flex items-start justify-between gap-3 py-3 text-sm">
              <div>
                <p className="font-medium">{item.nameSnapshot}</p>
                {item.choiceSnapshot ? <p className="text-neutral-600">{item.choiceSnapshot}</p> : null}
                <p className="text-neutral-500">
                  {quantityLabel(item.modeSnapshot, item.quantity)}
                  {item.recipientName ? ` · for ${item.recipientName}` : ""}
                </p>
              </div>
              <p>{formatCents(item.lineTotalCents)}</p>
            </li>
          ))}
        </ul>
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between">
            <dt className="text-neutral-600">Subtotal</dt>
            <dd>{formatCents(order.subtotalCents)}</dd>
          </div>
          {order.fulfilment === "delivery" ? (
            <div className="flex justify-between">
              <dt className="text-neutral-600">Delivery</dt>
              <dd>{order.deliveryFeeCents === 0 ? "Free" : formatCents(order.deliveryFeeCents)}</dd>
            </div>
          ) : null}
          <div className="flex justify-between font-semibold">
            <dt>Total</dt>
            <dd>{formatCents(order.totalCents)}</dd>
          </div>
          <div className="flex justify-between text-neutral-500">
            <dt>Includes GST</dt>
            <dd>{formatCents(order.gstCents)}</dd>
          </div>
          {order.totalServes > 0 ? (
            <div className="flex justify-between text-neutral-500">
              <dt>Feeds</dt>
              <dd>about {order.totalServes}</dd>
            </div>
          ) : null}
        </dl>
        {order.notes ? <p className="text-sm text-neutral-600">Your notes: {order.notes}</p> : null}
      </section>

      <Link href="/" className="inline-block text-sm underline">
        Back to the menu
      </Link>
    </div>
  );
}

/** Confirms the order from Stripe's own record when the customer lands back here. */
async function confirmOnReturn(orderId: string, sessionId: string) {
  const db = getDb();
  const [order] = await db
    .select({ sessionId: cateringOrders.stripeCheckoutSessionId, paymentStatus: cateringOrders.paymentStatus })
    .from(cateringOrders)
    .where(eq(cateringOrders.id, orderId))
    .limit(1);
  if (!order || order.paymentStatus !== "unpaid" || order.sessionId !== sessionId) return;
  const stripe = getStripe();
  if (!stripe) return;
  try {
    await confirmPaidOrder(db, await stripeGateway(stripe).retrieveSession(sessionId));
  } catch (err) {
    // The webhook will still confirm it; the page just shows "waiting" until then.
    console.error(`[payments] Could not check ${sessionId} on return`, err);
  }
}

type OrderForHeader = {
  paymentMethod: string;
  reference: string;
  customerName: string | null;
  status: string;
  paymentStatus: string;
};

function OrderHeader({ order, cafe }: { order: OrderForHeader; cafe: { name: string; phone: string | null } }) {
  const call = `${cafe.name}${cafe.phone ? ` on ${cafe.phone}` : ""}`;
  const reference = <strong className="text-lg tabular-nums">{order.reference}</strong>;

  if (order.status === "cancelled") {
    return (
      <header className="space-y-2">
        <p className="text-sm text-neutral-600">Order cancelled</p>
        <h1 className="text-2xl font-semibold tracking-tight">This order was cancelled</h1>
        <p>
          {order.paymentMethod === "invoice"
            ? <>Order {reference} was cancelled and won&apos;t be on your invoice. Call {call} with any questions.</>
            : order.paymentStatus === "paid"
            ? <>Order {reference} was cancelled after it was paid for. Call {call} about a refund.</>
            : <>Order {reference} was not paid for, so nothing was charged and it has been cancelled.</>}
        </p>
      </header>
    );
  }

  if (order.paymentStatus === "paid" || order.paymentMethod === "invoice") {
    return (
      <header className="space-y-2">
        <ClearCart />
        <p className="text-sm text-neutral-600">
          Order confirmed · {order.paymentMethod === "invoice" ? "On your business's invoice" : "Paid by card"}
        </p>
        <h1 className="text-2xl font-semibold tracking-tight">Thanks, {order.customerName}</h1>
        <p>
          Your reference is {reference}. Quote it if you call {call}.
        </p>
      </header>
    );
  }

  return (
    <header className="space-y-2">
      <p className="text-sm text-neutral-600">Waiting for payment</p>
      <h1 className="text-2xl font-semibold tracking-tight">Thanks, {order.customerName}</h1>
      <p>
        We haven&apos;t had word of your card payment for order {reference} yet. Refresh this page in a
        moment. If you didn&apos;t finish paying, the order is cancelled on its own and nothing is charged.
      </p>
    </header>
  );
}
