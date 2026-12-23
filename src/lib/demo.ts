/**
 * The shared demo account.
 *
 * The demo login is published (it is in the README and on the landing page), so
 * it must never be able to reach a real mailbox. Everything Gmail-related is
 * gated on this server-side, not by hiding a button: the connect, callback and
 * sync routes all refuse it, in every mode including the dry run. A real user
 * signs up with their own email and connects there.
 */

export function demoEmails(): string[] {
  return (process.env.DEMO_EMAILS ?? 'demo@jobtracker.local')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

export function isDemoEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return demoEmails().includes(email.trim().toLowerCase());
}

export function isDemoUser(user: { email: string } | null | undefined): boolean {
  return Boolean(user && isDemoEmail(user.email));
}

export const DEMO_GMAIL_MESSAGE =
  'Gmail is off for the shared demo account. Create your own account on this site and connect your inbox there.';
