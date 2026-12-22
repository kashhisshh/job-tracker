import { randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { apiUser, fail } from '@/lib/api';
import { gmailAuthUrl, gmailConfigured } from '@/lib/gmail';

export async function GET() {
  const user = await apiUser();
  if (!user) return fail('Not signed in', 401);
  if (!gmailConfigured()) return fail('Gmail import is not configured on this deployment', 503);

  const state = randomBytes(16).toString('base64url');
  const store = await cookies();
  store.set('gmail_state', state, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 600 });
  return NextResponse.redirect(gmailAuthUrl(state));
}
