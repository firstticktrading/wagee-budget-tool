import { connection } from "next/server";
import { Suspense } from "react";
import { Shop } from "@/components/shop/shop";
import { getDb } from "@/db";
import { getCurrentCafe } from "@/lib/cafe";
import { loadMenu } from "@/lib/menu";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8">
      <Suspense fallback={<p className="text-sm text-neutral-500">Loading the menu…</p>}>
        <Menu />
      </Suspense>
    </main>
  );
}

async function Menu() {
  // The menu is live data and the cart prices against it, so this is rendered
  // per request rather than prerendered.
  await connection();
  const cafe = await getCurrentCafe();
  const menu = await loadMenu(getDb(), cafe.id);

  return (
    <div className="space-y-8">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">{cafe.name} Catering</h1>
        <p className="text-sm text-neutral-600">
          Choose what you need, and we&rsquo;ll show the earliest date it can be served.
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
