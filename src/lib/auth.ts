import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { query, queryOne } from './db';
import { isDemoEmail } from './demo';

export const SESSION_COOKIE = 'jt_session';
const SESSION_DAYS = 30;

export interface SessionUser {
  id: string;
  email: string;
  name: string;
}

interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
}

/* -------------------------------------------------------------------------- */
/* Passwords                                                                   */
/* -------------------------------------------------------------------------- */

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, KEY_LEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
  return ['scrypt', SCRYPT_N, SCRYPT_R, SCRYPT_P, salt.toString('base64'), hash.toString('base64')].join('$');
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, saltB64, hashB64] = parts;
  const salt = Buffer.from(saltB64, 'base64');
  const expected = Buffer.from(hashB64, 'base64');
  const actual = scryptSync(password, salt, expected.length, { N: Number(n), r: Number(r), p: Number(p) });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/* -------------------------------------------------------------------------- */
/* Sessions                                                                    */
/* -------------------------------------------------------------------------- */

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function createSession(userId: string, userAgent: string | null): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await query(
    `insert into sessions (id, user_id, token_hash, user_agent, expires_at) values ($1, $2, $3, $4, $5)`,
    [randomUUID(), userId, hashToken(token), userAgent?.slice(0, 300) ?? null, expiresAt.toISOString()],
  );
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const row = await queryOne<{ id: string; email: string; name: string; expires_at: string }>(
    `select u.id, u.email, u.name, s.expires_at
       from sessions s
       join users u on u.id = s.user_id
      where s.token_hash = $1`,
    [hashToken(token)],
  );
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await query('delete from sessions where token_hash = $1', [hashToken(token)]);
    return null;
  }
  return { id: row.id, email: row.email, name: row.name };
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  return user;
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) await query('delete from sessions where token_hash = $1', [hashToken(token)]);
  store.delete(SESSION_COOKIE);
}

/* -------------------------------------------------------------------------- */
/* Accounts                                                                    */
/* -------------------------------------------------------------------------- */

export async function findUserByEmail(email: string): Promise<UserRow | null> {
  return queryOne<UserRow>('select id, email, name, password_hash from users where lower(email) = lower($1)', [email]);
}

/**
 * Google sign-in, keyed on the subject Google issued for the account.
 *
 * The email is only ever a display value here. An account is matched by sub,
 * never by address: silently attaching a Google sign-in to whichever account
 * happens to hold a matching email would hand that account to whoever controls
 * the address. If an address is already taken by an account with no Google
 * subject, the sign-in is refused and the person has to sign into that account
 * and link Google from there.
 *
 * The demo account can never be reached this way.
 */
export type GoogleSignInResult =
  | { status: 'ok'; user: SessionUser }
  | { status: 'email_taken'; email: string }
  | { status: 'demo' };

export async function signInWithGoogle(identity: {
  sub: string;
  email: string;
  name: string | null;
}): Promise<GoogleSignInResult> {
  if (isDemoEmail(identity.email)) return { status: 'demo' };

  const bySub = await queryOne<{ id: string; email: string; name: string; auth_provider: string }>(
    'select id, email, name, auth_provider from users where google_sub = $1',
    [identity.sub],
  );
  if (bySub) {
    if (isDemoEmail(bySub.email)) return { status: 'demo' };
    return { status: 'ok', user: { id: bySub.id, email: bySub.email, name: bySub.name } };
  }

  const byEmail = await queryOne<{ id: string; email: string; name: string }>(
    'select id, email, name from users where lower(email) = lower($1)',
    [identity.email],
  );
  if (byEmail) return { status: 'email_taken', email: byEmail.email };

  const id = randomUUID();
  const name = (identity.name ?? identity.email.split('@')[0]).slice(0, 80);
  try {
    await query(
      `insert into users (id, email, name, password_hash, auth_provider, google_sub)
       values ($1, $2, $3, $4, 'google', $5)`,
      [id, identity.email, name, 'google-sso$no-password', identity.sub],
    );
  } catch {
    // Two sign-ins for the same new subject raced; take the row that won.
    const existing = await queryOne<{ id: string; email: string; name: string }>(
      'select id, email, name from users where google_sub = $1',
      [identity.sub],
    );
    if (existing) return { status: 'ok', user: existing };
    throw new Error('Could not create the account');
  }
  return { status: 'ok', user: { id, email: identity.email, name } };
}

/**
 * Links a Google subject to an account that is already signed in. This is the
 * only way an existing account gains a Google sign-in: the person proves the
 * account first, then proves the Google account.
 */
export async function linkGoogleToCurrentUser(userId: string, sub: string): Promise<boolean> {
  const rows = await query<{ id: string }>(
    'update users set google_sub = $2, auth_provider = $3 where id = $1 and google_sub is null returning id',
    [userId, sub, 'google'],
  );
  return rows.length > 0;
}
