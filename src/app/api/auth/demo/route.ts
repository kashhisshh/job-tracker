import { createSession, findUserByEmail, verifyPassword } from '@/lib/auth';
import { fail, json, originAllowed, readJson } from '@/lib/api';
import { isDemoEmail } from '@/lib/demo';

/**
 * The one password sign-in left: the shared demo account.
 *
 * Every other account is created and signed in through Google, so this route
 * refuses anything that is not a demo address before it looks at the password.
 */
export async function POST(request: Request) {
  if (!originAllowed(request)) return fail('Bad origin', 403);
  const body = await readJson(request);
  if (!body) return fail('Invalid JSON body');

  const email = typeof body.email === 'string' ? body.email.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email || !password) return fail('Email and password are required');

  if (!isDemoEmail(email)) {
    return fail('Password sign-in is only for the demo account. Use Continue with Google.', 403);
  }

  const user = await findUserByEmail(email);
  if (!user || !verifyPassword(password, user.password_hash)) return fail('Wrong email or password', 401);

  await createSession(user.id, request.headers.get('user-agent'));
  return json({ user: { id: user.id, email: user.email, name: user.name } });
}
