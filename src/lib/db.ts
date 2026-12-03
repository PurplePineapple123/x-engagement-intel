import "server-only";
import { SCHEMA } from "./schema";

/**
 * Minimal Postgres access layer.
 * - DATABASE_URL set (Vercel / Neon / Supabase): postgres.js over the network.
 * - DATABASE_URL unset (local dev, tests): PGlite, an in-process Postgres stored in PGLITE_DIR.
 * Both speak the same SQL, so one schema and one set of queries serve both.
 */
export interface Queryable {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
}

interface Driver extends Queryable {
  transaction<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
}

declare global {
  var __driver: Promise<Driver> | undefined;
}

async function createDriver(): Promise<Driver> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { default: postgres } = await import("postgres");
    // prepare:false keeps this compatible with transaction-mode poolers (Supabase/Neon pooled URLs).
    const sql = postgres(url, { max: 3, prepare: false, idle_timeout: 20 });
    const wrap = (s: typeof sql): Queryable => ({
      query: async <T,>(text: string, params: unknown[] = []) => (await s.unsafe(text, params as never[])) as unknown as T[],
    });
    const d: Driver = {
      ...wrap(sql),
      transaction: <T,>(fn: (q: Queryable) => Promise<T>) => sql.begin((t) => fn(wrap(t as unknown as typeof sql))) as unknown as Promise<T>,
    };
    // Serialise schema creation across concurrent cold starts.
    await sql.begin(async (t) => {
      await t.unsafe("SELECT pg_advisory_xact_lock(727274)");
      await t.unsafe(SCHEMA);
    });
    return d;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = new PGlite(process.env.PGLITE_DIR ?? "./data/pglite");
  type PG = InstanceType<typeof PGlite>;
  const wrap = (s: Pick<PG, "query">): Queryable => ({
    query: async <T,>(text: string, params: unknown[] = []) => (await s.query<T>(text, params)).rows,
  });
  await pg.exec(SCHEMA);
  return { ...wrap(pg), transaction: (fn) => pg.transaction((t) => fn(wrap(t))) };
}

function driver() {
  globalThis.__driver ??= createDriver().catch((e) => {
    globalThis.__driver = undefined;
    throw e;
  });
  return globalThis.__driver;
}

export async function q<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await driver()).query<T>(text, params);
}

export async function one<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T | undefined> {
  return (await q<T>(text, params))[0];
}

export async function tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
  return (await driver()).transaction(fn);
}
