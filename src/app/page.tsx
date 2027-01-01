import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Shop } from "@/components/shop/shop";
import { getDb } from "@/db";
import { getCurrentCafe } from "@/lib/cafe";
import { formatCents } from "@/domain/money";
import { loadMenu } from "@/lib/menu";

export async function generateMetadata(): Promise<Metadata> {
  // Read per request, like the menu below, so a renamed cafe shows at once.
  await connection();
  const cafe = await getCurrentCafe();
  const where = [cafe.addressLine1, cafe.suburb].filter(Boolean).join(", ");
  return {
    title: `${cafe.name} Catering`,
    description: `Corporate catering and accounts for ${cafe.name}${where ? `, ${where}` : ""}.`,
  };
}

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8">
      <Suspense fallback={<p className="text-sm text-neutral-500">Loading the menu…</p>}>
        <Menu />
      </Suspense>
      <footer className="mt-12 border-t border-neutral-200 pt-4 text-sm text-neutral-600">
        Business account or cafe staff?{" "}
        <Link href="/signin" className="link">
          Sign in
        </Link>
        . New business?{" "}
        <Link href="/account/apply" className="link">
          Apply for an Account
        </Link>
      </footer>
    </main>
  );
}

async function Menu() {
  // The menu is live data and the cart prices against it, so this is rendered
  // per request rather than prerendered.
  await connection();
  const cafe = await getCurrentCafe();
  const menu = await loadMenu(getDb(), cafe.id);
  const days = menu.length > 0 ? Math.min(...menu.map((p) => p.leadTimeDays)) : 1;
  const notice = days === 1 ? "1 day" : `${days} days`;

  return (
    <div className="space-y-4">
      <header className="space-y-2">
        <h1 className="page-title">{cafe.name} Catering</h1>
        <p className="text-neutral-600">
          Order at least {notice} ahead, for pickup{cafe.deliveryEnabled ? " or delivery" : ""}.
          {cafe.deliveryEnabled && cafe.deliveryFeeCents > 0
            ? ` Delivery is ${formatCents(cafe.deliveryFeeCents)}, or free over ${formatCents(cafe.deliveryFreeOverCents)}.`
            : ""}
        </p>
      </header>
      <Shop
        cafe={{
          name: cafe.name,
          timezone: cafe.timezone,
          gstBasisPoints: cafe.gstBasisPoints,
          rules: {
            deliveryEnabled: cafe.deliveryEnabled,
            deliveryFeeCents: cafe.deliveryFeeCents,
            deliveryFreeOverCents: cafe.deliveryFreeOverCents,
          },
        }}
        menu={menu}
      />
    </div>
  );
}
