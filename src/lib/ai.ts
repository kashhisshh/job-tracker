import { randomUUID } from 'node:crypto';
import { query, queryOne } from './db';
import type { Application } from './applications';
import { isIsoDate, isStage, type Stage } from './validation';

/**
 * Optional AI layer. Server-only.
 *
 * Both features degrade to nothing when AI_API_KEY is unset: classification
 * falls back to the deterministic parser (and the user's own edit form), and
 * follow-up drafting falls back to a plain template built from the application
 * record. No model call is ever made from the browser, and no key reaches the
 * client bundle.
 */

export function aiConfigured(): boolean {
  return Boolean(process.env.AI_API_KEY);
}

export function aiModel(): string {
  return process.env.AI_MODEL ?? 'gpt-4o-mini';
}

export function aiHourlyLimit(): number {
  return Number(process.env.AI_HOURLY_LIMIT ?? 30);
}

export function followUpDays(): number {
  return Number(process.env.FOLLOWUP_DAYS ?? 7);
}

interface ChatResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
}

async function chat(messages: { role: 'system' | 'user'; content: string }[], maxTokens: number): Promise<ChatResult | null> {
  const key = process.env.AI_API_KEY;
  if (!key) return null;
  const baseUrl = (process.env.AI_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/$/, '');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: aiModel(),
        temperature: 0,
        max_tokens: maxTokens,
        response_format: { type: 'json_object' },
        messages,
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      console.warn('[ai] chat request failed', response.status, detail.slice(0, 300));
      return null;
    }
    const payload = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const text = payload.choices?.[0]?.message?.content;
    if (!text) return null;
    return {
      text,
      inputTokens: payload.usage?.prompt_tokens ?? 0,
      outputTokens: payload.usage?.completion_tokens ?? 0,
    };
  } catch (error) {
    console.warn('[ai] chat request threw', error instanceof Error ? error.message : String(error));
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function aiQuota(userId: string): Promise<{ allowed: boolean; used: number; limit: number }> {
  const limit = aiHourlyLimit();
  const row = await queryOne<{ count: string }>(
    `select count(*)::text as count from ai_usage where user_id = $1 and created_at > now() - interval '1 hour'`,
    [userId],
  );
  const used = Number(row?.count ?? 0);
  return { allowed: used < limit, used, limit };
}

export async function recordAiUsage(
  userId: string,
  feature: string,
  inputTokens: number,
  outputTokens: number,
): Promise<void> {
  await query(
    `insert into ai_usage (id, user_id, feature, model, input_tokens, output_tokens) values ($1, $2, $3, $4, $5, $6)`,
    [randomUUID(), userId, feature, aiModel(), inputTokens, outputTokens],
  );
}

/* -------------------------------------------------------------------------- */
/* 1. Classification fallback                                                  */
/* -------------------------------------------------------------------------- */

export interface AiClassification {
  company: string | null;
  role: string | null;
  stage: Stage | null;
  appliedOn: string | null;
  confidence: number;
}

const CLASSIFY_SYSTEM = `You extract structured facts from job-application emails.
Return ONLY a JSON object with keys: company (string or null), role (string or null),
stage (one of "applied","replied","interview","offer","rejected"), appliedOn (YYYY-MM-DD or null),
confidence (number 0 to 1).
Rules:
- Never invent a company or a role. If the email does not state it, return null.
- appliedOn is the date the application was sent, only if the email states one; otherwise null.
- confidence is your own certainty that the extraction is correct.`;

export async function classifyWithAI(input: {
  text: string;
  subject?: string | null;
  from?: string | null;
}): Promise<{ result: AiClassification; inputTokens: number; outputTokens: number } | null> {
  const clipped = input.text.slice(0, 6000);
  const prompt = [
    input.from ? `From: ${input.from}` : null,
    input.subject ? `Subject: ${input.subject}` : null,
    'Body:',
    clipped,
  ]
    .filter(Boolean)
    .join('\n');

  const response = await chat(
    [
      { role: 'system', content: CLASSIFY_SYSTEM },
      { role: 'user', content: prompt },
    ],
    300,
  );
  if (!response) return null;

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(response.text) as Record<string, unknown>;
  } catch {
    return null;
  }

  const company = typeof parsed.company === 'string' && parsed.company.trim() ? parsed.company.trim().slice(0, 90) : null;
  const role = typeof parsed.role === 'string' && parsed.role.trim() ? parsed.role.trim().slice(0, 90) : null;
  const stage = isStage(parsed.stage) ? parsed.stage : null;
  const appliedOn = isIsoDate(parsed.appliedOn) ? parsed.appliedOn : null;
  const rawConfidence = typeof parsed.confidence === 'number' ? parsed.confidence : 0;
  const confidence = Math.max(0, Math.min(1, Number(rawConfidence.toFixed(2))));

  // A model that returns nothing usable is not a result.
  if (!company && !role && !stage) return null;

  return {
    result: { company, role, stage, appliedOn, confidence },
    inputTokens: response.inputTokens,
    outputTokens: response.outputTokens,
  };
}

/* -------------------------------------------------------------------------- */
/* 2. Follow-up drafting                                                       */
/* -------------------------------------------------------------------------- */

const FOLLOWUP_SYSTEM = `You write short, polite follow-up messages for a job applicant.
Return ONLY a JSON object with a single key "message" (string).
Rules:
- 70 to 110 words, plain text, no subject line, no markdown, no placeholders like [Name].
- Reference the specific role and company, and the date the application was sent.
- Sound like a real person, not a template. No flattery, no "I hope this finds you well".
- Ask once, politely, whether there is any update on the process, and offer to share anything useful.`;

export async function draftFollowUpWithAI(
  application: Application,
  senderName: string,
): Promise<{ message: string; inputTokens: number; outputTokens: number } | null> {
  const prompt = [
    `Applicant name: ${senderName}`,
    `Company: ${application.company}`,
    `Role: ${application.role}`,
    `Stage: ${application.stage}`,
    `Applied on: ${application.applied_on}`,
    `Source: ${application.source}`,
    application.notes ? `Notes on this application: ${application.notes.slice(0, 800)}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const response = await chat(
    [
      { role: 'system', content: FOLLOWUP_SYSTEM },
      { role: 'user', content: prompt },
    ],
    400,
  );
  if (!response) return null;

  let message: string | null = null;
  try {
    const parsed = JSON.parse(response.text) as { message?: unknown };
    if (typeof parsed.message === 'string') message = parsed.message.trim();
  } catch {
    message = null;
  }
  if (!message) return null;

  return { message: message.slice(0, 1500), inputTokens: response.inputTokens, outputTokens: response.outputTokens };
}

/** Deterministic fallback so the button still works with AI switched off. */
export function templateFollowUp(application: Application, senderName: string): string {
  const applied = new Date(`${application.applied_on}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  return `Hi,

I applied for the ${application.role} role at ${application.company} on ${applied} and wanted to check whether there is any update on my application.

I am still very interested in the role and happy to share anything else that would help, such as work samples or details of a recent project.

Thanks for your time.

${senderName}`;
}
