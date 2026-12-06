import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { cafes } from "@/db/schema";

/**
 * The cafe this request is for.
 *
 * One cafe is live, but which one is data rather than code: CAFE_SLUG picks it
 * if set, otherwise the earliest row. Adding a second cafe means resolving this
 * from the host or path instead, and nothing else moves. See ADR 0001.
 */
export async function getCurrentCafe() {
  const db = getDb();
  const slug = process.env.CAFE_SLUG;

  const [cafe] = slug
    ? await db.select().from(cafes).where(eq(cafes.slug, slug)).limit(1)
    : await db.select().from(cafes).orderBy(asc(cafes.createdAt)).limit(1);

  if (!cafe) {
    throw new Error(
      "No cafe found. Run `npm run db:seed` to create one, or set CAFE_SLUG.",
    );
  }
  return cafe;
}

export type Cafe = Awaited<ReturnType<typeof getCurrentCafe>>;
