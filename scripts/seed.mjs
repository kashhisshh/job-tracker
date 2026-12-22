#!/usr/bin/env node
/**
 * Seeds a demo account with a realistic application history so the board is not
 * empty on first open.
 *
 *   npm run db:seed                                  demo@jobtracker.local / demo1234
 *   npm run db:seed -- --email you@example.com --password secret123 --name "Your Name"
 *   npm run db:seed -- --reset                       wipe that account's applications first
 *   npm run db:seed -- --data db/seed-data.local.json  use a private dataset instead
 *
 * db/seed-data.json holds synthetic applications written for the demo: invented
 * companies, roles and dates, nothing taken from a real person's job search.
 * A private dataset can live in db/seed-data.local.json, which is gitignored.
 */
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { connect, loadEnv } from './db.mjs';

await loadEnv();

const args = process.argv.slice(2);
const flag = (name, fallback = null) => {
  const withEquals = args.find((argument) => argument.startsWith(`--${name}=`));
  if (withEquals) return withEquals.slice(name.length + 3);
  const index = args.indexOf(`--${name}`);
  if (index !== -1 && args[index + 1] && !args[index + 1].startsWith('--')) return args[index + 1];
  return fallback;
};

const email = flag('email', 'demo@jobtracker.local');
const password = flag('password', 'demo1234');
const name = flag('name', 'Demo account');
const reset = args.includes('--reset');
const dataFile = flag('data', 'db/seed-data.json');

function hashPassword(value) {
  const salt = randomBytes(16);
  const hash = scryptSync(value, salt, 64, { N: 16384, r: 8, p: 1 });
  return ['scrypt', 16384, 8, 1, salt.toString('base64'), hash.toString('base64')].join('$');
}

const db = await connect();
console.log(`database: ${db.driver}`);

let user = (await db.query('select id, email, name from users where lower(email) = lower($1)', [email]))[0];
if (!user) {
  const id = randomUUID();
  await db.query('insert into users (id, email, name, password_hash) values ($1, $2, $3, $4)', [
    id,
    email,
    name,
    hashPassword(password),
  ]);
  user = { id, email, name };
  console.log(`created user ${email} (password: ${password})`);
} else {
  console.log(`using existing user ${user.email}`);
}

const label = `applications:${user.id}`;
const already = (await db.query('select id from seed_runs where label = $1', [label]))[0];
if (already && !reset) {
  console.log('seed already applied for this account; pass --reset to redo it');
  await db.close();
  process.exit(0);
}

if (reset) {
  await db.query('delete from applications where user_id = $1', [user.id]);
  await db.query('delete from imported_emails where user_id = $1', [user.id]);
  await db.query('delete from seed_runs where label = $1', [label]);
  console.log('cleared existing applications');
}

const rows = JSON.parse(await readFile(path.resolve(dataFile), 'utf8'));
const today = new Date().toISOString().slice(0, 10);

for (const row of rows) {
  const id = randomUUID();
  const appliedAt = `${row.appliedOn}T09:30:00Z`;
  const lastActivity = row.stage === 'applied' ? row.appliedOn : row.lastActivityOn ?? row.appliedOn;
  await db.query(
    `insert into applications
       (id, user_id, company, role, stage, source, applied_on, last_activity_on, job_url, notes, created_at, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, null, $9, $10, $10)`,
    [id, user.id, row.company, row.role, row.stage, row.source, row.appliedOn, lastActivity, row.notes || null, appliedAt],
  );
  await db.query(
    `insert into application_events (id, application_id, user_id, kind, to_stage, note, created_at)
     values ($1, $2, $3, 'created', 'applied', $4, $5)`,
    [randomUUID(), id, user.id, `Applied through ${row.source}`, appliedAt],
  );
  if (row.stage !== 'applied') {
    await db.query(
      `insert into application_events (id, application_id, user_id, kind, from_stage, to_stage, created_at)
       values ($1, $2, $3, 'stage_change', 'applied', $4, $5)`,
      [randomUUID(), id, user.id, row.stage, `${lastActivity}T11:00:00Z`],
    );
  }
}

await db.query('insert into seed_runs (id, label) values ($1, $2)', [randomUUID(), label]);
console.log(`seeded ${rows.length} applications for ${user.email} (today is ${today})`);
await db.close();
