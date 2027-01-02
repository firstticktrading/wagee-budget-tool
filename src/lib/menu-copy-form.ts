import { and, asc, eq } from "drizzle-orm";
import type { PackageFormValues } from "@/components/package-form";
import type { Db } from "@/db";
import { packageChoices, packages } from "@/db/schema";
import { formatChoiceLines } from "@/domain/choices";
import { centsToDollarInput } from "@/domain/money";

/** The new-item form filled in from an existing Package, or null if this cafe has no such Package. */
export async function copyOfPackage(
  db: Db,
  cafeId: string,
  id: string,
): Promise<{ originalName: string; values: PackageFormValues } | null> {
  // Compared here, not in SQL: the id comes from the address bar and may not be a uuid.
  const rows = await db.select().from(packages).where(eq(packages.cafeId, cafeId));
  const item = rows.find((r) => r.id === id);
  if (!item) return null;

  const choices = await db
    .select()
    .from(packageChoices)
    .where(and(eq(packageChoices.cafeId, cafeId), eq(packageChoices.packageId, item.id)))
    .orderBy(asc(packageChoices.sortOrder));

  return {
    originalName: item.name,
    values: {
      name: `${item.name} (copy)`,
      description: item.description ?? "",
      category: item.category ?? "",
      allergens: item.allergens ?? "",
      mode: item.mode,
      price: centsToDollarInput(item.priceCents),
      serves: item.serves === null ? "" : String(item.serves),
      leadTimeDays: item.leadTimeDays,
      minQuantity: item.minQuantity,
      active: true,
      choiceGroup: choices[0]?.groupName ?? "",
      choiceLines: formatChoiceLines(choices),
    },
  };
}
