"use client";

import { useActionState } from "react";
import { moveLabel, statusLabel, type CateringOrderStatus, STATUS_FLOW } from "@/domain/orders";
import type { FulfilmentMethod } from "@/domain/pricing";
import { cancelOrderAction, moveOrderAction, refundOrderAction, type OrderActionState } from "../actions";

const initial: OrderActionState = { error: null, saved: false };

export function MoveButtons({
  orderId,
  fulfilment,
  moves,
  current,
}: {
  orderId: string;
  fulfilment: FulfilmentMethod;
  moves: CateringOrderStatus[];
  current: CateringOrderStatus;
}) {
  const [state, action, pending] = useActionState(moveOrderAction, initial);
  const at = STATUS_FLOW.indexOf(current as (typeof STATUS_FLOW)[number]);
  const forward = moves.filter((m) => STATUS_FLOW.indexOf(m as (typeof STATUS_FLOW)[number]) > at);
  const back = moves.filter((m) => STATUS_FLOW.indexOf(m as (typeof STATUS_FLOW)[number]) < at);
  const [next, ...skips] = forward;
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="orderId" value={orderId} />
      {next && (
        <button type="submit" name="to" value={next} disabled={pending} className="btn-primary w-full sm:w-auto">
          {moveLabel(next, fulfilment)}
        </button>
      )}
      {(skips.length > 0 || back.length > 0) && (
        <details>
          <summary className="link inline-flex min-h-11 items-center text-sm">Other steps</summary>
          <div className="flex flex-wrap items-center gap-2">
            {skips.map((to) => (
              <button
                key={to}
                type="submit"
                name="to"
                value={to}
                disabled={pending}
                className="btn-secondary"
              >
                {moveLabel(to, fulfilment)}
              </button>
            ))}
            {back.map((to) => (
              <button
                key={to}
                type="submit"
                name="to"
                value={to}
                disabled={pending}
                className="px-2 py-2 text-sm text-neutral-600 hover:underline disabled:opacity-60"
              >
                Undo, back to {statusLabel(to, fulfilment).toLowerCase()}
              </button>
            ))}
          </div>
        </details>
      )}
      {state.error && <p className="text-sm text-red-700">{state.error}</p>}
    </form>
  );
}

export function CancelForm({ orderId }: { orderId: string }) {
  const [state, action, pending] = useActionState(cancelOrderAction, initial);
  return (
    <details className="card p-3">
      <summary className="cursor-pointer text-sm font-medium text-red-800">Cancel this order</summary>
      <form action={action} className="mt-3 space-y-2">
        <input type="hidden" name="orderId" value={orderId} />
        <label className="block space-y-1 text-sm">
          <span className="block">Why? This is kept with the order.</span>
          <input
            name="reason"
            required
            maxLength={500}
            placeholder="Customer called to cancel"
            className="field"
          />
        </label>
        <p className="text-sm text-neutral-600">
          Its servings go back into the Slot straight away. Card money is not refunded by this.
        </p>
        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={pending}
            className="btn-danger"
          >
            {pending ? "Cancelling…" : "Cancel order"}
          </button>
          {state.error && <p className="text-sm text-red-700">{state.error}</p>}
        </div>
      </form>
    </details>
  );
}

type RefundState = OrderActionState & { requestId: string };

export function RefundForm({
  orderId,
  requestId,
  refundable,
  refundableLabel,
}: {
  orderId: string;
  /** Fresh each time the page is drawn, so one press refunds once. */
  requestId: string;
  /** What can still go back, as an editable dollar amount like "180.00". */
  refundable: string;
  refundableLabel: string;
}) {
  // Each finished attempt gets a new request id, so a refused refund can be
  // tried again, while a double-click within one attempt still refunds once.
  const [state, action, pending] = useActionState(
    async (prev: RefundState, formData: FormData): Promise<RefundState> => ({
      ...(await refundOrderAction(prev, formData)),
      requestId: crypto.randomUUID(),
    }),
    { ...initial, requestId },
  );
  return (
    <details className="card p-3">
      <summary className="cursor-pointer text-sm font-medium">Refund by card</summary>
      <form action={action} className="mt-3 space-y-2">
        <input type="hidden" name="orderId" value={orderId} />
        <input type="hidden" name="requestId" value={state.requestId} />
        <label className="block space-y-1 text-sm">
          <span className="block">Amount ($). Up to {refundableLabel} can go back.</span>
          <input
            name="amount"
            inputMode="decimal"
            required
            defaultValue={refundable}
            className="field w-40"
          />
        </label>
        <p className="text-sm text-neutral-600">
          The money goes back to the customer&rsquo;s card through Stripe, usually within 5 to 10 days.
          This can&rsquo;t be undone.
        </p>
        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={pending}
            className="btn-primary"
          >
            {pending ? "Refunding…" : "Refund"}
          </button>
          {state.error && <p className="text-sm text-red-700">{state.error}</p>}
          {state.saved && !state.error && <p className="text-sm text-green-700">Refunded</p>}
        </div>
      </form>
    </details>
  );
}
