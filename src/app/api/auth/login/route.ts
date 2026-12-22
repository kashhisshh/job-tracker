import { createSession, findUserByEmail, verifyPassword } from '@/lib/auth';
import { fail, json, originAllowed, readJson } from '@/lib/api';

export async function POST(request: Request) {
  if (!originAllowed(request)) return fail('Bad origin', 403);
  const body = await readJson(request);
  if (!body) return fail('Invalid JSON body');

  const email = typeof body.email === 'string' ? body.email.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email || !password) return fail('Email and password are required');

  const user = await findUserByEmail(email);
  // Same message either way so the form cannot be used to enumerate accounts.
  if (!user || !verifyPassword(password, user.password_hash)) return fail('Wrong email or password', 401);

  await createSession(user.id, request.headers.get('user-agent'));
  return json({ user: { id: user.id, email: user.email, name: user.name } });
}
