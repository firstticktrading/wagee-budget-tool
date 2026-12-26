import Link from "next/link";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { requireStaff } from "@/lib/auth/session";
import { getCurrentCafe } from "@/lib/cafe";
import { signOut } from "../signin/actions";

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-full flex-col">
      <Suspense fallback={<p className="px-5 py-8 text-sm text-neutral-500">Loading…</p>}>
        <Gate>{children}</Gate>
      </Suspense>
    </div>
  );
}

/**
 * Nothing under /admin renders for anyone but signed-in staff. The session is
 * read here, inside the boundary, so the layout itself stays prerenderable.
 * Server actions check again for themselves: see requireStaff.
 */
async function Gate({ children }: { children: ReactNode }) {
  await connection();
  const [staff, cafe] = await Promise.all([requireStaff(), getCurrentCafe()]);

  return (
    <>
      <header className="border-b border-neutral-200">
        <div className="mx-auto flex w-full max-w-4xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-4">
          <Link href="/admin/orders" className="text-sm font-semibold">
            {cafe.name} admin
          </Link>
          <nav className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-neutral-600">
            <Link href="/admin/orders" className="hover:text-neutral-900">
              Orders
            </Link>
            <Link href="/admin/menu" className="hover:text-neutral-900">
              Menu
            </Link>
            <Link href="/admin/slots" className="hover:text-neutral-900">
              Slots
            </Link>
            <Link href="/admin/accounts" className="hover:text-neutral-900">
              Accounts
            </Link>
            <Link href="/admin/invoices" className="hover:text-neutral-900">
              Invoices
            </Link>
            <Link href="/admin/settings" className="hover:text-neutral-900">
              Settings
            </Link>
            <span className="text-neutral-400">{staff.name}</span>
            <form action={signOut}>
              <button type="submit" className="hover:text-neutral-900">
                Sign out
              </button>
            </form>
          </nav>
        </div>
      </header>
      <div className="mx-auto w-full max-w-4xl flex-1 px-5 py-8">{children}</div>
    </>
  );
}
