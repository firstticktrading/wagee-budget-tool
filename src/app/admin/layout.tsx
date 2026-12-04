import Link from "next/link";
import type { ReactNode } from "react";

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-full flex-col">
      <header className="border-b border-neutral-200">
        <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-4 px-5 py-4">
          <Link href="/admin/menu" className="text-sm font-semibold">
            Mad Shak&rsquo;s admin
          </Link>
          <nav className="flex gap-4 text-sm text-neutral-600">
            <Link href="/admin/menu" className="hover:text-neutral-900">
              Menu
            </Link>
          </nav>
        </div>
      </header>

      <p className="border-b border-amber-300 bg-amber-50 px-5 py-2 text-center text-xs text-amber-900">
        Anyone who can reach this page can edit the menu. Sign-in is task T1 and is
        not built yet &mdash; do not put this on the internet until it is.
      </p>

      <div className="mx-auto w-full max-w-4xl flex-1 px-5 py-8">{children}</div>
    </div>
  );
}
