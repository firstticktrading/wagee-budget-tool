import { eq } from "drizzle-orm";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db";
import { accounts } from "@/db/schema";
import { requireOrderer } from "@/lib/auth/session";
import { signOut } from "../signin/actions";

export default function AccountPage() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-5 py-10">
      <Suspense fallback={<p className="text-sm text-neutral-500">Loading…</p>}>
        <AccountView />
      </Suspense>
    </main>
  );
}

async function AccountView() {
  await connection();
  const orderer = await requireOrderer();

  // Scoped by the Orderer's own accountId from the Session, never by anything
  // in the URL or the form. T9 builds the real Account view on this rule.
  const [account] = await getDb()
    .select({ businessName: accounts.businessName, status: accounts.status })
    .from(accounts)
    .where(eq(accounts.id, orderer.accountId))
    .limit(1);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">{account.businessName}</h1>
      <p className="text-sm text-neutral-600">
        Signed in as {orderer.name} ({orderer.email}).
        {account.status === "pending" && " This Account is waiting for the cafe to approve it."}
      </p>
      <form action={signOut}>
        <button type="submit" className="text-sm underline">
          Sign out
        </button>
      </form>
    </div>
  );
}
