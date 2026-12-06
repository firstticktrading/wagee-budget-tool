import { and, asc, eq } from "drizzle-orm";
import { connection } from "next/server";
import { Suspense } from "react";
import { Shop } from "@/components/shop/shop";
import { getDb } from "@/db";
import { packageChoices, packages } from "@/db/schema";
import type { MenuPackage } from "@/domain/cart";
import { getCurrentCafe } from "@/lib/cafe";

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
  const db = getDb();

  const [rows, choices] = await Promise.all([
    db
      .select()
      .from(packages)
      .where(and(eq(packages.cafeId, cafe.id), eq(packages.active, true)))
      .orderBy(asc(packages.sortOrder), asc(packages.name)),
    db
      .select()
      .from(packageChoices)
      .where(and(eq(packageChoices.cafeId, cafe.id), eq(packageChoices.active, true)))
      .orderBy(asc(packageChoices.sortOrder)),
  ]);

  const menu: MenuPackage[] = rows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    category: row.category,
    mode: row.mode,
    priceCents: row.priceCents,
    leadTimeDays: row.leadTimeDays,
    minQuantity: row.minQuantity,
    serves: row.serves,
    allergens: row.allergens,
    choices: choices
      .filter((c) => c.packageId === row.id)
      .map((c) => ({
        id: c.id,
        groupName: c.groupName,
        name: c.name,
        priceDeltaCents: c.priceDeltaCents,
      })),
  }));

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
