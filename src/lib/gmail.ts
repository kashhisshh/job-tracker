/**
 * Minimal Gmail reader used by the optional import path.
 *
 * Off unless GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET and GMAIL_REDIRECT_URI are
 * set. Scope is gmail.readonly: the app can read messages and nothing else.
 * Tokens are stored per user in oauth_accounts and never sent to the browser.
 */

const SCOPES = ['https://www.googleapis.com/auth/gmail.readonly'];

export function gmailConfigured(): boolean {
  return Boolean(process.env.GMAIL_CLIENT_ID && process.env.GMAIL_CLIENT_SECRET && process.env.GMAIL_REDIRECT_URI);
}

export function gmailAuthUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: process.env.GMAIL_CLIENT_ID ?? '',
    redirect_uri: process.env.GMAIL_REDIRECT_URI ?? '',
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    include_granted_scopes: 'true',
    prompt: 'consent',
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope?: string;
}

export async function exchangeCode(code: string): Promise<TokenResponse | null> {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: process.env.GMAIL_CLIENT_ID ?? '',
      client_secret: process.env.GMAIL_CLIENT_SECRET ?? '',
      redirect_uri: process.env.GMAIL_REDIRECT_URI ?? '',
      grant_type: 'authorization_code',
    }),
  });
  if (!response.ok) return null;
  return (await response.json()) as TokenResponse;
}

export async function refreshAccessToken(refreshToken: string): Promise<TokenResponse | null> {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: process.env.GMAIL_CLIENT_ID ?? '',
      client_secret: process.env.GMAIL_CLIENT_SECRET ?? '',
      grant_type: 'refresh_token',
    }),
  });
  if (!response.ok) return null;
  return (await response.json()) as TokenResponse;
}

export async function listMessageIds(accessToken: string, maxResults = 25): Promise<string[]> {
  const params = new URLSearchParams({
    q: 'newer_than:60d (application OR applied OR interview OR "thank you for applying" OR rejected OR "not moving forward")',
    maxResults: String(maxResults),
  });
  const response = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages?${params.toString()}`, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) return [];
  const payload = (await response.json()) as { messages?: { id: string }[] };
  return (payload.messages ?? []).map((message) => message.id);
}

interface GmailPart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPart[];
}

function decodeBase64Url(value: string): string {
  return Buffer.from(value.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
}

function findPlainText(part: GmailPart | undefined): string | null {
  if (!part) return null;
  if (part.mimeType === 'text/plain' && part.body?.data) return decodeBase64Url(part.body.data);
  for (const child of part.parts ?? []) {
    const found = findPlainText(child);
    if (found) return found;
  }
  return null;
}

function findHtml(part: GmailPart | undefined): string | null {
  if (!part) return null;
  if (part.mimeType === 'text/html' && part.body?.data) return decodeBase64Url(part.body.data);
  for (const child of part.parts ?? []) {
    const found = findHtml(child);
    if (found) return found;
  }
  return null;
}

/**
 * Many application emails are HTML only. Strip the markup so the parser sees
 * the same sentences it would see in a plain-text body: block tags become
 * newlines (the parser reads title lines), scripts and styles are dropped,
 * entities decoded.
 */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|table)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface GmailMessage {
  id: string;
  subject: string | null;
  from: string | null;
  receivedAt: string | null;
  text: string;
}

export async function getMessage(accessToken: string, id: string): Promise<GmailMessage | null> {
  const response = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=full`, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) return null;
  const payload = (await response.json()) as {
    internalDate?: string;
    payload?: GmailPart & { headers?: { name: string; value: string }[] };
  };
  const headers = payload.payload?.headers ?? [];
  const header = (name: string) => headers.find((item) => item.name.toLowerCase() === name)?.value ?? null;
  const plain = findPlainText(payload.payload);
  const text = plain ?? htmlToText(findHtml(payload.payload) ?? '');
  if (!text.trim()) return null;
  const internal = payload.internalDate ? Number(payload.internalDate) : NaN;
  return {
    id,
    subject: header('subject'),
    from: header('from'),
    receivedAt: Number.isFinite(internal) ? new Date(internal).toISOString() : null,
    text: text.slice(0, 20000),
  };
}
