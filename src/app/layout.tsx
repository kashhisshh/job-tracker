import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Jobtracker — your job search on one board',
  description:
    'Track every application by stage, import confirmation and rejection emails, and draft follow-ups. Next.js, Postgres, server sessions.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">{children}</body>
    </html>
  );
}
