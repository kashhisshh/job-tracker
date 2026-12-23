import { NextResponse } from 'next/server';
import { query } from '@/lib/db';

export const dynamic = 'force-dynamic';

/**
 * Deployment health check: does the database answer, are the migrations in,
 * and is the optional AI layer actually able to reach its provider?
 *
 * GET /api/health          database + configuration only
 * GET /api/health?probe=1  also makes one tiny model call and reports the result
 *
 * No secrets are returned: only whether a value is set, its length, and the
 * provider host.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const probe = url.searchParams.get('probe') === '1';

  const report: Record<string, unknown> = {
    ok: true,
    database: { driver: process.env.DATABASE_URL ? 'pg' : 'pglite' },
    ai: {
      configured: Boolean(process.env.AI_API_KEY),
      keyLength: process.env.AI_API_KEY?.length ?? 0,
      model: process.env.AI_MODEL ?? 'gpt-4o-mini',
      baseUrlHost: (() => {
        try {
          return new URL(process.env.AI_BASE_URL ?? 'https://api.openai.com/v1').host;
        } catch {
          return 'invalid';
        }
      })(),
    },
    googleSignIn: {
      configured: Boolean(process.env.GMAIL_CLIENT_ID && process.env.GMAIL_CLIENT_SECRET),
      redirectUri: process.env.GOOGLE_LOGIN_REDIRECT_URI ?? null,
      scope: 'openid email profile',
    },
    gmail: {
      configured: Boolean(
        process.env.GMAIL_CLIENT_ID && process.env.GMAIL_CLIENT_SECRET && process.env.GMAIL_REDIRECT_URI,
      ),
      redirectUri: process.env.GMAIL_REDIRECT_URI ?? null,
    },
  };

  try {
    const migrations = await query<{ count: string }>('select count(*)::text as count from schema_migrations');
    const users = await query<{ count: string }>('select count(*)::text as count from users');
    const applications = await query<{ count: string }>('select count(*)::text as count from applications');
    report.database = {
      ...(report.database as Record<string, unknown>),
      migrations: Number(migrations[0]?.count ?? 0),
      users: Number(users[0]?.count ?? 0),
      applications: Number(applications[0]?.count ?? 0),
    };
  } catch (error) {
    report.ok = false;
    report.database = {
      ...(report.database as Record<string, unknown>),
      error: error instanceof Error ? error.message : String(error),
    };
  }

  if (probe && process.env.AI_API_KEY) {
    const baseUrl = (process.env.AI_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/$/, '');
    const started = Date.now();
    try {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.AI_API_KEY}` },
        body: JSON.stringify({
          model: process.env.AI_MODEL ?? 'gpt-4o-mini',
          temperature: 0,
          max_tokens: 40,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: 'Return only JSON.' },
            { role: 'user', content: 'Return {"ok":true}.' },
          ],
        }),
      });
      const body = await response.text();
      report.aiProbe = {
        status: response.status,
        ms: Date.now() - started,
        ok: response.ok,
        detail: response.ok ? 'reached the provider' : body.slice(0, 300),
      };
      if (!response.ok) report.ok = false;
    } catch (error) {
      report.ok = false;
      report.aiProbe = { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  return NextResponse.json(report, { status: 200, headers: { 'cache-control': 'no-store' } });
}
