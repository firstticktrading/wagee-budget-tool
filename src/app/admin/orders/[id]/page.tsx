import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db";
import { formatServiceDate, formatSlotTime, quantityLabel } from "@/domain/menu-copy";
import { centsToDollarInput, formatCents } from "@/domain/money";
import {
  PAYMENT_STATUS_LABELS,
  awaitingPayment,
  mayCancelOrder,
  refundableCents,
  statusLabel,
  statusMoves,
} from "@/domain/orders";
import { isManager } from "@/domain/team";
import { requireStaff } from "@/lib/auth/session";
import { getOrder } from "@/lib/orders/core";
import { CancelForm, MoveButtons, RefundForm } from "./controls";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p className="text-sm text-neutral-500">Loading…</p>}>
      <OrderDetail params={params} />
    </Suspense>
  );
}

const when = (d: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-AU", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(d);

async function OrderDetail({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const staff = await requireStaff();
  const manager = isManager(staff.role);
  const { id } = await params;
  if (!UUID.test(id)) notFound();

  const db = getDb();
  const found = await getOrder(db, staff.cafeId, id);
  if (!found) notFound();
  const { order, slot, account, items, events, timezone } = found;

  const moves = statusMoves(order.status);
  const refundable = refundableCents(order);

  const contact = [
    ["Name", order.customerName],
    ["Email", order.customerEmail],
    ["Phone", order.customerPhone],
    ["Account", account?.businessName ?? null],
    ["Purchase order", order.purchaseOrderRef],
  ] as const;

  return (
    <main className="space-y-8">
      <header className="space-y-2">
        <Link href="/admin/orders" className="text-sm text-neutral-500 hover:underline">
          ← Orders
        </Link>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">
            <span className="font-mono">{order.reference}</span>{" "}
            <span className="text-neutral-500">
              · {awaitingPayment(order) ? "Awaiting payment" : statusLabel(order.status, order.fulfilment)}
            </span>
          </h1>
          <p className="text-sm text-neutral-600">Placed {when(order.placedAt, timezone)}</p>
        </div>
        <p className="text-neutral-700">
          {formatServiceDate(slot.serviceDate)}, {formatSlotTime(slot.startTime, slot.endTime)} ·{" "}
          {order.fulfilment === "delivery" ? "Delivery" : "Pickup"} · {order.totalServes} servings
        </p>
      </header>

      {awaitingPayment(order) && (
        <p className="rounded-xl border border-dashed border-neutral-300 p-4 text-sm text-neutral-700">
          The customer hasn&rsquo;t finished paying by card. If they don&rsquo;t, this order cancels itself
          and its servings go back to the Slot. Hold off on cooking until it&rsquo;s paid.
        </p>
      )}

      {order.status === "cancelled" ? (
        <section className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <p className="font-medium">Cancelled{order.cancelledAt && ` ${when(order.cancelledAt, timezone)}`}</p>
          {order.cancellationReason && <p className="mt-1">{order.cancellationReason}</p>}
          <p className="mt-1 text-red-800">Its servings are back in the Slot for others to order.</p>
        </section>
      ) : (
        <section className="space-y-3">
          {moves.length > 0 && <MoveButtons orderId={order.id} fulfilment={order.fulfilment} moves={moves} current={order.status} />}
          {manager && mayCancelOrder(order.status) && <CancelForm orderId={order.id} />}
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">Food</h2>
        <ul className="divide-y divide-neutral-200 rounded-xl border border-neutral-200">
          {items.map((item) => (
            <li key={item.id} className="flex items-start justify-between gap-4 p-4">
              <div className="min-w-0">
                <p className="font-medium">
                  {item.nameSnapshot}
                  {item.choiceSnapshot && <span className="text-neutral-600"> · {item.choiceSnapshot}</span>}
                </p>
                <p className="text-sm text-neutral-600">
                  {quantityLabel(item.modeSnapshot, item.quantity)} at {formatCents(item.unitPriceCents)}
                  {" · "}
                  {item.serves} servings
                </p>
                {(item.recipientName || item.dietaryNote) && (
                  <p className="mt-1 text-sm text-neutral-800">
                    {[item.recipientName, item.dietaryNote].filter(Boolean).join(" — ")}
                  </p>
                )}
              </div>
              <span className="text-sm tabular-nums">{formatCents(item.lineTotalCents)}</span>
            </li>
          ))}
        </ul>
        <dl className="ml-auto max-w-xs space-y-1 text-sm">
          <Row label="Subtotal" value={formatCents(order.subtotalCents)} />
          {order.deliveryFeeCents > 0 && <Row label="Delivery" value={formatCents(order.deliveryFeeCents)} />}
          {order.discountCents > 0 && <Row label="Discount" value={`−${formatCents(order.discountCents)}`} />}
          <Row label="Total" value={formatCents(order.totalCents)} strong />
          <Row label="Includes GST" value={formatCents(order.gstCents)} />
        </dl>
      </section>

      <section className="grid gap-6 sm:grid-cols-2">
        <div className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">Contact</h2>
          <dl className="space-y-1 text-sm">
            {contact.map(([label, value]) =>
              value ? <Row key={label} label={label} value={value} /> : null,
            )}
          </dl>
          {order.fulfilment === "delivery" && (
            <div className="pt-2 text-sm">
              <p className="font-medium">Deliver to</p>
              <p>
                {[order.deliveryAddressLine1, order.deliverySuburb, order.deliveryPostcode]
                  .filter(Boolean)
                  .join(", ")}
              </p>
              {order.deliveryInstructions && <p className="text-neutral-600">{order.deliveryInstructions}</p>}
            </div>
          )}
        </div>
        <div className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">Payment</h2>
          <dl className="space-y-1 text-sm">
            <Row label="Method" value={order.paymentMethod === "invoice" ? "Monthly invoice" : "Card"} />
            <Row label="Status" value={PAYMENT_STATUS_LABELS[order.paymentStatus]} />
            {order.refundedCents > 0 && <Row label="Refunded" value={formatCents(order.refundedCents)} />}
          </dl>
          <p className="text-sm text-neutral-600">
            {order.paymentMethod === "invoice"
              ? "Invoiced orders aren't refunded. A cancelled order stays off the invoice."
              : refundable > 0
                ? order.status === "cancelled"
                  ? `This order is cancelled but ${formatCents(refundable)} was paid by card. ${manager ? "Refund it below." : "A manager can refund it."}`
                  : `${formatCents(refundable)} can be refunded${manager ? "" : " by a manager"}.`
                : order.refundedCents > 0
                  ? "Everything paid by card has been refunded."
                  : "Nothing has been taken by card, so there is nothing to refund."}
          </p>
          {manager && refundable > 0 && (
            <RefundForm
              orderId={order.id}
              requestId={crypto.randomUUID()}
              refundable={centsToDollarInput(refundable)}
              refundableLabel={formatCents(refundable)}
            />
          )}
        </div>
      </section>

      {(order.notes || order.kitchenNotes) && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">Notes</h2>
          {order.notes && <p className="whitespace-pre-line text-sm">From the customer: {order.notes}</p>}
          {order.kitchenNotes && <p className="whitespace-pre-line text-sm">Kitchen: {order.kitchenNotes}</p>}
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">History</h2>
        <ol className="space-y-1 text-sm">
          <li className="text-neutral-700">
            {when(order.placedAt, timezone)} · Placed by {order.customerName ?? "the customer"}
          </li>
          {events.map(({ event, staffName }) => (
            <li key={event.id} className="text-neutral-700">
              {when(event.createdAt, timezone)} ·{" "}
              {event.refundCents !== null
                ? `Refunded ${formatCents(event.refundCents)}`
                : event.toStatus === "cancelled"
                  ? `Cancelled${event.note ? `: ${event.note}` : ""}`
                  : event.toStatus
                    ? `${event.fromStatus ? statusLabel(event.fromStatus, order.fulfilment) : ""} → ${statusLabel(event.toStatus, order.fulfilment)}`
                    : event.note}{" "}
              <span className="text-neutral-500">by {staffName ?? "a former staff member"}</span>
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 ${strong ? "font-semibold" : ""}`}>
      <dt className="text-neutral-600">{label}</dt>
      <dd className="text-right tabular-nums">{value}</dd>
    </div>
  );
}
