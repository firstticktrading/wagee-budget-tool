import { and, asc, eq } from "drizzle-orm";
import type { Db } from "@/db";
import { packageChoices, packages } from "@/db/schema";
import type { MenuPackage } from "@/domain/cart";

/**
 * The live menu for a cafe: active Packages with their active Choices. The shop
 * shows it, and checkout prices the Cart against it again on the server.
 * Takes the database (or a transaction) so checkout can read it inside the
 * transaction that writes the order.
 */
export async function loadMenu(db: Pick<Db, "select">, cafeId: string): Promise<MenuPackage[]> {
  const [rows, choices] = await Promise.all([
    db
      .select()
      .from(packages)
      .where(and(eq(packages.cafeId, cafeId), eq(packages.active, true)))
      .orderBy(asc(packages.sortOrder), asc(packages.name)),
    db
      .select()
      .from(packageChoices)
      .where(and(eq(packageChoices.cafeId, cafeId), eq(packageChoices.active, true)))
      .orderBy(asc(packageChoices.sortOrder)),
  ]);

  return rows.map((row) => ({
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
}
