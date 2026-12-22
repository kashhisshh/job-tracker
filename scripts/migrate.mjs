#!/usr/bin/env node
// Applies every .sql file in db/migrations in filename order, once each.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { connect, loadEnv } from './db.mjs';

await loadEnv();
const db = await connect();
console.log(`database: ${db.driver}`);

await db.query(`create table if not exists schema_migrations (
  name text primary key,
  applied_at timestamptz not null default now()
)`);

const applied = new Set((await db.query('select name from schema_migrations')).map((row) => row.name));
const dir = path.join(process.cwd(), 'db', 'migrations');
const files = (await readdir(dir)).filter((file) => file.endsWith('.sql')).sort();

let count = 0;
for (const file of files) {
  if (applied.has(file)) {
    console.log(`skip   ${file}`);
    continue;
  }
  const sql = await readFile(path.join(dir, file), 'utf8');
  await db.query('begin');
  try {
    await db.exec(sql);
    await db.query('insert into schema_migrations (name) values ($1)', [file]);
    await db.query('commit');
    console.log(`apply  ${file}`);
    count += 1;
  } catch (error) {
    await db.query('rollback');
    console.error(`failed ${file}:`, error.message);
    process.exitCode = 1;
    break;
  }
}

console.log(count === 0 ? 'nothing to migrate' : `applied ${count} migration(s)`);
await db.close();
