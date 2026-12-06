import { and, asc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db";
import { cateringOrderItems, cateringOrders, slots } from "@/db/schema";
import { formatServiceDate, formatSlotTime, quantityLabel } from "@/domain/menu-copy";
import { formatCents } from "@/domain/money";
import { getCurrentCafe } from "@/lib/cafe";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8">
      <Suspense fallback={<p className="text-sm text-neutral-500">Loading your order…</p>}>
        <OrderConfirmation params={params} />
      </Suspense>
    </main>
  );
}

/**
 * The confirmation a customer lands on after checkout. It is found by the
 * order's id, not its Reference: references count up and are easy to guess,
 * and this page shows a name, email and address.
 */
async function OrderConfirmation({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  if (!UUID.test(id)) notFound();

  const cafe = await getCurrentCafe();
  const db = getDb();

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
      <header className="space-y-2">
        <p className="text-sm text-neutral-600">Order placed</p>
        <h1 className="text-2xl font-semibold tracking-tight">Thanks, {order.customerName}</h1>
        <p>
          Your reference is <strong className="text-lg tabular-nums">{order.reference}</strong>. Quote it if
          you call {cafe.name}
          {cafe.phone ? ` on ${cafe.phone}` : ""}. {cafe.name} will be in touch to confirm it.
        </p>
      </header>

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
