'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';

const LINKS = [
  { href: '/board', label: 'Board' },
  { href: '/import', label: 'Import email' },
  { href: '/applications/new', label: 'Add application' },
];

export function AppShell({
  user,
  children,
}: {
  user: { name: string; email: string };
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  async function signOut() {
    setSigningOut(true);
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-3 sm:px-6">
          <Link href="/board" className="text-sm font-semibold tracking-tight">
            job<span className="text-indigo-600">tracker</span>
          </Link>

          <nav className="flex flex-1 items-center gap-1 overflow-x-auto">
            {LINKS.map((link) => {
              const active = pathname === link.href || (link.href !== '/board' && pathname.startsWith(link.href));
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm transition ${
                    link.href === '/applications/new' ? 'hidden sm:inline-flex' : ''
                  } ${
                    active ? 'bg-indigo-50 font-medium text-indigo-700' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <span className="hidden max-w-[14rem] truncate text-xs text-slate-500 sm:inline">{user.email}</span>
            <button
              type="button"
              onClick={signOut}
              className="btn-ghost whitespace-nowrap px-2.5 py-1.5 text-xs"
              disabled={signingOut}
            >
              {signingOut ? 'Signing out…' : 'Sign out'}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">{children}</main>
    </div>
  );
}
