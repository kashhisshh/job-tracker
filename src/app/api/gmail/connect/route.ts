import { randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { apiUser, fail } from '@/lib/api';
import { gmailAuthUrl, gmailConfigured } from '@/lib/gmail';
import { DEMO_GMAIL_MESSAGE, isDemoUser } from '@/lib/demo';

export async function GET() {
  const user = await apiUser();
  if (!user) return fail('Not signed in', 401);
  if (!gmailConfigured()) return fail('Gmail import is not configured on this deployment', 503);
  // The shared demo login is public, so it never reaches a real mailbox.
  if (isDemoUser(user)) return fail(DEMO_GMAIL_MESSAGE, 403);

  const state = randomBytes(16).toString('base64url');
  const store = await cookies();
  // Bound to the account that started the flow: a callback started as one user
  // cannot be completed by another, even in the same browser.
  store.set('gmail_state', `${state}.${user.id}`, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 600 });
  return NextResponse.redirect(gmailAuthUrl(state));
}
