'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import type { Application } from '@/lib/applications';
import { STAGES, STAGE_LABELS, type Stage, daysBetween } from '@/lib/validation';
import { SourceBadge, formatDate } from './ui';

const ACCENT: Record<Stage, string> = {
  applied: 'border-t-sky-400',
  replied: 'border-t-amber-400',
  interview: 'border-t-violet-400',
  offer: 'border-t-emerald-400',
  rejected: 'border-t-rose-400',
};

export function Board({ applications }: { applications: Application[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [moving, setMoving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function move(id: string, stage: Stage) {
    setMoving(id);
    setError(null);
    try {
      const response = await fetch(`/api/applications/${id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ stage }),
      });
      if (!response.ok) {
        const payload = (await response.json()) as { error?: string };
        setError(payload.error ?? 'Could not move that card');
        return;
      }
      startTransition(() => router.refresh());
    } catch {
      setError('Could not reach the server');
    } finally {
      setMoving(null);
    }
  }

  return (
    <div>
      {error && <p className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      <div className="rail grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {STAGES.map((stage) => {
          const items = applications.filter((application) => application.stage === stage);
          return (
            <section key={stage} className={`rounded-xl border border-t-2 border-slate-200 bg-slate-100/60 ${ACCENT[stage]}`}>
              <header className="flex items-center justify-between px-3 py-2.5">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-600">{STAGE_LABELS[stage]}</h2>
                <span className="rounded-full bg-white px-2 py-0.5 text-xs font-medium text-slate-500 ring-1 ring-inset ring-slate-200">
                  {items.length}
                </span>
              </header>

              <div className="space-y-2 px-2 pb-3">
                {items.length === 0 && (
                  <p className="rounded-lg border border-dashed border-slate-300 px-3 py-6 text-center text-xs text-slate-500">
                    Nothing here yet
                  </p>
                )}

                {items.map((application) => {
                  const age = daysBetween(application.applied_on);
                  return (
                    <article
                      key={application.id}
                      className="card p-3 transition hover:border-indigo-300 hover:shadow"
                    >
                      <Link href={`/applications/${application.id}`} className="block">
                        <p className="text-sm font-semibold leading-snug text-slate-900">{application.company}</p>
                        <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-slate-600">{application.role}</p>
                      </Link>

                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <SourceBadge source={application.source} />
                        <span className="text-[11px] text-slate-500">{formatDate(application.applied_on)}</span>
                        {stage === 'applied' && age >= 7 && (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">
                            {age}d quiet
                          </span>
                        )}
                      </div>

                      <label className="mt-2 block">
                        <span className="sr-only">Stage for {application.company}</span>
                        <select
                          value={application.stage}
                          aria-label={`Stage for ${application.company}`}
                          disabled={moving === application.id || pending}
                          onChange={(event) => move(application.id, event.target.value as Stage)}
                          className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-700 outline-none focus:border-indigo-400"
                        >
                          {STAGES.map((option) => (
                            <option key={option} value={option}>
                              {STAGE_LABELS[option]}
                            </option>
                          ))}
                        </select>
                      </label>
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
