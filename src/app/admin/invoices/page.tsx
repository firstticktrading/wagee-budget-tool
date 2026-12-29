import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";
import { getDb } from "@/db";
import { INVOICE_STATUS_LABELS, type InvoiceStatus, formatInvoiceDate, invoiceState } from "@/domain/invoices";
import { addDays, localDateString } from "@/domain/lead-time";
import { formatCents } from "@/domain/money";
import { requireManager } from "@/lib/auth/session";
import { accountsToInvoice, listInvoices } from "@/lib/invoices/core";
import { cafeTimezone } from "@/lib/orders/core";
import { CreateInvoiceButton } from "./controls";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function InvoicesPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<p className="text-sm text-neutral-500">Loading invoices…</p>}>
      <Invoices searchParams={searchParams} />
    </Suspense>
  );
}

const STATUS_STYLES: Record<InvoiceStatus, string> = {
  draft: "bg-amber-100 text-amber-900",
  issued: "bg-sky-100 text-sky-900",
  overdue: "bg-red-100 text-red-900",
  paid: "bg-green-100 text-green-900",
  void: "bg-neutral-100 text-neutral-500 line-through",
};

async function Invoices({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  const staff = await requireManager();
  const db = getDb();
  const now = new Date();
  const timeZone = await cafeTimezone(db, staff.cafeId);
  const today = localDateString(now, timeZone);

  // The end of last month unless staff pick another day.
  const asked = z.iso.date().safeParse((await searchParams).upTo);
  const upTo = asked.success && asked.data <= today ? asked.data : addDays(`${today.slice(0, 8)}01`, -1);

  const [waiting, all] = await Promise.all([
    accountsToInvoice(db, staff.cafeId, upTo, timeZone),
    listInvoices(db, staff.cafeId),
  ]);

  return (
    <main className="space-y-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Invoices</h1>
        <p className="mt-1 text-sm text-neutral-600">
          Bill the businesses that add orders to their invoice. You check each invoice before it goes.
        </p>
      </header>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Ready to invoice</h2>
        <form className="flex flex-wrap items-end gap-3">
          <label className="space-y-1 text-sm">
            <span className="block font-medium">Orders for food up to and including</span>
            <input
              type="date"
              name="upTo"
              max={today}
              defaultValue={upTo}
              required
              className="rounded-md border border-neutral-300 px-2 py-1.5 text-base"
            />
          </label>
          <button type="submit" className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium">
            Show
          </button>
        </form>
        {waiting.length === 0 ? (
          <p className="text-sm text-neutral-500">
            Nothing to invoice up to {formatInvoiceDate(upTo)}. Pick a later day to include newer orders.
          </p>
        ) : (
          <ul className="divide-y divide-neutral-200 rounded-xl border border-neutral-200">
            {waiting.map((w) => (
              <li key={w.accountId} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <p className="font-medium">{w.businessName}</p>
                  <p className="text-sm text-neutral-600">
                    {w.count} {w.count === 1 ? "order" : "orders"} · {formatCents(w.cents)}
                  </p>
                </div>
                <CreateInvoiceButton accountId={w.accountId} upTo={upTo} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">All invoices</h2>
        {all.length === 0 && <p className="text-sm text-neutral-500">None yet.</p>}
        {all.length > 0 && (
          <ul className="divide-y divide-neutral-200 rounded-xl border border-neutral-200">
            {all.map(({ invoice, businessName }) => {
              const state = invoiceState(invoice, now);
              return (
                <li key={invoice.id}>
                  <Link
                    href={`/admin/invoices/${invoice.id}`}
                    className="flex flex-wrap items-center justify-between gap-2 p-4 hover:bg-neutral-50"
                  >
                    <span>
                      <span className="block font-medium">{businessName}</span>
                      <span className="block text-sm text-neutral-600">
                        {invoice.reference}
                        {invoice.dueAt && state !== "paid" && state !== "void"
                          ? ` · due ${formatInvoiceDate(localDateString(invoice.dueAt, timeZone))}`
                          : ""}
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="text-sm font-medium tabular-nums">{formatCents(invoice.totalCents)}</span>
                      <span className={`rounded px-1.5 py-0.5 text-xs ${STATUS_STYLES[state]}`}>
                        {INVOICE_STATUS_LABELS[state]}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}
