-- 0019 Organization keys (task P2-07, D-044). A key an owner or an admin makes for the organization, for the command
-- line and coding agents: shown once, kept only as its SHA-256, acting as a member of the organization with a role
-- (editor or viewer), within a daily budget of calls, until it is revoked.
--
-- A key is its own member: it has an id of its own (`member_id`), which is never a person's and never signs in, and the
-- membership helpers count a live key of the organization as a member with its role. A call with a key goes through
-- two functions: `api_open` (definer) checks the key, counts the call and names the key's member; `api_call` (invoker)
-- runs one function of a short list as that member, under the `authenticated` role, so row-level security and every
-- role check apply to it exactly as to a person. No secret enters an app (D-003): the key is checked here.

-- ── keys ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

create table if not exists public.org_keys (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  role text not null check (role in ('editor', 'viewer')),
  -- Who the key acts as: an id of its own, never a person's.
  member_id uuid not null unique default gen_random_uuid(),
  -- The key itself is never kept: its SHA-256 in hex, and its first characters to tell keys apart in a list.
  hash text not null unique check (hash ~ '^[0-9a-f]{64}$'),
  prefix text not null check (prefix ~ '^hk_[0-9a-f]{8}$'),
  daily_limit integer not null default 1000 check (daily_limit between 1 and 100000),
  created_by uuid,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index if not exists org_keys_org on public.org_keys (org_id);

-- Calls a key made on a day (UTC), for its budget.
create table if not exists public.org_key_days (
  key_id uuid not null references public.org_keys (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  day date not null,
  calls integer not null default 0 check (calls >= 0),
  primary key (key_id, day)
);

alter table public.org_keys enable row level security;
alter table public.org_key_days enable row level security;
drop policy if exists org_keys_read on public.org_keys;
create policy org_keys_read on public.org_keys for select to authenticated using (private.has_role(org_id, 'admin'));
drop policy if exists org_key_days_read on public.org_key_days;
create policy org_key_days_read on public.org_key_days for select to authenticated using (private.has_role(org_id, 'admin'));

-- ── membership: a live key is a member with its role ─────────────────────────────────────────────────────────────────

-- 0001's, with a key's member counted.
create or replace function private.is_member(p_org uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.org_members m where m.org_id = p_org and m.user_id = (select auth.uid()))
      or exists (select 1 from public.org_keys k where k.org_id = p_org and k.member_id = (select auth.uid()) and k.revoked_at is null)
$$;

-- 0001's, with a key's member counted at the key's role.
create or replace function private.has_role(p_org uuid, p_min_role text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.role_rank(p_min_role) > 0 and (
    exists (
      select 1 from public.org_members m
      where m.org_id = p_org and m.user_id = (select auth.uid()) and private.role_rank(m.role) >= private.role_rank(p_min_role)
    )
    or exists (
      select 1 from public.org_keys k
      where k.org_id = p_org and k.member_id = (select auth.uid()) and k.revoked_at is null
        and private.role_rank(k.role) >= private.role_rank(p_min_role)
    )
  )
$$;

-- ── the console: an owner or an admin makes, lists and revokes keys ──────────────────────────────────────────────────

-- A new key: returned once, with its id. Only its hash is kept. A key is made by a person: a key is never an admin
-- (its role is editor or viewer), so it can neither make nor revoke one. The table's checks refuse a role, name or
-- limit out of bounds (23514); a missing one is refused here, as the same refusal.
create or replace function public.console_key_create(p_org uuid, p_name text, p_role text, p_daily_limit integer default 1000) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_key text;
  v_id uuid;
begin
  if not private.has_role(p_org, 'admin') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_role is null or p_name is null or p_daily_limit is null then
    raise exception 'a name, a role and a daily limit' using errcode = '22023';
  end if;
  -- Two version 4 UUIDs from the server's strong random source: 244 random bits.
  v_key := 'hk_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.org_keys (org_id, name, role, hash, prefix, daily_limit, created_by)
  values (p_org, btrim(p_name), p_role, encode(sha256(convert_to(v_key, 'UTF8')), 'hex'), left(v_key, 11), p_daily_limit, auth.uid())
  returning id into v_id;
  perform private.audit(p_org, 'key.create', v_id::text, jsonb_build_object('name', btrim(p_name), 'role', p_role, 'daily_limit', p_daily_limit));
  return jsonb_build_object('id', v_id, 'key', v_key);
end $$;

-- The organization's keys, without their hashes: who made each, how much it is used, whether it still works.
create or replace function public.console_keys(p_org uuid)
returns table (id uuid, name text, role text, prefix text, daily_limit integer, used_today integer, created_by text, created_at timestamptz, last_used_at timestamptz, revoked_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select k.id, k.name, k.role, k.prefix, k.daily_limit,
    coalesce((select d.calls from public.org_key_days d where d.key_id = k.id and d.day = (now() at time zone 'utc')::date), 0),
    (select lower(u.email) from auth.users u where u.id = k.created_by), k.created_at, k.last_used_at, k.revoked_at
  from public.org_keys k
  where k.org_id = p_org and private.has_role(p_org, 'admin')
  order by k.revoked_at is not null, k.created_at desc
$$;

-- A key stops working at once, for good.
create or replace function public.console_key_revoke(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
begin
  select k.org_id into v_org from public.org_keys k where k.id = p_id;
  if v_org is null or not private.has_role(v_org, 'admin') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.org_keys set revoked_at = now() where id = p_id and revoked_at is null;
  perform private.audit(v_org, 'key.revoke', p_id::text);
end $$;

-- ── a call with a key ────────────────────────────────────────────────────────────────────────────────────────────────

-- Checks a key and counts its call against the day's budget. The key's member, organization and role, or a refusal:
-- 28000 for a key that is not a live key, HK429 over the day's budget. Called by `api_call`, and by a visitor holding a
-- key to learn what it is (`hakemli whoami`).
create or replace function public.api_open(p_key text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  k public.org_keys%rowtype;
  v_calls integer;
begin
  if p_key is null or p_key !~ '^hk_[0-9a-f]{64}$' then
    raise exception 'not a key' using errcode = '28000';
  end if;
  select * into k from public.org_keys where hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex') and revoked_at is null;
  if k.id is null then
    raise exception 'not a key' using errcode = '28000';
  end if;
  insert into public.org_key_days as d (key_id, org_id, day, calls) values (k.id, k.org_id, (now() at time zone 'utc')::date, 1)
  on conflict (key_id, day) do update set calls = d.calls + 1
  returning calls into v_calls;
  if v_calls > k.daily_limit then
    raise exception 'over the day''s budget' using errcode = 'HK429';
  end if;
  update public.org_keys set last_used_at = now() where id = k.id;
  return jsonb_build_object('member', k.member_id, 'org', k.org_id, 'slug', (select o.slug from public.organizations o where o.id = k.org_id),
    'role', k.role, 'name', k.name, 'daily_limit', k.daily_limit, 'used_today', v_calls);
end $$;

-- What a key may call: the console's functions for data, studies and results, read or written as its role allows. Not
-- members, invitations or keys; not connections' setup, reports or links (the web server's to make); never the desk:
-- a key answers no task.
create or replace function public.api_functions() returns text[]
language sql immutable set search_path = ''
as $$
  select array[
    'console_connections', 'console_connection',
    'console_datasets', 'console_dataset', 'console_dataset_create', 'console_dataset_variants',
    'console_fields', 'console_field_values', 'console_fields_confirm', 'console_items',
    'console_imports', 'console_import', 'console_import_problems',
    'console_import_begin', 'console_import_items', 'console_import_finish', 'console_import_fail',
    'console_slices', 'console_slice_items', 'console_slice_preview', 'console_slice_save', 'console_slice_freeze',
    'console_studies', 'console_study', 'console_study_validate', 'console_study_preview', 'console_study_save',
    'console_study_publish', 'console_study_set_status', 'console_insight'
  ]
$$;

-- Runs one function of `api_functions` as the key's member, with arguments by name, and answers as the API would: a
-- set as an array of rows, a value as it is, nothing as null. Invoker on purpose: the function asked for runs under the
-- `authenticated` role with the key's member as the caller, so its own checks and the tables' policies decide.
create or replace function public.api_call(p_key text, p_function text, p_args jsonb default '{}') returns jsonb
language plpgsql set search_path = ''
as $$
declare
  v_opened jsonb := public.api_open(p_key);
  v_role text := current_user;
  v_claims text := current_setting('request.jwt.claims', true);
  v_sub text := current_setting('request.jwt.claim.sub', true);
  v_proc oid;
  v_retset boolean;
  v_void boolean;
  v_call text;
  v_result jsonb;
begin
  if p_function is null or not (p_function = any (public.api_functions())) then
    raise exception 'not a function a key may call' using errcode = '42501';
  end if;
  -- Arguments by name: an array or a scalar is refused below by `jsonb_object_keys` itself, with the same 22023.
  p_args := coalesce(p_args, '{}');
  -- The one function of that name in the public schema (an overloaded name is not a key's to call).
  select (array_agg(p.oid))[1] into v_proc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = p_function
  having count(*) = 1;
  if v_proc is null then
    raise exception 'not a function a key may call' using errcode = '42501';
  end if;
  -- Every argument named must be one of the function's inputs; each is cast to its declared type.
  if exists (select 1 from jsonb_object_keys(p_args) a
      where not a = any (coalesce((select p.proargnames[1:p.pronargs] from pg_proc p where p.oid = v_proc), array[]::text[]))) then
    raise exception 'an argument the function does not take' using errcode = '22023';
  end if;
  -- And every input must be named (no listed function has a default): a call short of one is the caller's mistake, not
  -- a missing function.
  if exists (select 1 from pg_proc p, unnest(p.proargnames[1:p.pronargs]) as r(name)
      where p.oid = v_proc and not p_args ? r.name) then
    raise exception 'an argument the function needs' using errcode = '22023';
  end if;
  select p.proretset, p.prorettype = 'void'::regtype,
    format('public.%I(%s)', p.proname, coalesce(string_agg(
      case when format_type(a.typ, null) in ('jsonb', 'json') then format('%I => $1 -> %L', a.name, a.name)
        else format('%I => ($1 ->> %L)::%s', a.name, a.name, format_type(a.typ, null)) end, ', ' order by a.n) filter (where a.name is not null), ''))
  into v_retset, v_void, v_call
  from pg_proc p
  left join lateral unnest(p.proargnames[1:p.pronargs], p.proargtypes::oid[]) with ordinality as a(name, typ, n) on p_args ? a.name
  where p.oid = v_proc
  group by p.proname, p.proretset, p.prorettype;

  -- As the key's member, under the role a signed-in person has.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_opened ->> 'member', 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_opened ->> 'member', true);
  set local role authenticated;
  if v_retset then
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]'') from %s x', v_call) using p_args into v_result;
  elsif v_void then
    execute format('select %s', v_call) using p_args;
    v_result := null;
  else
    execute format('select to_jsonb(%s)', v_call) using p_args into v_result;
  end if;
  -- Back to the caller as it came.
  execute format('set local role %I', v_role);
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
  return v_result;
end $$;

-- ── grants ───────────────────────────────────────────────────────────────────────────────────────────────────────────

revoke all on public.org_keys, public.org_key_days from public, anon, authenticated;
grant select on public.org_keys, public.org_key_days to authenticated;

revoke execute on function public.console_key_create(uuid, text, text, integer), public.console_keys(uuid), public.console_key_revoke(uuid),
  public.api_open(text), public.api_functions(), public.api_call(text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.console_key_create(uuid, text, text, integer), public.console_keys(uuid), public.console_key_revoke(uuid) to authenticated;
-- A key is all a visitor needs: these check it themselves.
grant execute on function public.api_open(text), public.api_functions(), public.api_call(text, text, jsonb) to anon, authenticated;
