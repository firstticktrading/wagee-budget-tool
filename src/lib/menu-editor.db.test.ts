import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { addPackage, movePackage, type PackageDetails, recordServes, savePackage } from "./menu-editor";

/** Opt in with TEST_DATABASE_URL pointing at a migrated database. */
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("menu editor against Postgres", () => {
  const client = postgres(url ?? "", { max: 5, onnotice: () => {} });
  const db: Db = drizzle(client, { schema: s });
  const made: string[] = [];
  let cafeId: string;

  const wrap: PackageDetails = {
    name: "Wrap",
    description: null,
    category: "Lunch",
    mode: "platter",
    priceCents: 1_250,
    serves: null,
    allergens: null,
    leadTimeDays: 1,
    minQuantity: 1,
    active: true,
    choiceGroup: "Filling",
    choices: [
      { name: "Falafel", priceDeltaCents: 0 },
      { name: "Tuna", priceDeltaCents: 0 },
    ],
  };

  const newCafe = async () => {
    const [cafe] = await db
      .insert(s.cafes)
      .values({ name: "Menu Test", slug: `test-${crypto.randomUUID()}` })
      .returning();
    made.push(cafe.id);
    return cafe.id;
  };
  const choicesOf = (id: string) =>
    db
      .select()
      .from(s.packageChoices)
      .where(eq(s.packageChoices.packageId, id))
      .orderBy(asc(s.packageChoices.sortOrder));
  const one = async (id: string) =>
    (await db.select().from(s.packages).where(eq(s.packages.id, id)))[0];

  beforeEach(async () => {
    cafeId = await newCafe();
  });
  afterAll(async () => {
    for (const id of made) await db.delete(s.cafes).where(eq(s.cafes.id, id));
    await client.end();
  });

  it("keeps a Choice's id when the item is edited, so Carts holding it survive", async () => {
    const id = await addPackage(db, cafeId, wrap);
    const [falafel, tuna] = await choicesOf(id);

    await savePackage(db, cafeId, id, {
      ...wrap,
      priceCents: 1_400,
      allergens: "Gluten",
      choices: [
        { name: "Chicken", priceDeltaCents: 100 },
        { name: "Falafel", priceDeltaCents: 50 },
      ],
    });

    const after = await choicesOf(id);
    expect(after.map((c) => [c.name, c.priceDeltaCents])).toEqual([["Chicken", 100], ["Falafel", 50]]);
    expect(after[1].id).toBe(falafel.id);
    expect(after.some((c) => c.id === tuna.id)).toBe(false);
    expect(await one(id)).toMatchObject({ priceCents: 1_400, allergens: "Gluten" });
  });

  it("does not touch another cafe's item or its Choices", async () => {
    const id = await addPackage(db, cafeId, wrap);
    const other = await newCafe();

    expect(await savePackage(db, other, id, { ...wrap, name: "Mine now", choices: [] })).toBe(false);
    await recordServes(db, other, new Map([[id, 9]]));

    expect(await one(id)).toMatchObject({ name: "Wrap", serves: null });
    expect(await choicesOf(id)).toHaveLength(2);
  });

  it("applies every move when two arrive at once", async () => {
    const ids = [];
    for (const name of ["A", "B", "C"]) ids.push(await addPackage(db, cafeId, { ...wrap, name }));

    await Promise.all([movePackage(db, cafeId, ids[2], "up"), movePackage(db, cafeId, ids[2], "up")]);

    const rows = await db
      .select({ name: s.packages.name })
      .from(s.packages)
      .where(eq(s.packages.cafeId, cafeId))
      .orderBy(asc(s.packages.sortOrder));
    expect(rows.map((r) => r.name)).toEqual(["C", "A", "B"]);
  });

  it("records serves only where none is recorded", async () => {
    const blank = await addPackage(db, cafeId, wrap);
    const known = await addPackage(db, cafeId, { ...wrap, serves: 7 });

    await recordServes(db, cafeId, new Map([[blank, 10], [known, 99]]));

    expect((await one(blank)).serves).toBe(10);
    expect((await one(known)).serves).toBe(7);
  });
});
