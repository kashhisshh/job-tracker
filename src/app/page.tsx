import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';

export default async function LandingPage() {
  const user = await getCurrentUser();
  if (user) redirect('/board');

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col px-6">
      <header className="flex items-center justify-between py-6">
        <span className="text-sm font-semibold tracking-tight text-slate-900">
          job<span className="text-indigo-600">tracker</span>
        </span>
        <nav className="flex items-center gap-2 text-sm">
          <Link href="/login" className="btn-ghost">
            Log in
          </Link>
          <Link href="/signup" className="btn-primary">
            Create account
          </Link>
        </nav>
      </header>

      <section className="flex flex-1 flex-col justify-center py-10">
        <p className="mb-4 text-xs font-semibold uppercase tracking-[0.2em] text-indigo-600">Full-stack job search tracker</p>
        <h1 className="max-w-3xl text-4xl font-semibold tracking-tight text-slate-900 sm:text-5xl">
          Every application you have sent, on one board that keeps itself up to date.
        </h1>
        <p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-600">
          Paste a confirmation or rejection email and it becomes a card: company, role, stage, date. Follow-ups get
          drafted for the applications that have gone quiet. Nothing gets lost in a spreadsheet again.
        </p>

        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/signup" className="btn-primary px-5 py-2.5">
            Start your board
          </Link>
          <Link href="/login" className="btn-ghost px-5 py-2.5">
            I already have an account
          </Link>
        </div>

        <div className="mt-14 grid gap-4 sm:grid-cols-3">
          {[
            {
              title: 'A board by stage',
              body: 'Applied, replied, interview, offer, rejected. Drag nothing, just move the card when life moves.',
            },
            {
              title: 'Email import',
              body: 'LinkedIn, Workday, Lever, Naukri, Wellfound and plain rejections are read into draft cards you confirm.',
            },
            {
              title: 'Follow-up drafts',
              body: 'Applications sitting quiet for a week get a short, specific follow-up you can copy and send.',
            },
          ].map((feature) => (
            <div key={feature.title} className="card p-5">
              <h2 className="text-sm font-semibold text-slate-900">{feature.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{feature.body}</p>
            </div>
          ))}
        </div>
      </section>

      <footer className="border-t border-slate-200 py-6 text-xs text-slate-500">
        Next.js App Router, Postgres, server-side sessions. AI is optional and off unless a key is configured.
      </footer>
    </main>
  );
}
