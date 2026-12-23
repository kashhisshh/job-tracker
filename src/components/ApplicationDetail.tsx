'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { Application, ApplicationEvent } from '@/lib/applications';
import {
  SOURCES,
  SOURCE_LABELS,
  STAGES,
  STAGE_LABELS,
  type Source,
  type Stage,
  daysBetween,
} from '@/lib/validation';
import { StageBadge, formatDate } from './ui';

export function ApplicationDetail({
  application,
  events,
  followUpDays,
}: {
  application: Application;
  events: ApplicationEvent[];
  followUpDays: number;
}) {
  const router = useRouter();
  const [company, setCompany] = useState(application.company);
  const [role, setRole] = useState(application.role);
  const [source, setSource] = useState<Source>(application.source);
  const [appliedOn, setAppliedOn] = useState(application.applied_on);
  const [jobUrl, setJobUrl] = useState(application.job_url ?? '');
  const [notes, setNotes] = useState(application.notes ?? '');
  const [stage, setStage] = useState<Stage>(application.stage);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [draft, setDraft] = useState<string | null>(null);
  const [draftSource, setDraftSource] = useState<'ai' | 'template' | null>(null);
  const [draftBusy, setDraftBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const age = daysBetween(application.applied_on);
  const canFollowUp = application.stage === 'applied' || application.stage === 'replied';

  async function patch(body: Record<string, unknown>, message: string) {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const response = await fetch(`/api/applications/${application.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(payload.error ?? 'Could not save');
        return false;
      }
      setStatus(message);
      router.refresh();
      return true;
    } catch {
      setError('Could not reach the server');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function saveDetails(event: React.FormEvent) {
    event.preventDefault();
    await patch({ company, role, source, appliedOn, jobUrl: jobUrl || null, notes }, 'Saved');
  }

  async function move(next: Stage) {
    setStage(next);
    await patch({ stage: next }, `Moved to ${STAGE_LABELS[next]}`);
  }

  async function remove() {
    if (!window.confirm(`Delete the ${application.company} application? This cannot be undone.`)) return;
    setBusy(true);
    const response = await fetch(`/api/applications/${application.id}`, { method: 'DELETE' });
    if (response.ok) {
      router.push('/board');
      router.refresh();
    } else {
      setError('Could not delete that application');
      setBusy(false);
    }
  }

  async function draftFollowUp() {
    setDraftBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/applications/${application.id}/followup`, { method: 'POST' });
      const payload = (await response.json()) as { message?: string; source?: 'ai' | 'template'; error?: string };
      if (!response.ok || !payload.message) {
        setError(payload.error ?? 'Could not draft a follow-up');
        return;
      }
      setDraft(payload.message);
      setDraftSource(payload.source ?? 'template');
    } catch {
      setError('Could not reach the server');
    } finally {
      setDraftBusy(false);
    }
  }

  async function copyDraft() {
    if (!draft) return;
    try {
      await navigator.clipboard.writeText(draft);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Clipboard is blocked in this browser, select the text instead');
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <Link href="/board" className="text-xs text-slate-500 hover:text-indigo-600">
              ← Back to board
            </Link>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">{company}</h1>
            <p className="text-sm text-slate-600">{role}</p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <StageBadge stage={stage} />
            <span className="text-xs text-slate-500">
              {formatDate(appliedOn)} · {age} days
            </span>
          </div>
        </div>

        <section className="card mt-5 p-4">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Move stage</h2>
          <div className="mt-2 flex flex-wrap gap-2">
            {STAGES.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => move(option)}
                disabled={busy || option === stage}
                className={`rounded-lg border px-3 py-1.5 text-sm transition ${
                  option === stage
                    ? 'border-indigo-300 bg-indigo-50 font-medium text-indigo-700'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {STAGE_LABELS[option]}
              </button>
            ))}
          </div>
        </section>

        <form onSubmit={saveDetails} className="card mt-5 p-4">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Details</h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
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
                Applied on
              </label>
              <input
                id="appliedOn"
                type="date"
                className="field"
                value={appliedOn}
                onChange={(event) => setAppliedOn(event.target.value)}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="jobUrl">
                Job link
              </label>
              <input id="jobUrl" className="field" value={jobUrl} onChange={(event) => setJobUrl(event.target.value)} />
              {application.job_url && (
                <a
                  href={application.job_url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 inline-block text-xs text-indigo-600 hover:underline"
                >
                  Open the posting
                </a>
              )}
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="notes">
                Notes
              </label>
              <textarea
                id="notes"
                className="field min-h-[120px]"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Recruiter, referral, salary range, interview topics"
              />
            </div>
          </div>

          {error && <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
          {status && <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{status}</p>}

          <div className="mt-4 flex items-center gap-2">
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save changes'}
            </button>
            <button type="button" onClick={remove} className="btn-ghost ml-auto text-rose-600 hover:bg-rose-50" disabled={busy}>
              Delete
            </button>
          </div>
        </form>
      </div>

      <aside className="space-y-5">
        <section className="card p-4">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Follow-up</h2>
          {canFollowUp ? (
            <>
              <p className="mt-2 text-sm text-slate-600">
                {age >= followUpDays
                  ? `Quiet for ${age} days. Draft a short nudge you can send as is.`
                  : `This one is ${age} days old. Follow-ups open at ${followUpDays} days, but you can draft one now.`}
              </p>
              <button type="button" onClick={draftFollowUp} className="btn-primary mt-3 w-full" disabled={draftBusy}>
                {draftBusy ? 'Drafting…' : draft ? 'Draft again' : 'Draft follow-up'}
              </button>
              {draft && (
                <div className="mt-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-500">
                      {draftSource === 'ai' ? 'Written by the model' : 'Template draft'}
                    </span>
                    <button type="button" onClick={copyDraft} className="text-xs font-medium text-indigo-600 hover:underline">
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <textarea
                    readOnly
                    value={draft}
                    className="field mt-1 min-h-[180px] bg-slate-50 text-[13px] leading-relaxed"
                  />
                </div>
              )}
            </>
          ) : (
            <p className="mt-2 text-sm text-slate-600">Follow-ups only apply while an application is waiting on a reply.</p>
          )}
        </section>

        <section className="card p-4">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">History</h2>
          <ol className="mt-3 space-y-3">
            {events.length === 0 && <li className="text-sm text-slate-500">Nothing recorded yet.</li>}
            {events.map((event) => (
              <li key={event.id} className="border-l-2 border-slate-200 pl-3">
                <p className="text-sm text-slate-800">
                  {event.kind === 'created' && 'Added to the board'}
                  {event.kind === 'stage_change' &&
                    `Moved ${event.from_stage ? STAGE_LABELS[event.from_stage as Stage] : '?'} → ${
                      event.to_stage ? STAGE_LABELS[event.to_stage as Stage] : '?'
                    }`}
                  {event.kind === 'import' && 'Imported from an email'}
                  {event.kind === 'note' && 'Note updated'}
                  {event.kind === 'followup' && 'Follow-up drafted'}
                </p>
                <p className="text-xs text-slate-500">
                  {new Date(event.created_at).toLocaleString('en-GB', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                    timeZone: 'UTC',
                  })}{' '}
                  UTC
                </p>
                {event.note && <p className="mt-1 text-xs text-slate-600">{event.note}</p>}
              </li>
            ))}
          </ol>
        </section>
      </aside>
    </div>
  );
}
