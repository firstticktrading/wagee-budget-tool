"use client";

import { useActionState } from "react";
import type { InvoiceStatus } from "@/domain/invoices";
import { createInvoiceAction, invoiceAction, type InvoiceActionState } from "./actions";

const initial: InvoiceActionState = { error: null, message: null };
const primary = "rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60";
const secondary = "rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium disabled:opacity-60";

export function CreateInvoiceButton({ accountId, upTo }: { accountId: string; upTo: string }) {
  const [state, action, pending] = useActionState(createInvoiceAction, initial);
  return (
    <form action={action} className="space-y-1">
      <input type="hidden" name="accountId" value={accountId} />
      <input type="hidden" name="upTo" value={upTo} />
      <button type="submit" disabled={pending} className={primary}>
        {pending ? "Making…" : "Make invoice"}
      </button>
      {state.error && <p className="text-sm text-red-700">{state.error}</p>}
    </form>
  );
}

export function InvoiceControls({
  invoiceId,
  status,
  emailTo,
  emailed,
  ready,
}: {
  invoiceId: string;
  status: InvoiceStatus;
  emailTo: string | null;
  emailed: boolean;
  /** False while Settings is missing something every Invoice needs. */
  ready: boolean;
}) {
  const [state, action, pending] = useActionState(invoiceAction, initial);
  const draft = status === "draft";
  const waiting = status === "issued" || status === "overdue";
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="invoiceId" value={invoiceId} />
      <div className="flex flex-wrap items-center gap-2">
        {waiting && (
          <button name="intent" value="paid" disabled={pending} className={primary}>
            Mark as paid
          </button>
        )}
        {(draft || waiting) && emailTo && (
          <button name="intent" value="email" disabled={pending || !ready} className={draft ? primary : secondary}>
            {emailed ? "Email it again" : `Email it to ${emailTo}`}
          </button>
        )}
        {draft && (
          <button name="intent" value="issue" disabled={pending || !ready} className={secondary}>
            I&rsquo;ll send it myself
          </button>
        )}
        {status === "paid" && (
          <button name="intent" value="unpaid" disabled={pending} className={secondary}>
            Undo, it isn&rsquo;t paid
          </button>
        )}
        {draft && (
          <button name="intent" value="withdraw" disabled={pending} className="px-2 py-2 text-sm text-red-800 hover:underline">
            Discard
          </button>
        )}
      </div>
      {waiting && (
        <details className="text-sm">
          <summary className="cursor-pointer text-red-800">Something wrong with it?</summary>
          <p className="mt-2 text-neutral-600">
            Voiding cancels this invoice for good. Its orders go back to waiting, so you can make a correct one. Tell the
            business to ignore this copy.
          </p>
          <button name="intent" value="withdraw" disabled={pending} className={`mt-2 ${secondary}`}>
            Void this invoice
          </button>
        </details>
      )}
      {state.error && (
        <p role="alert" className="text-sm text-red-700">
          {state.error}
        </p>
      )}
      {state.message && !state.error && (
        <p role="status" className="text-sm text-green-700">
          {state.message}
        </p>
      )}
    </form>
  );
}
