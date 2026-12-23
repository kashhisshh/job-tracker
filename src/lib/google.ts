import { createRemoteJWKSet, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from 'jose';

/**
 * Google sign-in, server side only.
 *
 * The browser only ever receives an authorisation code; the code is exchanged
 * on the server and what comes back is an ID token. Verification is done with
 * jose, the standard OpenID Connect path: Google's published keys are fetched
 * and cached by the library, and the signature, issuer, audience and expiry are
 * all checked there before any claim is read.
 *
 * Sign-in asks for identity only (openid, email, profile). The Gmail read scope
 * belongs to the separate connect step and is never part of this request.
 */

const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const JWKS_URI = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
const SIGN_IN_SCOPE = 'openid email profile';

let remoteKeys: JWTVerifyGetKey | null = null;

function googleKeys(): JWTVerifyGetKey {
  if (!remoteKeys) {
    remoteKeys = createRemoteJWKSet(new URL(JWKS_URI), {
      cooldownDuration: 30_000,
      cacheMaxAge: 60 * 60 * 1000,
    });
  }
  return remoteKeys;
}

export function googleConfigured(): boolean {
  return Boolean(process.env.GMAIL_CLIENT_ID && process.env.GMAIL_CLIENT_SECRET);
}

/**
 * The redirect URI Google is given for sign-in. A dedicated one, so the Gmail
 * connect flow keeps its own path and the two can never be confused.
 */
export function loginRedirectUri(request: Request): string {
  const configured = process.env.GOOGLE_LOGIN_REDIRECT_URI;
  if (configured) return configured;
  const origin = process.env.APP_ORIGIN ?? new URL(request.url).origin;
  return `${origin.replace(/\/$/, '')}/api/auth/google/callback`;
}

export function googleAuthUrl(state: string, nonce: string, redirectUri: string): string {
  const params = new URLSearchParams({
    client_id: process.env.GMAIL_CLIENT_ID ?? '',
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SIGN_IN_SCOPE,
    state,
    nonce,
    prompt: 'select_account',
  });
  return `${AUTH_ENDPOINT}?${params.toString()}`;
}

export async function exchangeCodeForIdToken(code: string, redirectUri: string): Promise<string | null> {
  const response = await fetch(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: process.env.GMAIL_CLIENT_ID ?? '',
      client_secret: process.env.GMAIL_CLIENT_SECRET ?? '',
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });
  if (!response.ok) {
    console.warn('[google] token exchange failed', response.status);
    return null;
  }
  const payload = (await response.json()) as { id_token?: string };
  return payload.id_token ?? null;
}

export interface GoogleIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
}

/**
 * Verify an ID token and return the identity it asserts, or null.
 *
 * jose checks the signature against Google's keys, the issuer, the audience
 * against our own client ID, and the expiry and issued-at times. On top of that
 * this checks the nonce we sent, and refuses anything without an email that
 * Google marks as verified.
 */
export async function verifyIdToken(
  idToken: string,
  options: { clientId?: string; nonce?: string; keys?: JWTVerifyGetKey } = {},
): Promise<GoogleIdentity | null> {
  const clientId = options.clientId ?? process.env.GMAIL_CLIENT_ID ?? '';
  if (!clientId) return null;

  let payload: JWTPayload;
  try {
    const verified = await jwtVerify(idToken, options.keys ?? googleKeys(), {
      issuer: ISSUERS,
      audience: clientId,
      algorithms: ['RS256'],
      clockTolerance: 60,
    });
    payload = verified.payload;
  } catch (error) {
    console.warn('[google] id token rejected', error instanceof Error ? error.message : String(error));
    return null;
  }

  if (options.nonce) {
    if (typeof payload.nonce !== 'string' || payload.nonce !== options.nonce) return null;
  }

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const emailVerified = payload.email_verified === true || payload.email_verified === 'true';
  const sub = typeof payload.sub === 'string' ? payload.sub : '';
  if (!email || !emailVerified || !sub) return null;

  const name = typeof payload.name === 'string' ? payload.name.slice(0, 80) : null;
  return { sub, email, emailVerified, name };
}
