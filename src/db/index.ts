import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import * as schema from "./schema";

export type Db = PostgresJsDatabase<typeof schema>;

/**
 * Lazily opened so that a build, or any page that never touches the database,
 * does not need DATABASE_URL to be present.
 */
const cache = globalThis as unknown as { __sql?: Sql; __db?: Db };

export function getDb(): Db {
  if (cache.__db) return cache.__db;

  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL is not set. Copy .env.example to .env.local and fill it in.",
    );
  }

  const sql = cache.__sql ?? postgres(url, { max: 10 });
  const db = drizzle(sql, { schema });

  // Reused across hot reloads in development so connections do not pile up.
  if (process.env.NODE_ENV !== "production") {
    cache.__sql = sql;
    cache.__db = db;
  }
  return db;
}

export { schema };
