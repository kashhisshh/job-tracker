import Link from 'next/link';
import { AppShell } from '@/components/AppShell';
import { ImportWizard } from '@/components/ImportWizard';
import { requireUser } from '@/lib/auth';
import { query } from '@/lib/db';
import { aiConfigured } from '@/lib/ai';
import { gmailConfigured } from '@/lib/gmail';
import { isDemoUser } from '@/lib/demo';

export const dynamic = 'force-dynamic';

interface RecentRow {
  id: string;
  subject: string | null;
  from_address: string | null;
  status: string;
  parser: string;
  confidence: string;
  created_at: string;
  application_id: string | null;
  company: string | null;
  role: string | null;
}

export default async function ImportPage() {
  const user = await requireUser();
  const recent = await query<RecentRow>(
    `select id, subject, from_address, status, parser, confidence::text, created_at, application_id,
            extracted->>'company' as company, extracted->>'role' as role
       from imported_emails
      where user_id = $1
      order by created_at desc
      limit 8`,
    [user.id],
  );

  return (
    <AppShell user={user}>
      <h1 className="text-2xl font-semibold tracking-tight">Import an email</h1>
      <p className="mb-6 mt-1 max-w-2xl text-sm text-slate-600">
        Confirmation and rejection emails become draft cards. The parser handles LinkedIn, Workday, Lever, Greenhouse,
        Naukri and Wellfound templates, plus plain rejections and interview invitations.
      </p>

      <ImportWizard
        aiEnabled={aiConfigured()}
        gmailEnabled={gmailConfigured() && !isDemoUser(user)}
        gmailDemoBlocked={gmailConfigured() && isDemoUser(user)}
      />

      <section className="mt-8">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Recent imports</h2>
        {recent.length === 0 ? (
          <p className="mt-3 rounded-lg border border-dashed border-slate-300 px-3 py-6 text-center text-sm text-slate-500">
            Nothing imported yet.
          </p>
        ) : (
          <ul className="card mt-3 divide-y divide-slate-100">
            {recent.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-800">
                    {row.company ?? 'Unknown company'}
                    {row.role ? <span className="font-normal text-slate-500"> · {row.role}</span> : null}
                  </p>
                  <p className="truncate text-xs text-slate-500">{row.subject ?? row.from_address ?? 'Pasted text'}</p>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    row.status === 'imported'
                      ? 'bg-emerald-50 text-emerald-700'
                      : row.status === 'needs_review'
                        ? 'bg-amber-50 text-amber-700'
                        : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {row.status.replace('_', ' ')}
                </span>
                <span className="text-[11px] text-slate-500">{row.parser}</span>
                {row.application_id ? (
                  <Link href={`/applications/${row.application_id}`} className="text-xs font-medium text-indigo-600 hover:underline">
                    Open
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </AppShell>
  );
}
