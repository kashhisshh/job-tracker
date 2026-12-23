import { randomUUID } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { apiUser } from '@/lib/api';
import { query } from '@/lib/db';
import { exchangeCode, gmailConfigured } from '@/lib/gmail';
import { isDemoUser } from '@/lib/demo';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const user = await apiUser();
  if (!user) return NextResponse.redirect(new URL('/login', url.origin));
  if (!gmailConfigured()) return NextResponse.redirect(new URL('/import?gmail=not-configured', url.origin));
  if (isDemoUser(user)) return NextResponse.redirect(new URL('/import?gmail=demo-account', url.origin));

  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const store = await cookies();
  const expected = store.get('gmail_state')?.value;
  store.delete('gmail_state');

  // expected is "<state>.<userId>" from the account that started the flow.
  if (!code || !state || !expected || expected !== `${state}.${user.id}`) {
    return NextResponse.redirect(new URL('/import?gmail=state-mismatch', url.origin));
  }

  const tokens = await exchangeCode(code);
  if (!tokens) return NextResponse.redirect(new URL('/import?gmail=failed', url.origin));

  const expiresAt = new Date(Date.now() + tokens.expires_in * 1000).toISOString();
  await query(
    `insert into oauth_accounts (id, user_id, provider, access_token, refresh_token, expires_at)
     values ($1, $2, 'gmail', $3, $4, $5)
     on conflict (user_id, provider) do update
       set access_token = excluded.access_token,
           refresh_token = coalesce(excluded.refresh_token, oauth_accounts.refresh_token),
           expires_at = excluded.expires_at`,
    [randomUUID(), user.id, tokens.access_token, tokens.refresh_token ?? null, expiresAt],
  );

  return NextResponse.redirect(new URL('/import?gmail=connected', url.origin));
}
