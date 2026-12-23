-- 003_google_signin.sql
-- Google sign-in. Accounts created through Google carry the subject Google
-- issued for them, so a later sign-in matches the same account even if the
-- person changes their Google address. Password hashes stay for the demo
-- account, which is the one account that still signs in with a password.

alter table users add column if not exists auth_provider text not null default 'password';
alter table users add column if not exists google_sub text;

create unique index if not exists users_google_sub_unique on users (google_sub) where google_sub is not null;
