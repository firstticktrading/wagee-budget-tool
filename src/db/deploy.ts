import "dotenv/config";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import * as schema from "./schema";
import { seed } from "./seed";

/**
 * Runs on every Vercel build, before `next build` (see `build` in
 * package.json), and by hand as `npm run db:deploy`. It applies any new migrations, then seeds the cafe if, and only
 * if, the database has no cafe yet. It never re-seeds, because the seed wipes
 * every cafe first.
 *
 * Neon's Vercel integration sets DATABASE_URL (pooled) and
 * DATABASE_URL_UNPOOLED (direct). Migrations prefer the direct one.
 */
async function main() {
  // `npm run build` on your own machine skips this. Vercel sets VERCEL=1.
  if (process.argv.includes("--only-on-vercel") && !process.env.VERCEL) return;

  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL is not set. On Vercel, connect a Neon database to this project " +
        "(Storage tab), then redeploy.",
    );
  }

  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const db = drizzle(sql, { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
    console.log("[deploy] Migrations are up to date.");

    const [{ count }] = await sql<{ count: number }[]>`select count(*)::int as count from cafes`;
    if (count === 0) {
      console.log("[deploy] No cafe yet, so seeding one.");
      await seed(db);
    } else {
      console.log("[deploy] A cafe already exists, so the seed was skipped.");
    }
  } finally {
    await sql.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
