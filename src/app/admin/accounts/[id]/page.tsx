import { and, desc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db";
import { accounts, orderers } from "@/db/schema";
import {
  ACCOUNT_STATUS_LABELS,
  ACCOUNT_STATUS_MOVES,
  describeSpendLimit,
} from "@/domain/accounts";
import { centsToDollarInput, formatCents } from "@/domain/money";
import { requireManager } from "@/lib/auth/session";
import { InvoicingForm, StatusButtons } from "./controls";

export default function AccountPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p className="text-sm text-neutral-500">Loading…</p>}>
      <AccountDetail params={params} />
    </Suspense>
  );
}

async function AccountDetail({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const staff = await requireManager();
  const { id } = await params;
  const db = getDb();

  const [account] = await db
    .select()
    .from(accounts)
    .where(and(eq(accounts.id, id), eq(accounts.cafeId, staff.cafeId)))
    .limit(1);
  if (!account) notFound();

  const people = await db
    .select()
    .from(orderers)
    .where(eq(orderers.accountId, account.id))
    .orderBy(desc(orderers.isAccountAdmin), orderers.name);

  const details = [
    ["Contact", account.contactName],
    ["Email", account.contactEmail],
    ["Phone", account.contactPhone],
    ["ABN", account.abn],
    [
      "Address",
      [account.addressLine1, account.suburb, account.postcode].filter(Boolean).join(", ") || null,
    ],
  ] as const;

  return (
    <main className="space-y-8">
      <header className="space-y-2">
        <Link href="/admin/accounts" className="text-sm text-neutral-500 hover:underline">
          ← Accounts
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{account.businessName}</h1>
        <p className="text-sm text-neutral-600">
          {ACCOUNT_STATUS_LABELS[account.status]}
          {account.approvedAt &&
            account.status === "approved" &&
            ` since ${account.approvedAt.toLocaleDateString("en-AU")}`}
        </p>
        <StatusButtons accountId={account.id} moves={ACCOUNT_STATUS_MOVES[account.status]} />
      </header>

      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
        {details.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-neutral-500">{label}</dt>
            <dd>{value ?? "—"}</dd>
          </div>
        ))}
      </dl>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Invoicing</h2>
        <InvoicingForm
          accountId={account.id}
          approved={account.status === "approved"}
          values={{
            invoicingEnabled: account.invoicingEnabled,
            paymentTermsDays: account.paymentTermsDays,
            creditLimit:
              account.creditLimitCents === null ? "" : centsToDollarInput(account.creditLimitCents),
            purchaseOrderRequired: account.purchaseOrderRequired,
          }}
        />
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">People</h2>
        <p className="text-sm text-neutral-600">
          The Account&rsquo;s admins decide who may order and set Spend Limits. This list is
          for reference at the counter.
        </p>
        <ul className="divide-y divide-neutral-200 rounded-xl border border-neutral-200">
          {people.map((p) => (
            <li key={p.id} className="flex flex-wrap justify-between gap-2 p-3 text-sm">
              <span>
                <span className="font-medium">{p.name}</span>{" "}
                <span className="text-neutral-500">{p.email}</span>
                {p.isAccountAdmin && (
                  <span className="ml-2 rounded bg-neutral-200 px-1.5 py-0.5 text-xs">Admin</span>
                )}
              </span>
              <span className={p.authorised ? "" : "text-neutral-400"}>
                {p.authorised
                  ? describeSpendLimit(p.spendLimitCents, p.spendLimitPeriod, formatCents)
                  : "Not authorised"}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
