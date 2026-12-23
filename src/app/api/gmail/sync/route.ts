import { randomUUID } from 'node:crypto';
import { apiUser, fail, json, originAllowed } from '@/lib/api';
import { query, queryOne } from '@/lib/db';
import { gmailConfigured, getMessage, listMessageIds, refreshAccessToken } from '@/lib/gmail';
import { parseEmail } from '@/lib/parser';
import { aiConfigured, aiQuota, classifyWithAI, recordAiUsage } from '@/lib/ai';
import { DEMO_GMAIL_MESSAGE, isDemoUser } from '@/lib/demo';

/**
 * Pull recent application mail, parse each message, and queue the ones that
 * look like they belong to the job search as import drafts.
 */
export async function POST(request: Request) {
  // ?dryRun=1 (or {"dryRun":true}) scans and reports what it would queue and
  // writes nothing. This is what a first sync runs, so the user sees the list
  // of mails before any card exists.
  const url = new URL(request.url);
  let dryRun = url.searchParams.get('dryRun') === '1';
  if (!dryRun) {
    try {
      const body = await request.clone().json();
      dryRun = body?.dryRun === true;
    } catch {
      dryRun = false;
    }
  }

  if (!originAllowed(request)) return fail('Bad origin', 403);
  const user = await apiUser();
  if (!user) return fail('Not signed in', 401);
  if (!gmailConfigured()) return fail('Gmail import is not configured on this deployment', 503);
  // Before the mode check: the demo account reaches the sync route in no mode,
  // dry run included. A dry run is not a privacy boundary.
  if (isDemoUser(user)) return fail(DEMO_GMAIL_MESSAGE, 403);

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
      `update oauth_accounts
          set access_token = $2,
              refresh_token = coalesce($3, refresh_token),
              expires_at = $4
        where user_id = $1 and provider = 'gmail'`,
      [
        user.id,
        accessToken,
        refreshed.refresh_token ?? null,
        new Date(Date.now() + refreshed.expires_in * 1000).toISOString(),
      ],
    );
  }

  const ids = await listMessageIds(accessToken, 25);
  let scanned = 0;
  let queued = 0;
  let skipped = 0;
  const matches: { subject: string | null; from: string | null; receivedAt: string | null; stage: string; company: string | null; role: string | null; confidence: number; wouldQueue: boolean }[] = [];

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
    // A message with no recognisable template and no company is almost always
    // unrelated mail; the model is not asked about it either.
    if (parsed.template === 'generic' && !parsed.company && !parsed.needsReview) continue;

    // Same rule as the paste path: when the parser is unsure and a key is
    // configured, ask the model once, inside the per-user hourly quota.
    let usedAi = false;
    if (aiConfigured() && parsed.needsReview) {
      const quota = await aiQuota(user.id);
      if (quota.allowed) {
        const classified = await classifyWithAI({ text: message.text, subject: message.subject, from: message.from });
        if (classified) {
          await recordAiUsage(user.id, 'classify', classified.inputTokens, classified.outputTokens);
          const ai = classified.result;
          parsed.company = parsed.company ?? ai.company;
          parsed.role = parsed.role ?? ai.role;
          if (ai.confidence >= 0.6 && ai.stage) parsed.stage = ai.stage;
          parsed.appliedOn = ai.appliedOn ?? parsed.appliedOn;
          parsed.confidence = Math.max(parsed.confidence, ai.confidence);
          parsed.signals.push(`ai:${ai.confidence}`);
          parsed.needsReview = parsed.confidence < 0.7 || !parsed.company || !parsed.role;
          usedAi = true;
        }
      }
    }

    matches.push({
      subject: message.subject,
      from: message.from,
      receivedAt: message.receivedAt,
      stage: parsed.stage,
      company: parsed.company,
      role: parsed.role,
      confidence: parsed.confidence,
      wouldQueue: true,
    });

    if (dryRun) {
      queued += 1;
      continue;
    }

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
        JSON.stringify({ ...parsed, gmailMessageId: id, usedAi }),
      ],
    );
    queued += 1;
  }

  return json({ dryRun, scanned, queued, skipped, matches });
}
