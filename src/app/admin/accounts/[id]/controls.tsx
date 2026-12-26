"use client";

import { useActionState } from "react";
import type { AccountStatus } from "@/domain/accounts";
import { moveAccountAction, saveInvoicingAction, type AdminState } from "../actions";

const initial: AdminState = { error: null, saved: false };

const MOVE_LABELS: Record<AccountStatus, string> = {
  approved: "Approve",
  rejected: "Decline",
  suspended: "Suspend",
  pending: "Mark pending",
};

export function StatusButtons({
  accountId,
  moves,
}: {
  accountId: string;
  moves: readonly AccountStatus[];
}) {
  const [state, action, pending] = useActionState(moveAccountAction, initial);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="accountId" value={accountId} />
      {moves.map((to) => (
        <button
          key={to}
          type="submit"
          name="to"
          value={to}
          disabled={pending}
          className={
            to === "approved"
              ? "rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
              : "rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium disabled:opacity-60"
          }
        >
          {MOVE_LABELS[to]}
        </button>
      ))}
      {state.error && <p className="text-sm text-red-700">{state.error}</p>}
    </form>
  );
}

export function InvoicingForm({
  accountId,
  approved,
  values,
}: {
  accountId: string;
  approved: boolean;
  values: {
    invoicingEnabled: boolean;
    paymentTermsDays: number;
    creditLimit: string;
    purchaseOrderRequired: boolean;
  };
}) {
  const [state, action, pending] = useActionState(saveInvoicingAction, initial);
  const input = "w-full rounded-md border border-neutral-300 px-3 py-2 text-base";
  return (
    <form action={action} className="space-y-4 rounded-xl border border-neutral-200 p-4">
      <input type="hidden" name="accountId" value={accountId} />
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          name="invoicingEnabled"
          defaultChecked={values.invoicingEnabled}
          disabled={!approved}
          className="mt-1"
        />
        <span>
          <span className="font-medium">Invoiced Account</span>
          <span className="block text-neutral-600">
            Its Authorised Orderers may charge catering and counter purchases to a monthly
            invoice instead of paying at checkout.
            {!approved && " Approve the Account first."}
          </span>
        </span>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm">
          <span className="block font-medium">Payment terms (days)</span>
          <input
            name="paymentTermsDays"
            type="number"
            min={0}
            max={90}
            defaultValue={values.paymentTermsDays}
            className={input}
          />
        </label>
        <label className="space-y-1 text-sm">
          <span className="block font-medium">Credit limit ($, optional)</span>
          <input
            name="creditLimit"
            inputMode="decimal"
            defaultValue={values.creditLimit}
            placeholder="None"
            className={input}
          />
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="purchaseOrderRequired"
          defaultChecked={values.purchaseOrderRequired}
        />
        Needs a purchase order number on every invoiced order
      </label>
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
        >
          {pending ? "Saving…" : "Save terms"}
        </button>
        {state.error && <p className="text-sm text-red-700">{state.error}</p>}
        {state.saved && !state.error && <p className="text-sm text-green-700">Saved</p>}
      </div>
    </form>
  );
}
