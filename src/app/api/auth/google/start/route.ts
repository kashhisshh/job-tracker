import { randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { fail } from '@/lib/api';
import { googleAuthUrl, googleConfigured, loginRedirectUri } from '@/lib/google';

const STATE_COOKIE = 'google_login_state';

/**
 * Starts Google sign-in. The browser gets a state value in an httpOnly cookie
 * and is sent to Google with that same value; the callback will not accept a
 * response that does not carry it back.
 */
export async function GET(request: Request) {
  if (!googleConfigured()) return fail('Google sign-in is not configured on this deployment', 503);

  const state = randomBytes(24).toString('base64url');
  const nonce = randomBytes(24).toString('base64url');
  const store = await cookies();
  // One cookie carries both: the state that ties this browser to the response,
  // and the nonce the ID token has to repeat back.
  store.set(STATE_COOKIE, `${state}.${nonce}`, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 600,
  });

  return NextResponse.redirect(googleAuthUrl(state, nonce, loginRedirectUri(request)));
}
