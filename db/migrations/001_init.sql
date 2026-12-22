-- 001_init.sql
-- Core schema for the job-application tracker.
-- IDs are UUIDs generated in the app (crypto.randomUUID), so no extension is required.

create table if not exists users (
  id            uuid primary key,
  email         text not null,
  name          text not null,
  password_hash text not null,
  created_at    timestamptz not null default now()
);
create unique index if not exists users_email_lower_unique on users (lower(email));

create table if not exists sessions (
  id         uuid primary key,
  user_id    uuid not null references users(id) on delete cascade,
  token_hash text not null unique,
  user_agent text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists sessions_user_idx on sessions (user_id);
create index if not exists sessions_expiry_idx on sessions (expires_at);

create table if not exists applications (
  id               uuid primary key,
  user_id          uuid not null references users(id) on delete cascade,
  company          text not null,
  role             text not null,
  stage            text not null default 'applied'
                     check (stage in ('applied', 'replied', 'interview', 'offer', 'rejected')),
  source           text not null default 'other',
  applied_on       date not null,
  last_activity_on date not null,
  job_url          text,
  notes            text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists applications_user_stage_idx on applications (user_id, stage);
create index if not exists applications_user_applied_idx on applications (user_id, applied_on desc);

create table if not exists application_events (
  id             uuid primary key,
  application_id uuid not null references applications(id) on delete cascade,
  user_id        uuid not null references users(id) on delete cascade,
  kind           text not null check (kind in ('created', 'stage_change', 'note', 'import', 'followup')),
  from_stage     text,
  to_stage       text,
  note           text,
  created_at     timestamptz not null default now()
);
create index if not exists application_events_app_idx on application_events (application_id, created_at desc);

create table if not exists imported_emails (
  id             uuid primary key,
  user_id        uuid not null references users(id) on delete cascade,
  application_id uuid references applications(id) on delete set null,
  subject        text,
  from_address   text,
  raw_text       text not null,
  parser         text not null check (parser in ('deterministic', 'ai', 'manual')),
  confidence     numeric(3, 2) not null default 0,
  status         text not null default 'parsed'
                   check (status in ('parsed', 'needs_review', 'imported', 'discarded')),
  extracted      jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now()
);
create index if not exists imported_emails_user_idx on imported_emails (user_id, created_at desc);

create table if not exists ai_usage (
  id            uuid primary key,
  user_id       uuid not null references users(id) on delete cascade,
  feature       text not null,
  model         text not null,
  input_tokens  integer not null default 0,
  output_tokens integer not null default 0,
  created_at    timestamptz not null default now()
);
create index if not exists ai_usage_user_time_idx on ai_usage (user_id, created_at desc);

create table if not exists oauth_accounts (
  id            uuid primary key,
  user_id       uuid not null references users(id) on delete cascade,
  provider      text not null,
  email         text,
  access_token  text not null,
  refresh_token text,
  expires_at    timestamptz,
  created_at    timestamptz not null default now(),
  unique (user_id, provider)
);
