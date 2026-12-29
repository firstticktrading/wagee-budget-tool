import { desc, eq } from "drizzle-orm";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db";
import { accounts } from "@/db/schema";
import { ACCOUNT_STATUSES, ACCOUNT_STATUS_LABELS } from "@/domain/accounts";
import { ordererCounts } from "@/lib/accounts/core";
import { requireManager } from "@/lib/auth/session";

export default function AccountsPage() {
  return (
    <Suspense fallback={<p className="text-sm text-neutral-500">Loading Accounts…</p>}>
      <AccountList />
    </Suspense>
  );
}

async function AccountList() {
  await connection();
  const staff = await requireManager();
  const db = getDb();

  const rows = await db
    .select()
    .from(accounts)
    .where(eq(accounts.cafeId, staff.cafeId))
    .orderBy(desc(accounts.createdAt));
  const people = await ordererCounts(
    db,
    rows.map((r) => r.id),
  );

  return (
    <main className="space-y-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Accounts</h1>
        <p className="mt-1 text-sm text-neutral-600">
          Businesses apply at <code>/account/apply</code>. Approve them here, and decide
          which may pay on invoice.
        </p>
      </header>

      {rows.length === 0 && <p className="text-sm text-neutral-500">No applications yet.</p>}

      {/* Applications waiting for a decision come first. */}
      {ACCOUNT_STATUSES.map((status) => {
        const group = rows.filter((r) => r.status === status);
        if (group.length === 0) return null;
        return (
          <section key={status} className="space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
              {ACCOUNT_STATUS_LABELS[status]} ({group.length})
            </h2>
            <ul className="divide-y divide-neutral-200 rounded-xl border border-neutral-200">
              {group.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <Link
                      href={`/admin/accounts/${a.id}`}
                      className="font-medium underline-offset-2 hover:underline"
                    >
                      {a.businessName}
                    </Link>
                    <p className="mt-1 text-sm text-neutral-600">
                      {[a.contactName, a.suburb].filter(Boolean).join(" · ")}
                      {" · "}
                      {people.get(a.id) ?? 0} {people.get(a.id) === 1 ? "person" : "people"}
                    </p>
                  </div>
                  {a.invoicingEnabled && (
                    <span className="rounded bg-green-100 px-1.5 py-0.5 text-xs text-green-900">
                      Invoiced, {a.paymentTermsDays} days
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </main>
  );
}
