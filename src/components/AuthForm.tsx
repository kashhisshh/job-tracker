'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

const DEMO_EMAIL = 'demo@jobtracker.local';
const DEMO_PASSWORD = 'demo1234';

const GOOGLE_ERRORS: Record<string, string> = {
  cancelled: 'Sign-in was cancelled.',
  'state-mismatch': 'That sign-in took too long, so it was stopped for safety. Press Continue with Google again.',
  failed: 'Google would not complete the sign-in. Try once more.',
  unverified: 'Google did not confirm that address as verified, so no account was created.',
  'demo-account': 'The demo account signs in with its own password below, not with Google.',
  'account-exists':
    'An account already exists for that address. Sign in to it first, then link Google from your account settings.',
  'not-configured': 'Google sign-in is not configured on this deployment.',
};

export function AuthForm({
  mode,
  signedInAs,
  googleEnabled,
  googleError,
}: {
  mode: 'login' | 'signup';
  signedInAs?: string | null;
  googleEnabled: boolean;
  googleError?: string | null;
}) {
  const router = useRouter();
  const [email, setEmail] = useState(DEMO_EMAIL);
  const [password, setPassword] = useState(DEMO_PASSWORD);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const isSignup = mode === 'signup';
  const notice = googleError ? GOOGLE_ERRORS[googleError] ?? 'Sign-in did not complete.' : null;

  async function signInToDemo(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/auth/demo', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(payload.error ?? 'Something went wrong');
        return;
      }
      router.push('/board');
      router.refresh();
    } catch {
      setError('Could not reach the server');
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.refresh();
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-6 py-10">
      <Link href="/" className="mb-8 text-sm font-semibold tracking-tight text-slate-900">
        job<span className="text-indigo-600">tracker</span>
      </Link>

      {signedInAs ? (
        <div className="mb-4 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
          <p>
            You are signed in as <span className="font-medium">{signedInAs}</span>.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <button type="button" onClick={signOut} className="btn-ghost px-2.5 py-1.5 text-xs">
              Sign out
            </button>
            <Link href="/board" className="text-xs font-medium text-indigo-600 hover:underline">
              Go to your board
            </Link>
          </div>
        </div>
      ) : null}

      <div className="card p-6">
        <h1 className="text-xl font-semibold tracking-tight">
          {isSignup ? 'Create your account' : 'Sign in'}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {isSignup
            ? 'Sign in with Google and your board is created on the spot. It is private to you.'
            : 'Sign in with Google to open your board.'}
        </p>

        {notice && <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{notice}</p>}

        {googleEnabled ? (
          <a href="/api/auth/google/start" className="btn-primary mt-6 flex w-full items-center justify-center gap-2 px-4 py-2.5">
            <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4">
              <path
                fill="currentColor"
                d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.4Z"
              />
              <path
                fill="currentColor"
                d="M12 22c2.7 0 4.9-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1a5.9 5.9 0 0 1-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22Z"
              />
              <path
                fill="currentColor"
                d="M6.4 14a6 6 0 0 1 0-3.8V7.6H3.1a10 10 0 0 0 0 9l3.3-2.6Z"
              />
              <path
                fill="currentColor"
                d="M12 5.9c1.5 0 2.8.5 3.8 1.5l2.8-2.8A10 10 0 0 0 3.1 7.6l3.3 2.6A5.9 5.9 0 0 1 12 5.9Z"
              />
            </svg>
            Continue with Google
          </a>
        ) : (
          <p className="mt-6 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
            Google sign-in is not configured on this deployment. The demo below still works.
          </p>
        )}

        <div className="mt-6 flex items-center gap-3">
          <span className="h-px flex-1 bg-slate-200" />
          <span className="text-[11px] uppercase tracking-wide text-slate-400">demo only</span>
          <span className="h-px flex-1 bg-slate-200" />
        </div>

        <form onSubmit={signInToDemo} className="mt-4 space-y-3">
          <p className="text-xs leading-relaxed text-slate-500">
            The public demo is the one account that signs in with a password, because anyone should be able to open it.
            Its board is entirely made-up data, and it cannot connect an inbox.
          </p>
          <div>
            <label className="label" htmlFor="email">
              Demo email
            </label>
            <input
              id="email"
              type="email"
              className="field"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="off"
              required
            />
          </div>
          <div>
            <label className="label" htmlFor="password">
              Demo password
            </label>
            <input
              id="password"
              type="password"
              className="field"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="off"
              required
            />
          </div>

          {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

          <button type="submit" className="btn-ghost w-full" disabled={busy}>
            {busy ? 'Opening the demo…' : 'Open the demo board'}
          </button>
        </form>
      </div>

      <p className="mt-6 text-center text-xs text-slate-500">
        {isSignup ? (
          <>
            Already have a board?{' '}
            <Link href="/login" className="font-medium text-indigo-600 hover:underline">
              Sign in
            </Link>
          </>
        ) : (
          <>
            New here?{' '}
            <Link href="/signup" className="font-medium text-indigo-600 hover:underline">
              Create an account
            </Link>
          </>
        )}
      </p>
    </main>
  );
}
