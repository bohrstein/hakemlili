-- What Supabase provides and a bare Postgres does not, so migrations and tests meet the same world in both.
-- Safe to run more than once. Never applied to a hosted project.

do $$
begin
  if not exists (select from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;

create schema if not exists auth;

create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  email_confirmed_at timestamptz,
  created_at timestamptz not null default now()
);

-- Columns of Supabase's own table that the sign-up gate reads (0020): what the sign-in form asked for, and whether the
-- row is an anonymous session. A local stack has them already.
alter table auth.users add column if not exists raw_user_meta_data jsonb;
alter table auth.users add column if not exists is_anonymous boolean not null default false;
-- An address waiting to be confirmed, as Auth keeps it while an anonymous session takes one (0025).
alter table auth.users add column if not exists email_change text;

-- Only where Supabase's own are absent: a local Supabase stack already has the real ones.
do $$
begin
  if to_regprocedure('auth.uid()') is null then
    create function auth.uid() returns uuid language sql stable as $f$
      select coalesce(
        nullif(current_setting('request.jwt.claim.sub', true), ''),
        nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
      )::uuid
    $f$;
  end if;
  if to_regprocedure('auth.jwt()') is null then
    create function auth.jwt() returns jsonb language sql stable as $f$
      select coalesce(
        nullif(current_setting('request.jwt.claim', true), ''),
        nullif(current_setting('request.jwt.claims', true), '')
      )::jsonb
    $f$;
  end if;
  if to_regprocedure('auth.role()') is null then
    create function auth.role() returns text language sql stable as $f$
      select coalesce(
        nullif(current_setting('request.jwt.claim.role', true), ''),
        nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
      )
    $f$;
  end if;
end $$;

grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;

-- Supabase grants everything new in `public` to the API roles and relies on row-level security and explicit revokes.
-- Mirroring that here is what makes "anon can read nothing" a real test: a migration that forgets a revoke fails it.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
