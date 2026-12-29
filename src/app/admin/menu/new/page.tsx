import { asc, eq } from "drizzle-orm";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db";
import { packages } from "@/db/schema";
import { PackageForm } from "@/components/package-form";
import { requireManager } from "@/lib/auth/session";
import { getCurrentCafe } from "@/lib/cafe";
import { createPackage } from "../actions";

export default function NewPackagePage() {
  return (
    <main className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Add an item</h1>
      <Suspense fallback={<p className="text-sm text-neutral-500">Loading…</p>}>
        <NewPackageForm />
      </Suspense>
    </main>
  );
}

async function NewPackageForm() {
  // The admin is always rendered at request time: it shows live data and must
  // never be prerendered or cached.
  await connection();
  await requireManager();
  const cafe = await getCurrentCafe();
  const rows = await getDb()
    .select({ category: packages.category })
    .from(packages)
    .where(eq(packages.cafeId, cafe.id))
    .orderBy(asc(packages.category));

  const categories = [...new Set(rows.map((r) => r.category).filter(Boolean))] as string[];

  return (
    <PackageForm
        action={createPackage}
        submitLabel="Add to menu"
        categories={categories}
        values={{
          name: "",
          description: "",
          category: "",
          mode: "per_head",
          price: "",
          serves: "",
          leadTimeDays: 1,
          minQuantity: 1,
          sortOrder: rows.length,
          active: true,
          choiceGroup: "",
        choiceLines: "",
      }}
    />
  );
}
