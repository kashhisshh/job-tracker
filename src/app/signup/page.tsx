import { AuthForm } from '@/components/AuthForm';
import { getCurrentUser } from '@/lib/auth';
import { googleConfigured } from '@/lib/google';

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ google?: string }> }) {
  const user = await getCurrentUser();
  const params = await searchParams;
  return (
    <AuthForm
      mode="signup"
      signedInAs={user?.email ?? null}
      googleEnabled={googleConfigured()}
      googleError={params.google ?? null}
    />
  );
}
