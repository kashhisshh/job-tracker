import { notFound } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { ApplicationDetail } from '@/components/ApplicationDetail';
import { requireUser } from '@/lib/auth';
import { getApplication, listEvents } from '@/lib/applications';
import { followUpDays } from '@/lib/ai';

export const dynamic = 'force-dynamic';

export default async function ApplicationPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const application = await getApplication(user.id, id);
  if (!application) notFound();
  const events = await listEvents(user.id, id);

  return (
    <AppShell user={user}>
      <ApplicationDetail application={application} events={events} followUpDays={followUpDays()} />
    </AppShell>
  );
}
