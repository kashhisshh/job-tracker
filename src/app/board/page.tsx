import Link from 'next/link';
import { AppShell } from '@/components/AppShell';
import { Board } from '@/components/Board';
import { Stat } from '@/components/ui';
import { requireUser } from '@/lib/auth';
import { boardStats, listApplications } from '@/lib/applications';
import { followUpDays } from '@/lib/ai';
import { daysBetween } from '@/lib/validation';

export const dynamic = 'force-dynamic';

export default async function BoardPage() {
  const user = await requireUser();
  const applications = await listApplications(user.id);
  const stats = boardStats(applications);
  const stale = applications.filter(
    (application) => application.stage === 'applied' && daysBetween(application.applied_on) >= followUpDays(),
  ).length;

  return (
    <AppShell user={user}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Your board</h1>
          <p className="mt-1 text-sm text-slate-600">
            {applications.length === 0
              ? 'Nothing here yet. Add an application or paste a confirmation email.'
              : `${applications.length} applications, ${stats.active} still live.`}
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/import" className="btn-ghost">
            Import email
          </Link>
          <Link href="/applications/new" className="btn-primary">
            Add application
          </Link>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Applied" value={stats.byStage.applied} />
        <Stat label="In progress" value={stats.byStage.replied + stats.byStage.interview} hint="Replied + interview" />
        <Stat label="Response rate" value={`${stats.responseRate}%`} hint="Any reply, rejection included" />
        <Stat label="Quiet" value={stale} hint={`No news in ${followUpDays()}+ days`} />
      </div>

      <div className="mt-8">
        <Board applications={applications} />
      </div>
    </AppShell>
  );
}
