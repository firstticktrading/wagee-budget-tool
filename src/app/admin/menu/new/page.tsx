import { asc, eq } from "drizzle-orm";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db";
import { packages } from "@/db/schema";
import { PackageForm } from "@/components/package-form";
import { requireManager } from "@/lib/auth/session";
import { getCurrentCafe } from "@/lib/cafe";
import { createPackage } from "../actions";
import { copyOfPackage } from "@/lib/menu-copy-form";

type Search = Promise<{ from?: string | string[] }>;

export default function NewPackagePage({ searchParams }: { searchParams: Search }) {
  return (
    <main className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Add an item</h1>
      <Suspense fallback={<p className="text-sm text-neutral-500">Loading…</p>}>
        <NewPackageForm searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function NewPackageForm({ searchParams }: { searchParams: Search }) {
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

  // "Make a copy" opens this form filled in. Nothing exists until it is saved.
  const { from } = await searchParams;
  const copy = typeof from === "string" ? await copyOfPackage(getDb(), cafe.id, from) : null;

  return (
    <>
      {copy ? (
        <p className="text-sm text-neutral-600">
          Copied from {copy.originalName}. Change what&rsquo;s different, then add it.
        </p>
      ) : null}
      <PackageForm
        action={createPackage}
        submitLabel="Add to menu"
        categories={categories}
        values={
          copy?.values ?? {
            name: "",
            description: "",
            category: "",
            allergens: "",
            mode: "per_head",
            price: "",
            serves: "",
            leadTimeDays: 1,
            minQuantity: 1,
            active: true,
            choiceGroup: "",
            choiceLines: "",
          }
        }
      />
    </>
  );
}
