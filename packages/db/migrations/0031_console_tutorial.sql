-- Hakemli 0031: console tutorial.
--
-- A per-user record of when the console tour was first seen. NOT tenant: a person's, not an organization's.
-- Running this file again changes nothing.

create table if not exists public.console_tutorials (
  user_id uuid primary key references auth.users (id) on delete cascade,
  tutorial_seen_at timestamptz not null
);

alter table public.console_tutorials enable row level security;

drop policy if exists console_tutorials_own on public.console_tutorials;
create policy console_tutorials_own on public.console_tutorials
  for select to authenticated using (user_id = (select auth.uid()));

grant select on public.console_tutorials to authenticated;

-- True when the caller has already seen the tutorial.
create or replace function public.console_my_tutorial_seen() returns boolean
language sql stable set search_path = ''
as $$
  select exists (select 1 from public.console_tutorials where user_id = (select auth.uid()))
$$;

-- Record that the caller has seen the tutorial. Idempotent: a second call does not add a row.
create or replace function public.console_tutorial_mark_seen() returns void
language sql security definer set search_path = ''
as $$
  insert into public.console_tutorials (user_id, tutorial_seen_at)
  values ((select auth.uid()), now())
  on conflict (user_id) do nothing
$$;

revoke execute on function public.console_my_tutorial_seen(), public.console_tutorial_mark_seen() from public, anon, authenticated;
grant execute on function public.console_my_tutorial_seen(), public.console_tutorial_mark_seen() to authenticated;
