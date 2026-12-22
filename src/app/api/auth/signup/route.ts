import { createSession, createUser, findUserByEmail } from '@/lib/auth';
import { fail, json, originAllowed, readJson } from '@/lib/api';
import { isEmail } from '@/lib/validation';

export async function POST(request: Request) {
  if (!originAllowed(request)) return fail('Bad origin', 403);
  const body = await readJson(request);
  if (!body) return fail('Invalid JSON body');

  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
  const email = typeof body.email === 'string' ? body.email.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (name.length < 2) return fail('Enter your name');
  if (!isEmail(email)) return fail('Enter a valid email address');
  if (password.length < 8) return fail('Password must be at least 8 characters');
  if (password.length > 200) return fail('Password is too long');

  if (await findUserByEmail(email)) return fail('An account with that email already exists', 409);

  const user = await createUser(name, email, password);
  await createSession(user.id, request.headers.get('user-agent'));
  return json({ user }, 201);
}
