import { AppShell } from '@/components/AppShell';
import { AddApplicationForm } from '@/components/AddApplicationForm';
import { requireUser } from '@/lib/auth';

export default async function NewApplicationPage() {
  const user = await requireUser();
  return (
    <AppShell user={user}>
      <h1 className="text-2xl font-semibold tracking-tight">Add an application</h1>
      <p className="mb-6 mt-1 text-sm text-slate-600">
        One row per role you applied to. If you have the confirmation email, importing it is faster.
      </p>
      <AddApplicationForm />
    </AppShell>
  );
}
