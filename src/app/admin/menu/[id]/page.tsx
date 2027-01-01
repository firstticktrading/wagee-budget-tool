import { and, asc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/db";
import { packageChoices, packages } from "@/db/schema";
import { PackageForm } from "@/components/package-form";
import { getCurrentCafe } from "@/lib/cafe";
import { packageFormValues } from "@/lib/menu-form";
import { updatePackage } from "../actions";

export default function EditPackagePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<p className="text-sm text-neutral-500">Loading…</p>}>
      <EditPackageForm params={params} />
    </Suspense>
  );
}

async function EditPackageForm({ params }: { params: Promise<{ id: string }> }) {
  // The admin is always rendered at request time: it shows live data and must
  // never be prerendered or cached.
  await connection();
  const { id } = await params;
  const cafe = await getCurrentCafe();
  const db = getDb();

  const [item] = await db
    .select()
    .from(packages)
    .where(and(eq(packages.id, id), eq(packages.cafeId, cafe.id)))
    .limit(1);

  if (!item) notFound();

  const [choices, allRows] = await Promise.all([
    db
      .select()
      .from(packageChoices)
      .where(eq(packageChoices.packageId, item.id))
      .orderBy(asc(packageChoices.sortOrder)),
    db
      .select({ category: packages.category })
      .from(packages)
      .where(eq(packages.cafeId, cafe.id)),
  ]);

  const categories = [...new Set(allRows.map((r) => r.category).filter(Boolean))] as string[];

  return (
    <main className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{item.name}</h1>
        <Link
          href={`/admin/menu/new?from=${item.id}`}
          className="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm"
        >
          Make a copy
        </Link>
      </div>
      <PackageForm
        action={updatePackage}
        submitLabel="Save changes"
        categories={categories}
        values={packageFormValues(item, choices)}
      />
    </main>
  );
}
