-- 002: seed bookkeeping. The seed script writes one row so a re-run is a no-op.
create table if not exists seed_runs (
  id         uuid primary key,
  label      text not null,
  created_at timestamptz not null default now()
);
