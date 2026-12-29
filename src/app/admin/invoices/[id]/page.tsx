import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";
import { getDb } from "@/db";
import { INVOICE_STATUS_LABELS, formatInvoiceDate, invoiceState, missingToIssue } from "@/domain/invoices";
import { localDateString } from "@/domain/lead-time";
import { formatCents } from "@/domain/money";
import { requireManager } from "@/lib/auth/session";
import { getInvoice } from "@/lib/invoices/core";
import { InvoiceControls } from "../controls";

export default function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p className="text-sm text-neutral-500">Loading…</p>}>
      <InvoiceDetail params={params} />
    </Suspense>
  );
}

async function InvoiceDetail({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const staff = await requireManager();
  const id = z.uuid().safeParse((await params).id);
  const found = id.success ? await getInvoice(getDb(), staff.cafeId, id.data) : null;
  if (!found) notFound();
  const { invoice, account, lines, document, timeZone } = found;
  const state = invoiceState(invoice, new Date());
  const missing = state === "draft" ? missingToIssue(document.parties) : null;
  const day = (d: Date) => formatInvoiceDate(localDateString(d, timeZone));

  const facts = [
    document.issuedOn && `Dated ${formatInvoiceDate(document.issuedOn)}`,
    document.dueOn && `due ${formatInvoiceDate(document.dueOn)}`,
    invoice.emailedAt ? `emailed ${day(invoice.emailedAt)}` : state !== "draft" && "not emailed from here",
    invoice.paidAt && `paid ${day(invoice.paidAt)}`,
  ].filter(Boolean);

  return (
    <main className="space-y-8">
      <header className="space-y-2">
        <Link href="/admin/invoices" className="text-sm text-neutral-500 hover:underline">
          ← Invoices
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">
          {invoice.reference} <span className="text-neutral-500">· {INVOICE_STATUS_LABELS[state]}</span>
        </h1>
        <p className="text-neutral-700">
          <Link href={`/admin/accounts/${account.id}`} className="underline">
            {document.parties.to.businessName}
          </Link>{" "}
          · {formatCents(invoice.totalCents)}
        </p>
        {facts.length > 0 && <p className="text-sm text-neutral-600">{facts.join(", ")}</p>}
      </header>

      {missing && (
        <p className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          {missing}{" "}
          <Link href="/admin/settings" className="underline">
            Open Settings
          </Link>
        </p>
      )}

      <InvoiceControls
        invoiceId={invoice.id}
        status={state}
        emailTo={account.contactEmail}
        emailed={invoice.emailedAt !== null}
        ready={!missing}
      />

      <a
        href={`/admin/invoices/${invoice.id}/pdf`}
        target="_blank"
        rel="noreferrer"
        className="inline-block text-sm font-medium underline"
      >
        Open the PDF
      </a>

      <section className="space-y-3">
        <ul className="divide-y divide-neutral-200 rounded-xl border border-neutral-200">
          {lines.map((line) => {
            const [title, ...detail] = line.description.split("\n");
            return (
              <li key={line.id} className="flex items-start justify-between gap-4 p-4 text-sm">
                <div>
                  <p className="font-medium">
                    {line.cateringOrderId ? (
                      <Link href={`/admin/orders/${line.cateringOrderId}`} className="hover:underline">
                        {title}
                      </Link>
                    ) : (
                      title
                    )}
                  </p>
                  {detail.map((d, i) => (
                    <p key={i} className="text-neutral-600">
                      {d}
                    </p>
                  ))}
                </div>
                <span className="tabular-nums">{formatCents(line.amountCents)}</span>
              </li>
            );
          })}
        </ul>
        <dl className="ml-auto max-w-xs space-y-1 text-sm">
          {(
            [
              ["Subtotal (before GST)", invoice.subtotalCents],
              ["GST", invoice.gstCents],
              ["Total", invoice.totalCents],
            ] as const
          ).map(([label, cents]) => (
            <div key={label} className="flex justify-between gap-4 last:font-semibold">
              <dt>{label}</dt>
              <dd className="tabular-nums">{formatCents(cents)}</dd>
            </div>
          ))}
        </dl>
      </section>
    </main>
  );
}
