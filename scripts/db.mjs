// Shared connection helper for the CLI scripts (migrate, seed).
// Mirrors src/lib/db.ts: DATABASE_URL -> node-postgres, otherwise PGlite.
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { existsSync } from 'node:fs';

export async function loadEnv() {
  for (const file of ['.env.local', '.env']) {
    if (!existsSync(file)) continue;
    const text = await readFile(file, 'utf8');
    for (const line of text.split('\n')) {
      const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (!match) continue;
      const [, key, rawValue] = match;
      if (process.env[key] !== undefined) continue;
      process.env[key] = rawValue.replace(/^["']|["']$/g, '');
    }
  }
}

export async function connect() {
  if (process.env.DATABASE_URL) {
    const pgModule = await import('pg');
    const Pool = pgModule.Pool ?? pgModule.default?.Pool;
    if (!Pool) throw new Error('pg: Pool export not found');
    const needsSsl = /sslmode=(require|verify-ca|verify-full)/.test(process.env.DATABASE_URL);
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: needsSsl ? { rejectUnauthorized: false } : undefined });
    return {
      driver: 'pg',
      query: async (sql, params = []) => (await pool.query(sql, params)).rows,
      // Multi-statement SQL (migrations) goes through the simple query protocol.
      exec: async (sql) => {
        await pool.query(sql);
      },
      close: () => pool.end(),
    };
  }
  const { PGlite } = await import('@electric-sql/pglite');
  const dir = process.env.PGLITE_DIR ?? '.data/pglite';
  await mkdir(path.dirname(path.resolve(dir)), { recursive: true });
  const pglite = new PGlite(dir);
  await pglite.waitReady;
  return {
    driver: 'pglite',
    query: async (sql, params = []) => (await pglite.query(sql, params)).rows,
    exec: async (sql) => {
      await pglite.exec(sql);
    },
    close: () => pglite.close(),
  };
}
