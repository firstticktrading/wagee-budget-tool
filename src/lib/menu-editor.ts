import { and, asc, eq, inArray, isNull, max, ne } from "drizzle-orm";
import type { Db } from "@/db";
import { cafes, packageChoices, packages } from "@/db/schema";
import type { ParsedChoice } from "@/domain/choices";
import { type Direction, moveCategoryPast, movePackageWithin } from "@/domain/menu-order";
import type { PricingMode } from "@/domain/pricing";

/** The database side of the menu editor. Everything is scoped to one cafe. */

export type PackageDetails = {
  name: string;
  description: string | null;
  category: string;
  mode: PricingMode;
  priceCents: number;
  serves: number | null;
  allergens: string | null;
  leadTimeDays: number;
  minQuantity: number;
  active: boolean;
  choiceGroup: string;
  choices: ParsedChoice[];
};

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

function columns({ choiceGroup: _group, choices: _choices, ...details }: PackageDetails) {
  return { ...details, serves: details.mode === "per_head" ? 1 : details.serves };
}

/**
 * Brings a Package's Choices into line with what was typed. A Choice that keeps
 * its name keeps its row, because a customer's Cart remembers the Choice by id:
 * replacing them all would empty Carts every time the cafe edited a price.
 * Order and quote lines snapshot the name, so dropping a Choice is safe.
 */
async function writeChoices(tx: Tx, cafeId: string, packageId: string, details: PackageDetails) {
  const wanted = details.choiceGroup ? details.choices : [];
  const existing = await tx
    .select()
    .from(packageChoices)
    .where(eq(packageChoices.packageId, packageId))
    .orderBy(asc(packageChoices.sortOrder));

  for (const [sortOrder, choice] of wanted.entries()) {
    const values = { ...choice, groupName: details.choiceGroup, sortOrder };
    const match = existing.findIndex((e) => e.name === choice.name);
    if (match >= 0) {
      const [kept] = existing.splice(match, 1);
      await tx.update(packageChoices).set(values).where(eq(packageChoices.id, kept.id));
    } else {
      await tx.insert(packageChoices).values({ ...values, cafeId, packageId });
    }
  }

  if (existing.length > 0) {
    await tx.delete(packageChoices).where(
      inArray(
        packageChoices.id,
        existing.map((e) => e.id),
      ),
    );
  }
}

/** Adds a Package at the end of its category. */
export async function addPackage(db: Db, cafeId: string, details: PackageDetails): Promise<string> {
  return db.transaction(async (tx) => {
    const [{ last }] = await tx
      .select({ last: max(packages.sortOrder) })
      .from(packages)
      .where(eq(packages.cafeId, cafeId));
    const [created] = await tx
      .insert(packages)
      .values({ cafeId, ...columns(details), sortOrder: (last ?? -1) + 1 })
      .returning({ id: packages.id });
    await writeChoices(tx, cafeId, created.id, details);
    return created.id;
  });
}

/** False when this cafe has no such Package, in which case nothing is changed. */
export async function savePackage(
  db: Db,
  cafeId: string,
  id: string,
  details: PackageDetails,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [saved] = await tx
      .update(packages)
      .set(columns(details))
      .where(and(eq(packages.id, id), eq(packages.cafeId, cafeId)))
      .returning({ id: packages.id });
    if (!saved) return false;
    await writeChoices(tx, cafeId, id, details);
    return true;
  });
}

async function reorder(
  db: Db,
  cafeId: string,
  order: (rows: { id: string; category: string | null }[]) => string[],
) {
  await db.transaction(async (tx) => {
    // One move at a time, so two quick taps move an item twice rather than
    // both working from the same order. The cafe is locked, not the Packages:
    // a query that waits for row locks keeps the order it sorted before waiting.
    await tx.select({ id: cafes.id }).from(cafes).where(eq(cafes.id, cafeId)).for("no key update");
    const rows = await tx
      .select({ id: packages.id, category: packages.category, sortOrder: packages.sortOrder })
      .from(packages)
      .where(eq(packages.cafeId, cafeId))
      .orderBy(asc(packages.sortOrder), asc(packages.name));
    const current = new Map(rows.map((r) => [r.id, r.sortOrder]));
    for (const [sortOrder, id] of order(rows).entries()) {
      if (current.get(id) === sortOrder) continue;
      await tx.update(packages).set({ sortOrder }).where(eq(packages.id, id));
    }
  });
}

export function movePackage(db: Db, cafeId: string, id: string, direction: Direction) {
  return reorder(db, cafeId, (rows) => movePackageWithin(rows, id, direction));
}

export function moveCategory(db: Db, cafeId: string, category: string | null, direction: Direction) {
  return reorder(db, cafeId, (rows) => moveCategoryPast(rows, category, direction));
}

/**
 * Fills in how many people Packages feed, for those with nothing recorded yet.
 * Never overwrites a number: the list it is typed into may be out of date.
 */
export async function recordServes(db: Db, cafeId: string, serves: Map<string, number>) {
  await db.transaction(async (tx) => {
    for (const [id, count] of serves) {
      await tx
        .update(packages)
        .set({ serves: count })
        .where(
          and(
            eq(packages.id, id),
            eq(packages.cafeId, cafeId),
            ne(packages.mode, "per_head"),
            isNull(packages.serves),
          ),
        );
    }
  });
}
