import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

/**
 * Postgres connection, optional by design.
 *
 * The app must stay fully usable with no database: the sample run renders from
 * memory and the honest-placeholder pages explain what isn't persisted. So this
 * returns `null` rather than throwing when DATABASE_URL is unset — callers
 * branch on that and degrade explicitly instead of crashing a page render.
 */

export type Db = PostgresJsDatabase<typeof schema>;

let cached: Db | null | undefined;
let client: ReturnType<typeof postgres> | null = null;

export function getDb(): Db | null {
  if (cached !== undefined) return cached;

  const url = process.env.DATABASE_URL;
  if (!url) {
    cached = null;
    return null;
  }

  // Serverless: one connection per invocation, short idle timeout. A pool would
  // exhaust Postgres connections across concurrent lambdas.
  client = postgres(url, {
    max: 1,
    idle_timeout: 20,
    connect_timeout: 10,
    prepare: false, // required for transaction-mode poolers (Supabase :6543)
  });

  cached = drizzle(client, { schema });
  return cached;
}

export function isDbConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

/** Verify the connection actually works — used by pre-flight and status pages. */
export async function dbHealth(): Promise<{ ok: boolean; reason?: string }> {
  const db = getDb();
  if (!db) return { ok: false, reason: "DATABASE_URL 未配置, 运行结果不会持久化" };
  try {
    await db.execute("select 1");
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e) };
  }
}

/** Test seam. */
export function __setDbForTests(db: Db | null): void {
  cached = db;
}
