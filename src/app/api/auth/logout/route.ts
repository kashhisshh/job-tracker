import { destroySession } from '@/lib/auth';
import { json, originAllowed } from '@/lib/api';

export async function POST(request: Request) {
  if (!originAllowed(request)) return json({ error: 'Bad origin' }, 403);
  await destroySession();
  return json({ ok: true });
}
