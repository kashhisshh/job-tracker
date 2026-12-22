'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { SOURCES, SOURCE_LABELS, STAGES, STAGE_LABELS, type Source, type Stage, todayIso } from '@/lib/validation';

export function AddApplicationForm() {
  const router = useRouter();
  const [company, setCompany] = useState('');
  const [role, setRole] = useState('');
  const [stage, setStage] = useState<Stage>('applied');
  const [source, setSource] = useState<Source>('linkedin');
  const [appliedOn, setAppliedOn] = useState(todayIso());
  const [jobUrl, setJobUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/applications', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ company, role, stage, source, appliedOn, jobUrl: jobUrl || null, notes }),
      });
      const payload = (await response.json()) as { error?: string; application?: { id: string } };
      if (!response.ok) {
        setError(payload.error ?? 'Could not save that application');
        return;
      }
      router.push(payload.application ? `/applications/${payload.application.id}` : '/board');
      router.refresh();
    } catch {
      setError('Could not reach the server');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card max-w-2xl p-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-1">
          <label className="label" htmlFor="company">
            Company
          </label>
          <input id="company" className="field" value={company} onChange={(event) => setCompany(event.target.value)} required />
        </div>
        <div>
          <label className="label" htmlFor="role">
            Role
          </label>
          <input id="role" className="field" value={role} onChange={(event) => setRole(event.target.value)} required />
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
            Where you applied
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
            required
          />
        </div>
        <div>
          <label className="label" htmlFor="jobUrl">
            Job link (optional)
          </label>
          <input
            id="jobUrl"
            className="field"
            placeholder="https://"
            value={jobUrl}
            onChange={(event) => setJobUrl(event.target.value)}
          />
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="notes">
            Notes (optional)
          </label>
          <textarea
            id="notes"
            className="field min-h-[96px]"
            placeholder="Recruiter name, referral, salary range, anything you want to remember"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </div>
      </div>

      {error && <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      <div className="mt-6 flex items-center gap-2">
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? 'Saving…' : 'Add to board'}
        </button>
        <Link href="/board" className="btn-ghost">
          Cancel
        </Link>
      </div>
    </form>
  );
}
