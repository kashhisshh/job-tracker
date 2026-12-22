import { NextResponse } from 'next/server';
import { getCurrentUser, type SessionUser } from './auth';

export function json(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: { 'cache-control': 'no-store' } });
}

export function fail(message: string, status = 400, extra: Record<string, unknown> = {}): NextResponse {
  return json({ error: message, ...extra }, status);
}

/** Session user for an API route, or null. Never trust a user id from the client. */
export async function apiUser(): Promise<SessionUser | null> {
  return getCurrentUser();
}

export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
    return body as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Same-origin check for state-changing requests. Browsers always send Origin on
 * fetch/POST; a mismatch means another site is driving the session.
 */
export function originAllowed(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    const host = request.headers.get('host');
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
