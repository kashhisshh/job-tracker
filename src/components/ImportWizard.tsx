'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  SOURCES,
  SOURCE_LABELS,
  STAGES,
  STAGE_LABELS,
  type Source,
  type Stage,
  todayIso,
} from '@/lib/validation';

interface ParsedDraft {
  importId: string;
  status: 'parsed' | 'needs_review';
  parser: 'deterministic' | 'ai';
  usedAi: boolean;
  stage: Stage;
  company: string | null;
  role: string | null;
  appliedOn: string;
  confidence: number;
  signals: string[];
  template: string;
}

interface GmailMatch {
  subject: string | null;
  from: string | null;
  receivedAt: string | null;
  stage: string;
  company: string | null;
  role: string | null;
  confidence: number;
}

interface RecentImport {
  id: string;
  subject: string | null;
  from_address: string | null;
  status: string;
  parser: string;
  confidence: number;
  created_at: string;
  application_id: string | null;
  company: string | null;
  role: string | null;
}

const SAMPLES: { label: string; from: string; subject: string; text: string }[] = [
  {
    label: 'LinkedIn confirmation',
    from: 'messages-noreply@linkedin.com',
    subject: 'Your application was sent to Northwind Labs',
    text: `Hi there,

Your application was sent to Northwind Labs.

Senior Frontend Engineer
Northwind Labs, Bengaluru, Karnataka, India

You can view your application or withdraw it from your job tracker.

Thanks,
LinkedIn`,
  },
  {
    label: 'Rejection',
    from: 'talent@fernwooddigital.example',
    subject: 'Update on your application: Frontend Developer',
    text: `Hi there,

Thank you for your interest in the Frontend Developer role at Fernwood Digital.

After careful review, we have decided to move forward with other candidates whose experience is closer to what this role needs. We will keep your details on file for future openings.

We wish you the best with your search.

Recruiting Team, Fernwood Digital`,
  },
  {
    label: 'Workday acknowledgement',
    from: 'noreply@myworkday.com',
    subject: 'Application received — Software Engineer II',
    text: `Hello,

Thank you for applying to the Software Engineer II position at Kestrel Systems.

We have received your application and our recruiting team will review it shortly. If your background matches what we are looking for, a member of our team will reach out to schedule next steps.

Best regards,
Kestrel Systems Recruiting`,
  },
];

export function ImportWizard({
  aiEnabled,
  gmailEnabled,
  gmailDemoBlocked = false,
}: {
  aiEnabled: boolean;
  gmailEnabled: boolean;
  gmailDemoBlocked?: boolean;
}) {
  const router = useRouter();
  const [text, setText] = useState('');
  const [subject, setSubject] = useState('');
  const [from, setFrom] = useState('');
  const [draft, setDraft] = useState<ParsedDraft | null>(null);
  const [company, setCompany] = useState('');
  const [role, setRole] = useState('');
  const [stage, setStage] = useState<Stage>('applied');
  const [source, setSource] = useState<Source>('linkedin');
  const [appliedOn, setAppliedOn] = useState(todayIso());
  const [parsing, setParsing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addedId, setAddedId] = useState<string | null>(null);
  const [gmailBusy, setGmailBusy] = useState(false);
  const [gmailError, setGmailError] = useState<string | null>(null);
  const [gmailMatches, setGmailMatches] = useState<GmailMatch[] | null>(null);
  const [gmailQueued, setGmailQueued] = useState<number | null>(null);

  /**
   * A scan never writes anything on the first pass: it returns the mails it
   * would turn into cards so they can be read before they exist.
   */
  async function scanGmail(dryRun: boolean) {
    setGmailBusy(true);
    setGmailError(null);
    try {
      const response = await fetch(`/api/gmail/sync${dryRun ? '?dryRun=1' : ''}`, { method: 'POST' });
      const payload = (await response.json()) as {
        error?: string;
        dryRun?: boolean;
        queued?: number;
        matches?: GmailMatch[];
      };
      if (!response.ok) {
        setGmailError(payload.error ?? 'Could not scan Gmail');
        return;
      }
      if (dryRun) {
        setGmailMatches(payload.matches ?? []);
        setGmailQueued(null);
      } else {
        setGmailQueued(payload.queued ?? 0);
        setGmailMatches(null);
        router.refresh();
      }
    } catch {
      setGmailError('Could not reach the server');
    } finally {
      setGmailBusy(false);
    }
  }

  function loadSample(sample: (typeof SAMPLES)[number]) {
    setText(sample.text);
    setSubject(sample.subject);
    setFrom(sample.from);
    setDraft(null);
    setAddedId(null);
    setError(null);
  }

  async function parse() {
    setParsing(true);
    setError(null);
    setAddedId(null);
    setDraft(null);
    try {
      const response = await fetch('/api/import/parse', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, subject, from }),
      });
      const payload = (await response.json()) as ParsedDraft & { error?: string };
      if (!response.ok) {
        setError(payload.error ?? 'Could not read that email');
        return;
      }
      setDraft(payload);
      setCompany(payload.company ?? '');
      setRole(payload.role ?? '');
      setStage(payload.stage);
      setAppliedOn(payload.appliedOn);
      setSource(
        payload.template === 'naukri'
          ? 'naukri'
          : payload.template === 'wellfound'
            ? 'wellfound'
            : payload.template === 'linkedin'
              ? 'linkedin'
              : 'other',
      );
    } catch {
      setError('Could not reach the server');
    } finally {
      setParsing(false);
    }
  }

  async function commit() {
    if (!draft) return;
    setCommitting(true);
    setError(null);
    try {
      const response = await fetch('/api/import/commit', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ importId: draft.importId, company, role, stage, source, appliedOn }),
      });
      const payload = (await response.json()) as { error?: string; application?: { id: string } };
      if (!response.ok) {
        setError(payload.error ?? 'Could not add that to the board');
        return;
      }
      setAddedId(payload.application?.id ?? null);
      setDraft(null);
      setText('');
      setSubject('');
      setFrom('');
      router.refresh();
    } catch {
      setError('Could not reach the server');
    } finally {
      setCommitting(false);
    }
  }

  const confidence = draft ? Math.round(draft.confidence * 100) : 0;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section className="card p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Paste the email</h2>
          <span className="text-[11px] text-slate-500">{aiEnabled ? 'AI assist on' : 'AI off, parser only'}</span>
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="from">
              From (optional)
            </label>
            <input
              id="from"
              className="field"
              placeholder="jobs-noreply@linkedin.com"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor="subject">
              Subject (optional)
            </label>
            <input
              id="subject"
              className="field"
              placeholder="Your application was sent to…"
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
            />
          </div>
        </div>

        <div className="mt-3">
          <label className="label" htmlFor="body">
            Email body
          </label>
          <textarea
            id="body"
            className="field min-h-[220px] font-mono text-[12px] leading-relaxed"
            placeholder="Paste the full email here. The sender and subject help it find the company."
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" onClick={parse} className="btn-primary" disabled={parsing || text.trim().length < 15}>
            {parsing ? 'Reading…' : 'Read email'}
          </button>
          <span className="text-xs text-slate-500">or try:</span>
          {SAMPLES.map((sample) => (
            <button
              key={sample.label}
              type="button"
              onClick={() => loadSample(sample)}
              className="rounded-full border border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50"
            >
              {sample.label}
            </button>
          ))}
        </div>

        {gmailDemoBlocked ? (
          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-xs text-slate-600">
              Gmail import is off on the shared demo account, because anyone can sign in to it. Create your own account
              on this site to connect an inbox; everything on the demo board stays made up.
            </p>
          </div>
        ) : null}

        {gmailEnabled ? (
          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-xs text-slate-600">
              Gmail import is enabled on this deployment. Connect your inbox, then scan: the scan lists what it would add
              and nothing is saved until you press the button under the list.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <a href="/api/gmail/connect" className="btn-ghost text-xs">
                Connect Gmail
              </a>
              <button type="button" className="btn-ghost text-xs" onClick={() => scanGmail(true)} disabled={gmailBusy}>
                {gmailBusy ? 'Scanning…' : 'Scan Gmail'}
              </button>
            </div>

            {gmailError && <p className="mt-2 text-xs text-rose-700">{gmailError}</p>}

            {gmailQueued !== null && (
              <p className="mt-2 text-xs text-emerald-700">
                Queued {gmailQueued} mail{gmailQueued === 1 ? '' : 's'} as import drafts. They are listed under recent
                imports below, waiting for you to confirm each one.
              </p>
            )}

            {gmailMatches && (
              <div className="mt-3 rounded-lg border border-slate-200 bg-white">
                <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2">
                  <span className="text-xs font-medium text-slate-700">
                    {gmailMatches.length === 0 ? 'Nothing in the last 60 days looks like application mail' : `${gmailMatches.length} mail${gmailMatches.length === 1 ? '' : 's'} would become cards`}
                  </span>
                  <span className="text-[11px] text-slate-500">Nothing saved yet</span>
                </div>
                <ul className="max-h-64 divide-y divide-slate-100 overflow-auto">
                  {gmailMatches.map((match, index) => (
                    <li key={`${match.subject ?? 'mail'}-${index}`} className="px-3 py-2">
                      <p className="truncate text-xs font-medium text-slate-800">{match.subject ?? '(no subject)'}</p>
                      <p className="truncate text-[11px] text-slate-500">
                        {match.from ?? 'unknown sender'}
                        {match.receivedAt ? ` · ${match.receivedAt.slice(0, 10)}` : ''}
                        {match.company ? ` · ${match.company}` : ''}
                        {match.role ? ` · ${match.role}` : ''}
                        {` · ${match.stage}`}
                      </p>
                    </li>
                  ))}
                </ul>
                {gmailMatches.length > 0 && (
                  <div className="border-t border-slate-100 p-2">
                    <button type="button" className="btn-primary w-full text-xs" onClick={() => scanGmail(false)} disabled={gmailBusy}>
                      Queue these {gmailMatches.length} as drafts
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : null}
      </section>

      <section className="card p-4">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">What it read</h2>

        {!draft && !addedId && (
          <p className="mt-3 rounded-lg border border-dashed border-slate-300 px-3 py-10 text-center text-sm text-slate-500">
            Paste an email and press Read email. Nothing is added to the board until you confirm it.
          </p>
        )}

        {addedId && (
          <div className="mt-3 rounded-lg bg-emerald-50 px-3 py-3 text-sm text-emerald-800">
            Added to your board.{' '}
            <Link href={`/applications/${addedId}`} className="font-medium underline">
              Open the application
            </Link>
          </div>
        )}

        {draft && (
          <div className="mt-3">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                  draft.status === 'needs_review' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {draft.status === 'needs_review' ? 'Needs your review' : 'Looks clear'}
              </span>
              <span className="text-xs text-slate-500">
                {confidence}% confidence · {draft.usedAi ? 'model + parser' : 'parser'} · {draft.template}
              </span>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="company">
                  Company
                </label>
                <input id="company" className="field" value={company} onChange={(event) => setCompany(event.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor="role">
                  Role
                </label>
                <input id="role" className="field" value={role} onChange={(event) => setRole(event.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor="stage">
                  Stage
                </label>
                <select id="stage" className="field" value={stage} onChange={(event) => setStage(event.target.value as Stage)}>
                  {STAGES.map((option) => (
                    <option key={option} value={option}>
                      {STAGE_LABELS[option]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="source">
                  Source
                </label>
                <select id="source" className="field" value={source} onChange={(event) => setSource(event.target.value as Source)}>
                  {SOURCES.map((option) => (
                    <option key={option} value={option}>
                      {SOURCE_LABELS[option]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="appliedOn">
                  Date
                </label>
                <input
                  id="appliedOn"
                  type="date"
                  className="field"
                  value={appliedOn}
                  onChange={(event) => setAppliedOn(event.target.value)}
                />
              </div>
            </div>

            {draft.signals.length > 0 && (
              <p className="mt-3 text-[11px] leading-relaxed text-slate-500">Signals: {draft.signals.join(', ')}</p>
            )}

            <button type="button" onClick={commit} className="btn-primary mt-4 w-full" disabled={committing || !company || !role}>
              {committing ? 'Adding…' : 'Add to board'}
            </button>
            <p className="mt-2 text-center text-[11px] text-slate-500">
              Edit anything above first. Nothing is saved until you press this.
            </p>
          </div>
        )}

        {error && <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      </section>
    </div>
  );
}
