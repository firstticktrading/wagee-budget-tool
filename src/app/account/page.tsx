import { eq } from "drizzle-orm";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db";
import { accounts, orderers } from "@/db/schema";
import {
  ACCOUNT_STATUS_LABELS,
  describeSpendLimit,
  spendPeriodStart,
} from "@/domain/accounts";
import { centsToDollarInput, formatCents } from "@/domain/money";
import { INVOICE_STATUS_LABELS, formatInvoiceDate, invoiceState } from "@/domain/invoices";
import { localDateString } from "@/domain/lead-time";
import { accountActivity, listOrderers } from "@/lib/accounts/core";
import { requireOrderer } from "@/lib/auth/session";
import { getCurrentCafe } from "@/lib/cafe";
import { listAccountInvoices } from "@/lib/invoices/core";
import { signOut } from "../signin/actions";
import { AddPersonForm, PersonForm, type PersonRow } from "./people";

export default function AccountPage() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-5 py-10">
      <Suspense fallback={<p className="text-sm text-neutral-500">Loading…</p>}>
        <AccountView />
      </Suspense>
    </main>
  );
}

const dateTime = (timeZone: string) =>
  new Intl.DateTimeFormat("en-AU", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

async function AccountView() {
  await connection();
  const me = await requireOrderer();
  const db = getDb();
  const cafe = await getCurrentCafe();

  // Every read is scoped by the Orderer's own accountId from the Session, never
  // by anything in the URL or the form.
  const [[account], [self]] = await Promise.all([
    db.select().from(accounts).where(eq(accounts.id, me.accountId)).limit(1),
    db
      .select({
        spendLimitCents: orderers.spendLimitCents,
        spendLimitPeriod: orderers.spendLimitPeriod,
      })
      .from(orderers)
      .where(eq(orderers.id, me.ordererId))
      .limit(1),
  ]);

  const monthStart = spendPeriodStart("per_month", new Date(), cafe.timezone)!;
  const [activity, people, invoices] = await Promise.all([
    accountActivity(db, me, monthStart),
    listOrderers(db, me),
    me.isAccountAdmin ? listAccountInvoices(db, me.accountId) : [],
  ]);
  const when = dateTime(cafe.timezone);

  const rows: PersonRow[] = people.map((p) => ({
    id: p.id,
    name: p.name,
    email: p.email,
    authorised: p.authorised,
    isAccountAdmin: p.isAccountAdmin,
    spendLimit: p.spendLimitCents === null ? "" : centsToDollarInput(p.spendLimitCents),
    spendLimitPeriod: p.spendLimitPeriod,
    isYou: p.id === me.ordererId,
  }));

  return (
    <div className="space-y-10">
      <header className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{account.businessName}</h1>
          <form action={signOut}>
            <button type="submit" className="text-sm underline">
              Sign out
            </button>
          </form>
        </div>
        <p className="text-sm text-neutral-600">
          Signed in as {me.name} ({me.email}).
        </p>
        <StatusNote
          status={account.status}
          invoicing={account.invoicingEnabled}
          termsDays={account.paymentTermsDays}
          authorised={me.authorised}
        />
        {account.status === "approved" && account.invoicingEnabled && me.authorised && (
          <p className="text-sm text-neutral-600">
            Your Spend Limit:{" "}
            {describeSpendLimit(self.spendLimitCents, self.spendLimitPeriod, formatCents)}
          </p>
        )}
      </header>

      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">
            {me.isAccountAdmin ? "This month" : "Your spending this month"}
          </h2>
          <p className="text-sm text-neutral-600">
            Not invoiced yet:{" "}
            <span className="font-medium text-neutral-900">
              {formatCents(activity.toInvoiceCents)}
            </span>
          </p>
        </div>

        {activity.orders.length === 0 && activity.charges.length === 0 ? (
          <p className="text-sm text-neutral-500">Nothing yet this month.</p>
        ) : null}

        {activity.orders.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
              Catering Orders
            </h3>
            <ul className="divide-y divide-neutral-200 rounded-xl border border-neutral-200">
              {activity.orders.map((o) => (
                <li key={o.id} className="flex flex-wrap justify-between gap-2 p-3 text-sm">
                  <span>
                    <span className="font-medium">{o.reference}</span>{" "}
                    <span className="text-neutral-500">
                      {when.format(o.placedAt)}
                      {me.isAccountAdmin && o.ordererName ? ` · ${o.ordererName}` : ""}
                    </span>
                  </span>
                  <span>
                    {formatCents(o.totalCents)}{" "}
                    <span className="text-neutral-500">
                      {o.status === "cancelled"
                        ? "· cancelled"
                        : o.paymentMethod === "invoice"
                          ? "· on invoice"
                          : o.paymentStatus === "unpaid"
                            ? "· waiting for card payment"
                            : o.paymentStatus === "refunded"
                              ? "· refunded"
                              : "· paid by card"}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {activity.charges.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
              Account Charges at the counter
            </h3>
            <ul className="divide-y divide-neutral-200 rounded-xl border border-neutral-200">
              {activity.charges.map((c) => (
                <li key={c.id} className="flex flex-wrap justify-between gap-2 p-3 text-sm">
                  <span className="text-neutral-700">
                    {when.format(c.occurredAt)}
                    {me.isAccountAdmin && c.ordererName ? ` · ${c.ordererName}` : ""}
                    {c.overLimitOverride && (
                      <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900">
                        Over limit, allowed by the cafe
                      </span>
                    )}
                  </span>
                  <span className="flex items-center gap-3">
                    {formatCents(c.amountCents)}
                    {c.receiptImageUrl && /^(https:\/\/|\/(?!\/))/.test(c.receiptImageUrl) ? (
                      <a href={c.receiptImageUrl} target="_blank" rel="noreferrer" className="underline">
                        Receipt
                      </a>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {invoices.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold">Invoices</h2>
          <ul className="divide-y divide-neutral-200 rounded-xl border border-neutral-200">
            {invoices.map((invoice) => {
              const state = invoiceState(invoice, new Date());
              return (
                <li key={invoice.id} className="flex flex-wrap justify-between gap-2 p-3 text-sm">
                  <span>
                    <a
                      href={`/account/invoices/${invoice.id}/pdf`}
                      target="_blank"
                      rel="noreferrer"
                      className="font-medium underline"
                    >
                      {invoice.reference}
                    </a>{" "}
                    <span className="text-neutral-500">
                      {invoice.dueAt && state !== "paid"
                        ? `due ${formatInvoiceDate(localDateString(invoice.dueAt, cafe.timezone))}`
                        : ""}
                    </span>
                  </span>
                  <span>
                    {formatCents(invoice.totalCents)}{" "}
                    <span className={state === "overdue" ? "text-red-700" : "text-neutral-500"}>
                      · {INVOICE_STATUS_LABELS[state].toLowerCase()}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {me.isAccountAdmin && (
        <section className="space-y-4">
          <div>
            <h2 className="text-lg font-semibold">Who can order</h2>
            <p className="mt-1 text-sm text-neutral-600">
              People you add can sign in with their email. Only those ticked can charge
              to your invoice, and never past their Spend Limit. Untick someone to stop
              them; their past orders stay on record.
            </p>
          </div>
          <ul className="divide-y divide-neutral-200 rounded-xl border border-neutral-200">
            {rows.map((p) => (
              <li key={p.id}>
                <PersonForm person={p} />
              </li>
            ))}
          </ul>
          <AddPersonForm />
        </section>
      )}
    </div>
  );
}

function StatusNote({
  status,
  invoicing,
  termsDays,
  authorised,
}: {
  status: keyof typeof ACCOUNT_STATUS_LABELS;
  invoicing: boolean;
  termsDays: number;
  authorised: boolean;
}) {
  const box = "rounded-md border p-3 text-sm";
  if (status === "pending") {
    return (
      <p className={`${box} border-amber-300 bg-amber-50 text-amber-900`}>
        {ACCOUNT_STATUS_LABELS.pending}. The cafe will look over your application
        shortly. You can add your team now, ready for when it&rsquo;s approved.
      </p>
    );
  }
  if (!invoicing) {
    return (
      <p className={`${box} border-neutral-200 bg-neutral-50`}>
        Approved. Orders are paid by card at checkout for now.{" "}
        <Link href="/" className="underline">
          Order catering
        </Link>
      </p>
    );
  }
  return (
    <p className={`${box} border-green-200 bg-green-50 text-green-900`}>
      Approved to pay on invoice, {termsDays}-day terms. At checkout, choose to add an order to your
      invoice or pay by card.{" "}
      <Link href="/" className="underline">
        Order catering
      </Link>
      {!authorised && " You haven't been authorised to charge to it yet; ask your Account's admin."}
    </p>
  );
}
