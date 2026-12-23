import type { Pool } from 'pg';

/**
 * One query interface, two drivers.
 *
 * - DATABASE_URL set  -> node-postgres pool (production: Neon, Supabase, RDS, local Postgres)
 * - DATABASE_URL unset -> PGlite, Postgres compiled to WASM, persisted in .data/pglite
 *
 * Both speak the same SQL and the same $1 placeholders, so every migration and
 * query in this repo is identical on either driver. PGlite exists so the app can
 * be cloned and run with `npm run dev` and nothing installed.
 */

type Driver = 'pg' | 'pglite';

interface DbState {
  driver: Driver;
  pool?: Pool;
  pglite?: { query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };
}

const globalCache = globalThis as unknown as { __jobTrackerDb?: Promise<DbState> };

async function init(): Promise<DbState> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const pgModule = (await import('pg')) as unknown as {
      Pool?: typeof Pool;
      default?: { Pool?: typeof Pool };
    };
    const PgPool = pgModule.Pool ?? pgModule.default?.Pool;
    if (!PgPool) throw new Error('pg: Pool export not found');
    const needsSsl = /sslmode=(require|verify-ca|verify-full)/.test(url) || /neon\.tech|supabase\.co/.test(url);
    const pool = new PgPool({
      connectionString: url,
      max: Number(process.env.PGPOOL_MAX ?? 5),
      ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
    });
    return { driver: 'pg', pool };
  }

  const { PGlite } = await import('@electric-sql/pglite');
  const { mkdir } = await import('node:fs/promises');
  const { dirname, resolve } = await import('node:path');
  const dir = process.env.PGLITE_DIR ?? '.data/pglite';
  await mkdir(dirname(resolve(dir)), { recursive: true });
  const pglite = new PGlite(dir);
  await pglite.waitReady;
  return { driver: 'pglite', pglite };
}

async function state(): Promise<DbState> {
  if (!globalCache.__jobTrackerDb) globalCache.__jobTrackerDb = init();
  return globalCache.__jobTrackerDb;
}

export async function query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const db = await state();
  if (db.driver === 'pg') {
    const result = await db.pool!.query(sql, params as unknown[]);
    return result.rows as T[];
  }
  const result = await db.pglite!.query(sql, params);
  return result.rows as T[];
}

export async function queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
  const rows = await query<T>(sql, params);
  return rows[0] ?? null;
}

/**
 * Serialised transaction. PGlite has a single connection, so the whole
 * transaction is queued behind a promise chain to keep statements from
 * interleaving; node-postgres takes a dedicated client from the pool.
 */
let pgliteChain: Promise<unknown> = Promise.resolve();

export async function withTransaction<T>(fn: (q: typeof query) => Promise<T>): Promise<T> {
  const db = await state();

  if (db.driver === 'pg') {
    const client = await db.pool!.connect();
    try {
      await client.query('begin');
      const bound = (async (sql: string, params: unknown[] = []) => {
        const result = await client.query(sql, params as unknown[]);
        return result.rows;
      }) as typeof query;
      const out = await fn(bound);
      await client.query('commit');
      return out;
    } catch (error) {
      await client.query('rollback').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  const run = pgliteChain.then(async () => {
    await db.pglite!.query('begin');
    try {
      const out = await fn(query);
      await db.pglite!.query('commit');
      return out;
    } catch (error) {
      await db.pglite!.query('rollback').catch(() => undefined);
      throw error;
    }
  });
  pgliteChain = run.catch(() => undefined);
  return run as Promise<T>;
}
