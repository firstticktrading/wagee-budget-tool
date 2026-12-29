import { asc, eq } from "drizzle-orm";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db";
import { packageChoices, packages } from "@/db/schema";
import { formatCents } from "@/domain/money";
import { MODE_LABELS } from "@/domain/pricing";
import { requireManager } from "@/lib/auth/session";
import { getCurrentCafe } from "@/lib/cafe";
import { setPackageActive } from "./actions";

export default function MenuPage() {
  return (
    <Suspense fallback={<p className="text-sm text-neutral-500">Loading the menu…</p>}>
      <MenuList />
    </Suspense>
  );
}

async function MenuList() {
  // The admin is always rendered at request time: it shows live data and must
  // never be prerendered or cached.
  await connection();
  await requireManager();
  const cafe = await getCurrentCafe();
  const db = getDb();

  const [rows, choices] = await Promise.all([
    db
      .select()
      .from(packages)
      .where(eq(packages.cafeId, cafe.id))
      .orderBy(asc(packages.sortOrder), asc(packages.name)),
    db.select().from(packageChoices).where(eq(packageChoices.cafeId, cafe.id)),
  ]);

  const choiceCount = new Map<string, number>();
  for (const choice of choices) {
    choiceCount.set(choice.packageId, (choiceCount.get(choice.packageId) ?? 0) + 1);
  }

  const byCategory = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = row.category ?? "Uncategorised";
    byCategory.set(key, [...(byCategory.get(key) ?? []), row]);
  }

  // Capacity is counted in servings, so an item with no serves recorded counts
  // as feeding nobody. Worth surfacing rather than hiding.
  const missingServes = rows.filter((r) => r.mode !== "per_head" && r.serves === null);

  return (
    <main className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Menu</h1>
          <p className="mt-1 text-sm text-neutral-600">
            {rows.length} items &middot; {rows.filter((r) => r.active).length} on the
            menu
          </p>
        </div>
        <Link
          href="/admin/menu/new"
          className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white"
        >
          Add item
        </Link>
      </header>

      {missingServes.length > 0 ? (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="font-medium">
            {missingServes.length} items have no &ldquo;feeds how many&rdquo; set.
          </p>
          <p className="mt-1 text-amber-800">
            The kitchen&rsquo;s daily capacity is counted in servings, so these count
            as feeding nobody until you fill them in. Your limit on the number of
            orders per slot still applies.
          </p>
        </div>
      ) : null}

      {[...byCategory.entries()].map(([category, items]) => (
        <section key={category} className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">
            {category}
          </h2>

          <ul className="divide-y divide-neutral-200 rounded-xl border border-neutral-200">
            {items.map((item) => {
              const choices = choiceCount.get(item.id) ?? 0;
              const needsServes = item.mode !== "per_head" && item.serves === null;

              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 p-4"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/admin/menu/${item.id}`}
                        className="font-medium underline-offset-2 hover:underline"
                      >
                        {item.name}
                      </Link>
                      {!item.active ? (
                        <span className="rounded bg-neutral-200 px-1.5 py-0.5 text-xs text-neutral-700">
                          Retired
                        </span>
                      ) : null}
                      {needsServes ? (
                        <span className="rounded bg-amber-200 px-1.5 py-0.5 text-xs text-amber-900">
                          Feeds ?
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-sm text-neutral-600">
                      {formatCents(item.priceCents)} &middot; {MODE_LABELS[item.mode]}
                      {item.serves !== null && item.mode !== "per_head"
                        ? ` · feeds ${item.serves}`
                        : ""}
                      {` · ${item.leadTimeDays} day${item.leadTimeDays === 1 ? "" : "s"} notice`}
                      {item.minQuantity > 1 ? ` · min ${item.minQuantity}` : ""}
                      {choices > 0 ? ` · ${choices} choices` : ""}
                    </p>
                  </div>

                  <form action={setPackageActive}>
                    <input type="hidden" name="id" value={item.id} />
                    <input
                      type="hidden"
                      name="active"
                      value={item.active ? "false" : "true"}
                    />
                    <button
                      type="submit"
                      className="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm"
                    >
                      {item.active ? "Retire" : "Restore"}
                    </button>
                  </form>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </main>
  );
}
