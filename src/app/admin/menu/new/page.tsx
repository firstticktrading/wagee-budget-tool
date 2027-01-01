import { and, asc, eq } from "drizzle-orm";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db";
import { packageChoices, packages } from "@/db/schema";
import { PackageForm, type PackageFormValues } from "@/components/package-form";
import { getCurrentCafe } from "@/lib/cafe";
import { packageFormValues } from "@/lib/menu-form";
import { createPackage } from "../actions";

type Search = Promise<{ from?: string | string[] }>;

const BLANK: PackageFormValues = {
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
};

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
  const { from } = await searchParams;
  const cafe = await getCurrentCafe();
  const db = getDb();
  const rows = await db
    .select()
    .from(packages)
    .where(eq(packages.cafeId, cafe.id))
    .orderBy(asc(packages.category));

  const categories = [...new Set(rows.map((r) => r.category).filter(Boolean))] as string[];

  // "Make a copy" opens this form filled in. Nothing exists until it is saved.
  const original = rows.find((r) => r.id === from);
  let values = BLANK;
  if (original) {
    const choices = await db
      .select()
      .from(packageChoices)
      .where(and(eq(packageChoices.cafeId, cafe.id), eq(packageChoices.packageId, original.id)))
      .orderBy(asc(packageChoices.sortOrder));
    values = {
      ...packageFormValues(original, choices),
      id: undefined,
      name: `${original.name} (copy)`,
      active: true,
    };
  }

  return (
    <>
      {original ? (
        <p className="text-sm text-neutral-600">
          Copied from {original.name}. Change what&rsquo;s different, then add it.
        </p>
      ) : null}
      <PackageForm
        action={createPackage}
        submitLabel="Add to menu"
        categories={categories}
        values={values}
      />
    </>
  );
}
