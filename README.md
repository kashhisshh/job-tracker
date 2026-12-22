# jobtracker

A full-stack job-application tracker: every application on a board by stage, confirmation and
rejection emails imported into draft cards, and follow-ups drafted for the ones that go quiet.

Next.js (App Router) + TypeScript + Tailwind, Postgres with SQL migrations, cookie sessions
stored server-side, and an optional AI layer that is off by default.

---

## What it does

- **Board by stage** — applied, replied, interview, offer, rejected. Move a card and the change
  is written through the API with an audit event.
- **Add an application** — company, role, stage, source, date, job link, notes. Server-side
  validation on every field; nothing is trusted from the client.
- **Import an email** — paste a confirmation or rejection. A deterministic parser recognises
  LinkedIn, Workday, Lever, Greenhouse, Naukri and Wellfound templates plus plain rejections and
  interview invitations, and extracts company, role, stage and date. You confirm or correct the
  draft before it becomes a card.
- **AI, when it earns its place** — if the parser is unsure (low confidence or a missing company
  or role) and a key is configured, the model classifies the email and must return a strict JSON
  shape. If it is still unsure, the draft is queued for review instead of being guessed. Separately,
  an application sitting at applied or replied for 7+ days gets a short follow-up draft grounded in
  that application's own details.
- **Gmail import (optional, off by default)** — OAuth with `gmail.readonly`, tokens stored
  server-side per user, messages parsed into import drafts. Needs your own Google OAuth client.

## Stack

| Layer | Choice | Why |
| --- | --- | --- |
| Framework | Next.js 15 App Router | Server components read the database directly; route handlers are the API. |
| Language | TypeScript, strict | |
| Styling | Tailwind CSS | No component library to explain away. |
| Database | Postgres (SQL, no ORM) | `db/migrations/*.sql` are the schema. Queries are parameterised by hand, so every join and index is visible. |
| Local dev database | PGlite (Postgres in WASM) | `npm run dev` works with nothing installed; the same SQL runs on real Postgres. |
| Auth | scrypt password hashes + opaque session tokens | Session tokens are 256-bit random values; only their SHA-256 is stored. |
| AI | OpenAI-compatible chat completions | Server-only, rate limited, JSON-shaped output, deterministic fallback. |

## Architecture

```
src/
  app/
    page.tsx                  landing (redirects to /board when signed in)
    login/ signup/            auth screens (client forms posting to the API)
    board/                    server component: reads applications, renders the board
    applications/new/         add form
    applications/[id]/        detail: stage, fields, notes, follow-up, history
    import/                   paste + parse + confirm, recent imports
    api/
      auth/{signup,login,logout}
      applications/           GET list, POST create
      applications/[id]/      GET, PATCH, DELETE
      applications/[id]/followup  POST -> AI draft or template
      import/parse            POST -> parse only, writes an imported_emails row
      import/commit           POST -> creates the application, links the import
      gmail/{connect,callback,sync}
  lib/
    db.ts          one query interface over node-postgres or PGlite
    auth.ts        hashing, sessions, requireUser
    api.ts         JSON helpers, same-origin check, session lookup
    applications.ts  all application SQL and the stage-change audit
    parser.ts      deterministic email parser
    ai.ts          classification fallback, follow-up drafting, quota
    validation.ts  stages, sources, sanitisers, date helpers
  middleware.ts    redirects cookie-less requests away from protected pages
db/migrations/     the schema, applied in order, once each
scripts/           migrate.mjs, seed.mjs
```

### Schema

`users`, `sessions`, `applications`, `application_events`, `imported_emails`, `ai_usage`,
`oauth_accounts`, plus `schema_migrations` and `seed_runs` for bookkeeping. Every table that holds
user data has `user_id` and every query filters on it; there is no unscoped read path.

Indexes exist where the board reads: `(user_id, stage)` and `(user_id, applied_on desc)` on
applications, `(user_id, created_at desc)` on imports and AI usage.

### Auth

- Passwords: scrypt (N=16384, r=8, p=1, 64-byte key, 16-byte salt), compared in constant time.
- Sessions: random 256-bit token in an `httpOnly`, `sameSite=lax`, `secure`-in-production cookie.
  The database stores only `sha256(token)`, so a database leak does not hand over live sessions.
  30-day expiry, checked on every request; logout deletes the row.
- API routes resolve the user from the session cookie, never from a body or query parameter.
  State-changing routes also check `Origin` against `Host`.

## Running it

```bash
npm install
cp .env.example .env.local      # optional; the defaults work
npm run db:migrate              # creates the schema
npm run db:seed                 # demo account with 26 synthetic applications
npm run dev                     # http://localhost:3000
```

Demo login: `demo@jobtracker.local` / `demo1234`.

The demo dataset in `db/seed-data.json` is synthetic: invented companies, roles and dates. Real
application history should live in `db/seed-data.local.json`, which is gitignored, and be loaded
with `npm run db:seed -- --data db/seed-data.local.json`.

To seed your own account instead:

```bash
npm run db:seed -- --email you@example.com --password 'your-password' --name "Your Name"
```

`npm run db:seed -- --reset` clears that account's applications first.

### Database

With no `DATABASE_URL` the app uses PGlite, a real Postgres engine compiled to WASM, persisted in
`.data/pglite`. Set `DATABASE_URL` to use any Postgres (Neon, Supabase, RDS, a local install):

```bash
DATABASE_URL=postgresql://user:pass@host:5432/jobtracker?sslmode=require npm run db:migrate
```

Both drivers run the same migrations and the same queries; only `src/lib/db.ts` knows which is
active. The trade-off: PGlite is a single connection, so transactions are serialised in-process.
That is fine for local development and wrong for production, which is why production uses a pool.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | production | Postgres connection string. Omit locally to use PGlite. |
| `PGLITE_DIR` | no | Where the local database lives. Default `.data/pglite`. |
| `AI_API_KEY` | no | Server-only key for the AI features. **Never** `NEXT_PUBLIC_`. |
| `AI_BASE_URL` | no | Default `https://api.openai.com/v1`. Any OpenAI-compatible endpoint works. |
| `AI_MODEL` | no | Default `gpt-4o-mini`. |
| `AI_HOURLY_LIMIT` | no | Model calls per user per hour. Default 30. |
| `FOLLOWUP_DAYS` | no | Days before a follow-up is offered. Default 7. |
| `GMAIL_CLIENT_ID` / `GMAIL_CLIENT_SECRET` / `GMAIL_REDIRECT_URI` | no | Enables the Gmail import. |

## AI: what it costs and what happens without it

Two calls exist, both server-side:

1. **Classification** — only runs when the deterministic parser is unsure. Roughly 800 input and
   80 output tokens per email. On `gpt-4o-mini` (about $0.15 per million input tokens and $0.60 per
   million output) that is well under $0.001 per email, so a hundred imports cost a few cents.
2. **Follow-up drafting** — about 300 input and 200 output tokens, again under a cent per draft.

Guard rails: a per-user hourly quota (`ai_usage` table), `max_tokens` caps (300 and 400), a 20-second
timeout, and JSON-only responses that are validated field by field. A model that returns a company
the email never mentioned, an invalid stage, or malformed JSON is discarded, not trusted. With
`AI_API_KEY` unset, classification falls back to the parser (and the review queue) and follow-ups
fall back to a template built from the application record. Every screen works with AI off.

## Gmail import (optional)

Off unless all three Gmail variables are set. To turn it on you need to create your own OAuth client:

1. In Google Cloud Console create a project, then **APIs & Services → Library → Gmail API → Enable**.
2. **OAuth consent screen**: External, add your own Google account as a test user.
3. **Credentials → Create credentials → OAuth client ID → Web application**. Authorised redirect URI:
   `http://localhost:3000/api/gmail/callback` for local, and
   `https://<your-app>.vercel.app/api/gmail/callback` for production.
4. Copy the client ID and secret into `GMAIL_CLIENT_ID` and `GMAIL_CLIENT_SECRET`, and set
   `GMAIL_REDIRECT_URI` to the matching callback URL.
5. Sign in, open **Import email**, and connect Gmail. "Scan Gmail now" reads the last 60 days of
   application mail and queues the job-related messages as import drafts.

Scope is `gmail.readonly`. Tokens live in `oauth_accounts`, never in the browser.

## Deploying

1. Push this repo to GitHub.
2. Create a Postgres database (Neon free tier is enough) and copy its connection string.
3. Import the repo on Vercel, add `DATABASE_URL` (and `AI_API_KEY` if you want AI) as environment
   variables, deploy.
4. Run the migrations once against the production database:
   `DATABASE_URL='postgres://…' npm run db:migrate` from your machine.

## Trade-offs, honestly

- **No ORM.** Hand-written SQL is more code but every query is reviewable and there is no hidden
  N+1. Migrations are plain files applied by a 40-line script.
- **No drag and drop.** Cards move with a select, which works on a phone and needs no dependency.
- **Parser is heuristic.** It is tuned for the templates that actually appear in an Indian job
  search; anything else goes to review with a confidence score rather than a guess.
- **The AI is a fallback, not the product.** It cannot invent a company or a date: an unsure result
  is queued for the user.
- **Rate limiting is per user, in Postgres.** Fine for one deployment; a shared store would be the
  next step if this were multi-tenant at scale.
- **No email sending.** Follow-ups are drafted for you to copy, so the app never sends mail as you.

## Next steps I would take

- Drag and drop with optimistic updates.
- Bulk import from a CSV export of an old spreadsheet.
- A weekly digest of stale applications.
- Playwright tests around the import flow and stage changes.
