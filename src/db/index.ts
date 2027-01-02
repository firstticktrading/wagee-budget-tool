import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type Db = PostgresJsDatabase<typeof schema>;

/**
 * One pool for the whole process, kept on globalThis so that hot reloads in
 * development reuse it too. Every caller must share it: a pool per call leaves
 * its connections open behind it until Postgres refuses new ones.
 */
const cache = globalThis as unknown as { __db?: Db };

/**
 * Lazily opened so that a build, or any page that never touches the database,
 * does not need DATABASE_URL to be present.
 */
export function getDb(): Db {
  if (cache.__db) return cache.__db;

  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL is not set. Copy .env.example to .env and fill it in.",
    );
  }

  // Idle connections are given back, so a quiet server does not hold any.
  cache.__db = drizzle(postgres(url, { max: 10, idle_timeout: 20 }), { schema });
  return cache.__db;
}

export { schema };
