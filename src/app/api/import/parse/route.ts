import { randomUUID } from 'node:crypto';
import { apiUser, fail, json, originAllowed, readJson } from '@/lib/api';
import { query } from '@/lib/db';
import { parseEmail, type ParseResult } from '@/lib/parser';
import { aiConfigured, aiQuota, classifyWithAI, recordAiUsage } from '@/lib/ai';

/**
 * Parse a pasted email into a draft application. Nothing is written to the
 * board here: the row lands in imported_emails so the user confirms it first.
 */
export async function POST(request: Request) {
  if (!originAllowed(request)) return fail('Bad origin', 403);
  const user = await apiUser();
  if (!user) return fail('Not signed in', 401);

  const body = await readJson(request);
  if (!body) return fail('Invalid JSON body');

  const text = typeof body.text === 'string' ? body.text.trim() : '';
  const subject = typeof body.subject === 'string' ? body.subject.trim().slice(0, 300) : null;
  const from = typeof body.from === 'string' ? body.from.trim().slice(0, 200) : null;
  const receivedAt = typeof body.receivedAt === 'string' ? body.receivedAt : null;

  if (text.length < 15) return fail('Paste a bit more of the email so it can be read');
  if (text.length > 20000) return fail('That is longer than an email; paste just the message');

  const result: ParseResult = parseEmail({ text, subject, from, receivedAt });
  let parser: 'deterministic' | 'ai' = 'deterministic';
  let usedAi = false;

  // The model only gets involved when the deterministic pass is unsure.
  if (result.needsReview && aiConfigured()) {
    const quota = await aiQuota(user.id);
    if (quota.allowed) {
      const classified = await classifyWithAI({ text, subject, from });
      if (classified) {
        usedAi = true;
        parser = 'ai';
        await recordAiUsage(user.id, 'classify', classified.inputTokens, classified.outputTokens);
        const ai = classified.result;
        result.company = result.company ?? ai.company;
        result.role = result.role ?? ai.role;
        result.stage = ai.confidence >= 0.6 && ai.stage ? ai.stage : result.stage;
        result.appliedOn = ai.appliedOn ?? result.appliedOn;
        result.confidence = Math.max(result.confidence, ai.confidence);
        result.signals.push(`ai:${ai.confidence}`);
        result.needsReview = result.confidence < 0.7 || !result.company || !result.role;
      }
    }
  }

  const importId = randomUUID();
  const status = result.needsReview ? 'needs_review' : 'parsed';
  await query(
    `insert into imported_emails (id, user_id, subject, from_address, raw_text, parser, confidence, status, extracted)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
    [importId, user.id, subject, from, text.slice(0, 20000), parser, result.confidence, status, JSON.stringify(result)],
  );

  return json({
    importId,
    status,
    parser,
    usedAi,
    stage: result.stage,
    company: result.company,
    role: result.role,
    appliedOn: result.appliedOn,
    confidence: result.confidence,
    signals: result.signals,
    template: result.template,
  });
}
