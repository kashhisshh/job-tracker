import { randomUUID } from 'node:crypto';
import { apiUser, fail, json, originAllowed } from '@/lib/api';
import { query, queryOne } from '@/lib/db';
import { gmailConfigured, getMessage, listMessageIds, refreshAccessToken } from '@/lib/gmail';
import { parseEmail } from '@/lib/parser';

/**
 * Pull recent application mail, parse each message, and queue the ones that
 * look like they belong to the job search as import drafts.
 */
export async function POST(request: Request) {
  if (!originAllowed(request)) return fail('Bad origin', 403);
  const user = await apiUser();
  if (!user) return fail('Not signed in', 401);
  if (!gmailConfigured()) return fail('Gmail import is not configured on this deployment', 503);

  const account = await queryOne<{ access_token: string; refresh_token: string | null; expires_at: string | null }>(
    `select access_token, refresh_token, expires_at from oauth_accounts where user_id = $1 and provider = 'gmail'`,
    [user.id],
  );
  if (!account) return fail('Connect Gmail first', 409);

  let accessToken = account.access_token;
  if (account.expires_at && new Date(account.expires_at).getTime() < Date.now() + 60000 && account.refresh_token) {
    const refreshed = await refreshAccessToken(account.refresh_token);
    if (!refreshed) return fail('Gmail session expired, reconnect', 409);
    accessToken = refreshed.access_token;
    await query(
      `update oauth_accounts set access_token = $3, expires_at = $4 where user_id = $1 and provider = 'gmail'`,
      [user.id, 'gmail', accessToken, new Date(Date.now() + refreshed.expires_in * 1000).toISOString()],
    );
  }

  const ids = await listMessageIds(accessToken, 25);
  let scanned = 0;
  let queued = 0;
  let skipped = 0;

  for (const id of ids) {
    scanned += 1;
    const already = await queryOne<{ id: string }>(
      `select id from imported_emails where user_id = $1 and extracted->>'gmailMessageId' = $2`,
      [user.id, id],
    );
    if (already) {
      skipped += 1;
      continue;
    }

    const message = await getMessage(accessToken, id);
    if (!message) continue;

    const parsed = parseEmail({
      subject: message.subject,
      from: message.from,
      text: message.text,
      receivedAt: message.receivedAt,
    });
    if (parsed.template === 'generic' && !parsed.company) continue;

    await query(
      `insert into imported_emails (id, user_id, subject, from_address, raw_text, parser, confidence, status, extracted)
       values ($1, $2, $3, $4, $5, 'deterministic', $6, $7, $8::jsonb)`,
      [
        randomUUID(),
        user.id,
        message.subject,
        message.from,
        message.text,
        parsed.confidence,
        parsed.needsReview ? 'needs_review' : 'parsed',
        JSON.stringify({ ...parsed, gmailMessageId: id }),
      ],
    );
    queued += 1;
  }

  return json({ scanned, queued, skipped });
}
