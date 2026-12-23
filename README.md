# jobtracker

A job-application tracker that keeps itself up to date. Paste a confirmation or rejection email
and it becomes a card on a board; emails can also be pulled from Gmail. Follow-ups for the
applications that go quiet are drafted from that application's own details.

**Live demo:** https://job-tracker-ivory-rho.vercel.app
**Demo login:** `demo@jobtracker.local` / `demo1234` (the board is entirely made-up data)

The shared demo is the one account that signs in with a password, because anyone should be able to
open the public demo. Every other account is Google-only. The demo cannot connect an inbox, cannot
be reached through Google sign-in, and holds nothing but synthetic records.

![The board, grouped by stage](docs/board.png)

## What it does

- **A board by stage.** Applied, replied, interview, offer, rejected. Moving a card writes through
  the API and records an audit event, so the history is real rather than implied.
- **Sign in with Google.** Real accounts are created and opened with Google sign-in. The ID token is
  verified on the server against Google's keys, with issuer, audience, nonce and expiry checked, and
  accounts are matched on Google's subject ID rather than the email address. There are no passwords
  for real accounts to leak or reset.
- **Add an application** with company, role, stage, source, date, job link and notes. Every field
  is validated on the server; nothing from the browser is trusted.
- **Import an email.** Paste it and a deterministic parser recognises LinkedIn, Workday, Lever,
  Greenhouse, Naukri and Wellfound templates plus plain rejections and interview invitations. It
  extracts company, role, stage and date, shows its confidence and the signals it used, and you
  confirm or correct the draft before anything is saved.
- **Pull from Gmail (optional).** Connect a mailbox with the read-only scope, then scan: the scan
  first lists the mail it would use and saves nothing until you press the second button.
- **Follow-up drafts.** An application sitting at applied or replied for a week gets a short,
  specific nudge written from its own role, company, date and notes. Copy it and send it yourself;
  the app never sends mail as you.

![Reading a pasted email](docs/import.png)

## Stack

| Layer | Choice |
| --- | --- |
| Framework | Next.js 15 App Router, React 19, TypeScript in strict mode |
| Styling | Tailwind CSS |
| Database | Postgres, plain SQL and migrations (no ORM) |
| Local database | PGlite, Postgres in WASM, so `npm run dev` needs nothing installed |
| Auth | Google sign-in (OpenID Connect, verified server-side with `jose`), opaque session tokens stored hashed in the database |
| AI | any OpenAI-compatible chat endpoint, server-only, with a deterministic fallback |

The database layer is one small module with two drivers behind the same `query()` interface, so
every migration and every query is identical on PGlite and on real Postgres.

## How the import works

1. The parser reads the sender, subject and body and scores itself: template recognised, stage
   signal, company found, role found. High confidence goes straight to a draft; anything thin is
   marked for review instead of being guessed.
2. If a model is configured and the parser is unsure, the model is asked once for a strict JSON
   shape. A company the email never mentioned, an invalid stage or malformed JSON is discarded, not
   trusted.
3. The draft is written to `imported_emails`, not to the board. You see the fields, fix anything
   wrong, and press the button that turns it into a card.

Gmail import follows the same path. The scan is a dry run by default: it returns the subject,
sender, date, parsed stage and confidence for each mail it would use, and only a separate button
queues them as drafts. HTML-only mail is stripped to text first, because most application email
has no plain-text part.

The shared demo account is refused by the connect, callback and sync routes on the server, in every
mode, so a public login can never reach a real mailbox. A real user signs up with their own email.

## Run it locally

```bash
npm install
npm run db:migrate      # creates the schema in .data/pglite
npm run db:seed         # demo account with 26 synthetic applications
npm run dev             # http://localhost:3000
```

Sign in with Google, or log in as `demo@jobtracker.local` / `demo1234`. No database install, no API
key, no Google client is needed for the demo: with no `DATABASE_URL` the app uses PGlite, and with no `AI_API_KEY` the
follow-ups fall back to a plain template and the parser carries the import alone.

Point it at a real Postgres instead with `DATABASE_URL=postgresql://… npm run db:migrate`, then
`npm run db:seed`.

### Tests

```bash
npm run smoke           # end-to-end against a running server, saves screenshots
BASE_URL=https://your-deployment.vercel.app SHOT_DIR=/tmp/shots npm run smoke
npx tsx scripts/test-html-email.mjs   # html-only email through the reader and parser
```

The smoke test signs in, opens a card, drafts a follow-up, pastes an email, parses it and commits
it, and fails loudly if any step does not reach the expected screen.

## Environment

| Variable | Needed for |
| --- | --- |
| `DATABASE_URL` | Production Postgres. Unset means PGlite in `.data/pglite`. |
| `AI_API_KEY` | The model calls. Server-only, never `NEXT_PUBLIC_`. |
| `AI_BASE_URL` | Defaults to OpenAI; any OpenAI-compatible endpoint works. |
| `AI_MODEL` | Defaults to `gpt-4o-mini`. |
| `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET` | Google sign-in and the Gmail connect both use this client. |
| `GOOGLE_LOGIN_REDIRECT_URI` | The sign-in callback, `/api/auth/google/callback` on the deployed host. |
| `GMAIL_REDIRECT_URI` | The Gmail connect callback, `/api/gmail/callback`. |
| `DEMO_EMAILS` | Which accounts are treated as the public demo. Defaults to `demo@jobtracker.local`. |

`GET /api/health` reports the driver, applied migrations, row counts and whether AI and Gmail are
configured; `?probe=1` also makes one tiny model call and returns the provider status.

## Deploying

1. Create a Postgres database (Neon's free tier is enough) and run `DATABASE_URL=… npm run db:migrate`.
2. Import the repo on Vercel, set `DATABASE_URL` and, if you want the AI and Gmail features, the
   variables above, then deploy.
3. Seed the demo board with `DATABASE_URL=… npm run db:seed`.

For Gmail, the OAuth client needs the deployed callback URL exactly:
`https://<your-app>.vercel.app/api/gmail/callback`, with the `gmail.readonly` scope. Google shows
its unverified-app warning for a personal client; that is expected.

## Trade-offs, honestly

- **No ORM.** More code, but every query is visible and there is no hidden N+1.
- **The parser is heuristic.** It is tuned for the templates that actually show up in an Indian job
  search; anything else goes to review with a confidence score rather than a guess.
- **AI is a fallback, not the product.** It cannot invent a company or a date, and with no key
  every screen still works.
- **Rate limiting is per user, in Postgres.** Fine for one deployment; a shared store is the next
  step for multi-tenant scale.
- **No drag and drop.** Cards move with a button or a select, which works on a phone and needs no
  dependency.
- **No email sending.** Follow-ups are drafted for you to copy, so the app never writes to anyone
  on your behalf.

## What I would build next

- A weekly digest of applications that have gone quiet.
- Bulk import from an old spreadsheet.
- Drag and drop with optimistic updates.
