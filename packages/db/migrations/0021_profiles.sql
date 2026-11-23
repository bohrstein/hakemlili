-- Hakemli 0021: a reviewer's profile, the texts they accept, and when they are ready to take a task (P1B-02, D-046).
--
-- A profile is self-declared and whole: birth year, gender, province, education, occupation. It is used only in
-- aggregate, never shown below five people (docs/architecture/security.md, "Personal data"); a company never reads
-- these tables. A reviewer accepts three texts, each in a version: the reviewer agreement, the privacy notice and the
-- explicit consent to process the profile. A new version of a text means everyone accepts it again. Withdrawing the
-- consent to the profile removes the profile. A person is ready when they have an account (not an anonymous session),
-- a whole profile, and a live acceptance of each current text; only a ready person takes a paid task (`P1B-03`).
--
-- Codes are core's (`packages/core/src/reviewer`); a test keeps the lists here equal to core's.
--
-- Rules followed (docs/engineering/database.md): idempotent; the tables of a person carry no org_id and are listed with
-- their reason in the schema test; a person reads their own rows and writes them only through these functions; definer
-- functions with an empty search_path, checking the caller first.

-- ── tables ───────────────────────────────────────────────────────────────────────────────────────────────────────────

create table if not exists public.reviewer_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  birth_year integer not null check (birth_year between 1900 and 2100),
  gender text not null check (gender in ('female', 'male', 'other', 'undisclosed')),
  city text not null check (city ~ '^(0[1-9]|[1-7][0-9]|8[01])$'),
  education text not null check (education in ('primary', 'middle', 'high_school', 'associate', 'bachelor', 'master', 'doctorate')),
  occupation text not null check (occupation in (
    'student', 'technology', 'design', 'marketing_media', 'education', 'health', 'finance', 'public_sector',
    'sales_service', 'manufacturing', 'self_employed', 'retired', 'not_working', 'other'
  )),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One row per acceptance. A withdrawal stamps the row; nothing is deleted, so the record of what was agreed stays.
create table if not exists public.consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('terms', 'privacy', 'demographics')),
  version text not null check (version ~ '^[a-z0-9][a-z0-9.-]{0,31}$'),
  accepted_at timestamptz not null default now(),
  withdrawn_at timestamptz,
  check (withdrawn_at is null or withdrawn_at >= accepted_at)
);
create index if not exists consents_person on public.consents (user_id, kind);
-- At most one live acceptance of a text by a person.
create unique index if not exists consents_one_live on public.consents (user_id, kind) where withdrawn_at is null;

-- What a person asked of us about their data: for now, that their account be deleted. Ops act on it once the retention
-- rules exist (plan/open-questions.md, "Processes not written yet").
create table if not exists public.reviewer_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('delete')),
  created_at timestamptz not null default now(),
  done_at timestamptz
);
create unique index if not exists reviewer_requests_one_open on public.reviewer_requests (user_id, kind) where done_at is null;

alter table public.reviewer_profiles enable row level security;
alter table public.consents enable row level security;
alter table public.reviewer_requests enable row level security;

-- ── policies: a person reads their own rows, nobody else's ───────────────────────────────────────────────────────────

drop policy if exists reviewer_profiles_own on public.reviewer_profiles;
create policy reviewer_profiles_own on public.reviewer_profiles for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists consents_own on public.consents;
create policy consents_own on public.consents for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists reviewer_requests_own on public.reviewer_requests;
create policy reviewer_requests_own on public.reviewer_requests for select to authenticated using (user_id = (select auth.uid()));

-- ── helpers ──────────────────────────────────────────────────────────────────────────────────────────────────────────

-- The texts a person must have accepted, in their current version. A new text is a new migration redefining this, and
-- core's CURRENT_CONSENTS with it.
create or replace function private.current_consents() returns table (kind text, version text)
language sql immutable set search_path = ''
as $$
  values ('terms', 'draft-1'), ('privacy', 'draft-1'), ('demographics', 'draft-1')
$$;

-- A person with an account: signed in, and not an anonymous session. Reads auth.users, which no client may.
create or replace function private.has_account(p_user uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from auth.users u where u.id = p_user and not coalesce(u.is_anonymous, false) and u.email is not null)
$$;

-- Ready to take a task: an account, a whole profile, and a live acceptance of each current text.
create or replace function private.reviewer_ready(p_user uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_user is not null
    and private.has_account(p_user)
    and exists (select 1 from public.reviewer_profiles p where p.user_id = p_user)
    and not exists (
      select 1 from private.current_consents() c
      where not exists (
        select 1 from public.consents a
        where a.user_id = p_user and a.kind = c.kind and a.version = c.version and a.withdrawn_at is null
      )
    )
$$;

-- The caller, refused unless they have an account.
create or replace function private.account_caller() returns uuid
language plpgsql stable set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null or not private.has_account(v_user) then
    raise exception 'an account is needed' using errcode = '42501';
  end if;
  return v_user;
end $$;

-- ── what the reviewer app calls ──────────────────────────────────────────────────────────────────────────────────────

-- The caller's profile (or null), every acceptance they made, the current versions, and whether they are ready.
create or replace function public.reviewer_profile() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_user uuid := private.account_caller();
begin
  return jsonb_build_object(
    'profile', (
      select jsonb_build_object('birth_year', p.birth_year, 'gender', p.gender, 'city', p.city, 'education', p.education,
                                'occupation', p.occupation, 'updated_at', p.updated_at)
      from public.reviewer_profiles p where p.user_id = v_user
    ),
    'consents', coalesce((
      select jsonb_agg(jsonb_build_object('kind', c.kind, 'version', c.version, 'accepted_at', c.accepted_at, 'withdrawn_at', c.withdrawn_at)
                       order by c.accepted_at desc, c.kind)
      from public.consents c where c.user_id = v_user
    ), '[]'::jsonb),
    'current', (select jsonb_object_agg(c.kind, c.version) from private.current_consents() c),
    'delete_requested', exists (select 1 from public.reviewer_requests r where r.user_id = v_user and r.kind = 'delete' and r.done_at is null),
    'ready', private.reviewer_ready(v_user)
  );
end $$;

-- Writes the caller's whole profile. The consent to process it must be live first: a profile is never kept without it.
-- The birth year makes an adult of at most a hundred, counted in years as the year alone allows.
create or replace function public.reviewer_profile_save(
  p_birth_year integer, p_gender text, p_city text, p_education text, p_occupation text
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := private.account_caller();
  v_year integer := extract(year from now() at time zone 'utc')::integer;
begin
  if not exists (
    select 1 from public.consents a join private.current_consents() c on c.kind = a.kind and c.version = a.version
    where a.user_id = v_user and a.kind = 'demographics' and a.withdrawn_at is null
  ) then
    raise exception 'the consent to the profile comes first' using errcode = '42501';
  end if;
  if p_birth_year is null or p_birth_year > v_year - 18 or p_birth_year < v_year - 100 then
    raise exception 'an adult of at most a hundred' using errcode = '22023';
  end if;
  insert into public.reviewer_profiles (user_id, birth_year, gender, city, education, occupation)
  values (v_user, p_birth_year, p_gender, p_city, p_education, p_occupation)
  on conflict (user_id) do update set
    birth_year = excluded.birth_year, gender = excluded.gender, city = excluded.city, education = excluded.education,
    occupation = excluded.occupation, updated_at = now();
exception
  when check_violation or not_null_violation then
    raise exception 'a code outside the lists' using errcode = '22023';
end $$;

-- Accepts the current version of a text. The page must show the text it sends the version of: an older or unknown
-- version is refused, so nobody accepts words they were not shown. Accepting again what is live changes nothing.
create or replace function public.reviewer_consent_accept(p_kind text, p_version text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := private.account_caller();
begin
  if not exists (select 1 from private.current_consents() c where c.kind = p_kind and c.version = p_version) then
    raise exception 'not the current text' using errcode = '22023';
  end if;
  if exists (select 1 from public.consents a where a.user_id = v_user and a.kind = p_kind and a.version = p_version and a.withdrawn_at is null) then
    return;
  end if;
  -- A live acceptance of an older version of the same text gives way to the new one.
  update public.consents set withdrawn_at = now() where user_id = v_user and kind = p_kind and withdrawn_at is null;
  insert into public.consents (user_id, kind, version) values (v_user, p_kind, p_version);
end $$;

-- Withdraws the caller's live acceptance of a text. Withdrawing the consent to the profile deletes the profile. Either
-- way the person is no longer ready, until they accept again.
create or replace function public.reviewer_consent_withdraw(p_kind text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := private.account_caller();
begin
  if p_kind is null or p_kind not in ('terms', 'privacy', 'demographics') then
    raise exception 'a known text' using errcode = '22023';
  end if;
  update public.consents set withdrawn_at = now() where user_id = v_user and kind = p_kind and withdrawn_at is null;
  if p_kind = 'demographics' then
    delete from public.reviewer_profiles where user_id = v_user;
  end if;
end $$;

-- Records that the caller asks for their account to be deleted. Asking again while one is open changes nothing.
create or replace function public.reviewer_request_delete() returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := private.account_caller();
begin
  insert into public.reviewer_requests (user_id, kind) values (v_user, 'delete') on conflict do nothing;
end $$;

-- The reviewer app's whoami, now with whether the caller is ready (0020 gave the rest).
create or replace function public.reviewer_whoami() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_row record;
begin
  if v_user is null then
    raise exception 'signed out' using errcode = '42501';
  end if;
  select u.email, u.email_confirmed_at, coalesce(u.is_anonymous, false) as anonymous into v_row from auth.users u where u.id = v_user;
  if not found then
    raise exception 'signed out' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'user_id', v_user,
    'email', case when v_row.email_confirmed_at is not null then lower(v_row.email::text) end,
    'anonymous', v_row.anonymous,
    'member', exists (select 1 from public.org_members m where m.user_id = v_user),
    'ready', private.reviewer_ready(v_user)
  );
end $$;

-- ── grants ───────────────────────────────────────────────────────────────────────────────────────────────────────────

revoke all on public.reviewer_profiles, public.consents, public.reviewer_requests from public, anon, authenticated;
grant select on public.reviewer_profiles, public.consents, public.reviewer_requests to authenticated;

revoke execute on function private.current_consents(), private.has_account(uuid), private.reviewer_ready(uuid), private.account_caller()
  from public, anon, authenticated;
revoke execute on function
  public.reviewer_profile(), public.reviewer_profile_save(integer, text, text, text, text),
  public.reviewer_consent_accept(text, text), public.reviewer_consent_withdraw(text), public.reviewer_request_delete(),
  public.reviewer_whoami()
  from public, anon, authenticated;
grant execute on function
  public.reviewer_profile(), public.reviewer_profile_save(integer, text, text, text, text),
  public.reviewer_consent_accept(text, text), public.reviewer_consent_withdraw(text), public.reviewer_request_delete(),
  public.reviewer_whoami()
  to authenticated;
