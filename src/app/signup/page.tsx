import { redirect } from 'next/navigation';
import { AuthForm } from '@/components/AuthForm';
import { getCurrentUser } from '@/lib/auth';

export default async function SignupPage() {
  if (await getCurrentUser()) redirect('/board');
  return <AuthForm mode="signup" />;
}
