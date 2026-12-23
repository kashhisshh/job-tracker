import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { createSession, signInWithGoogle } from '@/lib/auth';
import { isDemoEmail } from '@/lib/demo';
import { exchangeCodeForIdToken, googleConfigured, loginRedirectUri, verifyIdToken } from '@/lib/google';

const STATE_COOKIE = 'google_login_state';

/**
 * Google sign-in callback.
 *
 * The code is exchanged server-side, the resulting ID token is verified against
 * Google's keys and our own client ID, and only then is a session created. The
 * demo address is refused here: it is the one account that signs in with a
 * password, and it must never be reachable through Google.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const store = await cookies();
  const cookie = store.get(STATE_COOKIE)?.value ?? '';
  store.delete(STATE_COOKIE);
  const [expectedState, expectedNonce] = cookie.split('.');

  if (!googleConfigured()) return NextResponse.redirect(new URL('/login?google=not-configured', url.origin));

  const error = url.searchParams.get('error');
  if (error) return NextResponse.redirect(new URL('/login?google=cancelled', url.origin));

  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!code || !state || !expectedState || !expectedNonce || state !== expectedState) {
    return NextResponse.redirect(new URL('/login?google=state-mismatch', url.origin));
  }

  const idToken = await exchangeCodeForIdToken(code, loginRedirectUri(request));
  if (!idToken) return NextResponse.redirect(new URL('/login?google=failed', url.origin));

  const identity = await verifyIdToken(idToken, { nonce: expectedNonce });
  if (!identity) return NextResponse.redirect(new URL('/login?google=unverified', url.origin));

  // The shared demo account is password-only, by design.
  if (isDemoEmail(identity.email)) return NextResponse.redirect(new URL('/login?google=demo-account', url.origin));

  const result = await signInWithGoogle(identity);
  if (result.status === 'demo') return NextResponse.redirect(new URL('/login?google=demo-account', url.origin));
  if (result.status === 'email_taken') {
    // Never attach a Google sign-in to an account on the strength of the
    // address alone: that account has to be signed into first, then linked.
    return NextResponse.redirect(new URL('/login?google=account-exists', url.origin));
  }

  await createSession(result.user.id, request.headers.get('user-agent'));
  return NextResponse.redirect(new URL('/board', url.origin));
}
