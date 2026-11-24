-- Hakemli 0025: a study open to a public link, answered with or without an account (P1B-12, D-046).
--
-- An editor opens a study to a link (`{kind: link}`) and makes link tokens: `/t/<token>`, 160 bits, shown once and kept
-- as a hash. Whoever holds a live token may take the study: a person with an account, or a visitor as an anonymous
-- session (Supabase anonymous sign-in, admitted while `public_tests` is open, 0020). Opening the link records the
-- visitor (`link_visitors`); an anonymous visitor may give an age range and a gender, which become their answers'
-- segment (0024). Answers through a link are never paid (no reward), are counted as `anonymous` or `reviewer` in
-- results, and a link may cap how many tasks one person takes.
--
-- A visitor without any session may only peek at a live link: the study's name, its organization and how long it
-- takes. Every token that opens nothing (unknown, revoked, a study not published) gets the same answer.
--
-- Rules followed (docs/engineering/database.md): idempotent; tenant tables with org_id and RLS; definer functions with
-- an empty search_path, checking the caller first; the visitor-callable function is listed in the schema test.

-- ── the audience ─────────────────────────────────────────────────────────────────────────────────────────────────────

-- 0022's, with a public link.
create or replace function private.audience_ok(p_audience jsonb) returns boolean
language sql immutable set search_path = ''
as $$
  select coalesce(p_audience = '{"kind": "internal"}'
    or p_audience = '{"kind": "link"}'
    or (private.has_keys(p_audience, array['kind', 'panel'], array['kind', 'panel'])
      and p_audience ->> 'kind' = 'panel'
      and jsonb_typeof(p_audience -> 'panel') = 'string'
      and (p_audience ->> 'panel') ~ '^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$'), false)
$$;

create or replace function private.study_spec_problem(p_spec jsonb, p_layout text) returns text
language plpgsql immutable set search_path = ''
as $$
declare
  v_grouping jsonb := p_spec -> 'grouping';
  v_pairing jsonb := p_spec -> 'pairing';
begin
  if not private.has_keys(p_spec, array['name', 'language', 'dataset', 'slice', 'form', 'pairing', 'audience',
      'estimate', 'reward', 'responses_per_task', 'response_mode', 'grouping', 'seed'], array['name', 'dataset', 'slice', 'form']) then
    return 'spec';
  end if;
  if jsonb_typeof(p_spec -> 'name') <> 'string' or length(p_spec ->> 'name') not between 1 and 120
    or (p_spec ->> 'name') ~ E'^[ \t\n\r]|[ \t\n\r]$' then
    return 'name';
  end if;
  if p_spec ? 'language' and (p_spec -> 'language') not in ('"tr"', '"en"') then return 'language'; end if;
  if jsonb_typeof(p_spec -> 'dataset') <> 'string' or (p_spec ->> 'dataset') !~ '^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$' then
    return 'dataset';
  end if;
  if not (case jsonb_typeof(p_spec -> 'slice')
      when 'string' then length(p_spec ->> 'slice') between 1 and 80
      when 'object' then private.slice_definition_problem(p_spec -> 'slice') is null
      else false end) then
    return 'slice';
  end if;
  if jsonb_typeof(p_spec -> 'form') <> 'object' then return 'form'; end if;
  if p_spec ? 'pairing' and not (private.has_keys(v_pairing, array['compare', 'all_pairs', 'hidden_reference'], array[]::text[])
      and (v_pairing ? 'compare') <> (v_pairing ? 'all_pairs')
      and (not v_pairing ? 'all_pairs' or v_pairing -> 'all_pairs' = 'true')
      and (not v_pairing ? 'compare' or (jsonb_typeof(v_pairing -> 'compare') = 'array' and jsonb_array_length(v_pairing -> 'compare') between 2 and 8
        and not exists (select 1 from jsonb_array_elements(v_pairing -> 'compare') v
          where jsonb_typeof(v) <> 'string' or length(v #>> '{}') not between 1 and 100)
        and (select count(distinct v) from jsonb_array_elements(v_pairing -> 'compare') v) = jsonb_array_length(v_pairing -> 'compare')))
      -- The hidden reference is one of the items shown: one of the named variants.
      -- (`compare` holds strings only, so a hidden reference of another type is never in it.)
      and (not v_pairing ? 'hidden_reference' or (jsonb_typeof(v_pairing -> 'compare') = 'array' and (v_pairing -> 'compare') @> jsonb_build_array(v_pairing -> 'hidden_reference')))) then
    return 'pairing';
  end if;
  if p_spec ? 'audience' and not private.audience_ok(p_spec -> 'audience') then return 'audience'; end if;
  -- A panel study is a queue of independent answers: no groups to hold and no shared decision (D-046).
  if p_spec -> 'audience' ->> 'kind' in ('panel', 'link') and (p_spec ? 'grouping' or p_spec -> 'response_mode' = '"shared"') then
    return 'audience';
  end if;
  -- A panel study pays a fixed reward per task, in whole kuruş up to 1,000 TL, and freezes its estimate (P1B-05); no
  -- other study carries either.
  if p_spec ? 'reward' and not (private.has_keys(p_spec -> 'reward', array['per_task_minor', 'currency'], array['per_task_minor', 'currency'])
      and private.is_json_int(p_spec -> 'reward' -> 'per_task_minor', 1, 100000) and p_spec -> 'reward' -> 'currency' = '"TRY"') then
    return 'reward';
  end if;
  if p_spec ? 'estimate' and not (private.has_keys(p_spec -> 'estimate', array['seconds_per_task'], array['seconds_per_task'])
      and private.is_json_int(p_spec -> 'estimate' -> 'seconds_per_task', 1, 3600)) then
    return 'estimate';
  end if;
  if coalesce(p_spec -> 'audience' ->> 'kind' = 'panel', false) <> (p_spec ? 'reward') then return 'reward'; end if;
  -- A study open to a public link freezes its estimate too, to tell a visitor how long it takes; it pays nothing.
  if p_spec ? 'estimate' and not coalesce(p_spec -> 'audience' ->> 'kind' in ('panel', 'link'), false) then return 'estimate'; end if;
  if p_spec ? 'responses_per_task' and not private.is_json_int(p_spec -> 'responses_per_task', 1, 20) then return 'responses_per_task'; end if;
  if p_spec ? 'response_mode' and (p_spec -> 'response_mode') not in ('"independent"', '"shared"') then return 'response_mode'; end if;
  -- One live decision per task: there is no second reviewer to ask.
  if p_spec -> 'response_mode' = '"shared"' and coalesce((p_spec ->> 'responses_per_task')::numeric, 1) <> 1 then return 'responses_per_task'; end if;
  if p_spec ? 'grouping' and not (private.has_keys(v_grouping, array['size', 'seed', 'balance_by'], array['size'])
      and private.is_json_int(v_grouping -> 'size', 1, 1000)
      and (not v_grouping ? 'seed' or (jsonb_typeof(v_grouping -> 'seed') = 'string' and length(v_grouping ->> 'seed') between 1 and 100))
      and (not v_grouping ? 'balance_by' or (jsonb_typeof(v_grouping -> 'balance_by') = 'array'
        and jsonb_array_length(v_grouping -> 'balance_by') between 1 and 5
        and not exists (select 1 from jsonb_array_elements(v_grouping -> 'balance_by') k
          where jsonb_typeof(k) <> 'string' or (k #>> '{}') !~ '^[A-Za-z_][A-Za-z0-9_.-]{0,63}$')
        and (select count(distinct k) from jsonb_array_elements(v_grouping -> 'balance_by') k) = jsonb_array_length(v_grouping -> 'balance_by')))) then
    return 'grouping';
  end if;
  if p_spec ? 'seed' and (jsonb_typeof(p_spec -> 'seed') <> 'string' or length(p_spec ->> 'seed') not between 1 and 100) then return 'seed'; end if;
  if p_layout = 'single' and p_spec ? 'pairing' then return 'pairing'; end if;
  if p_layout in ('pair', 'set') and not p_spec ? 'pairing' then return 'pairing'; end if;
  -- A pair compares two; a set shows named variants, three at least (how many exactly: `set_pairing_mismatch`).
  if p_layout = 'pair' and v_pairing ? 'compare' and jsonb_array_length(v_pairing -> 'compare') <> 2 then return 'pairing'; end if;
  if p_layout = 'set' and (not v_pairing ? 'compare' or jsonb_array_length(v_pairing -> 'compare') < 3) then return 'pairing'; end if;
  return null;
end $$;

-- ── links and visitors ───────────────────────────────────────────────────────────────────────────────────────────────

create table if not exists public.study_links (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  study_id uuid not null references public.studies (id) on delete cascade,
  hash text not null unique check (hash ~ '^[0-9a-f]{64}$'),
  prefix text not null,
  per_person_cap integer check (per_person_cap between 1 and 10000),
  revoked_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists study_links_study on public.study_links (study_id);

create table if not exists public.link_visitors (
  study_id uuid not null references public.studies (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  link_id uuid references public.study_links (id) on delete set null,
  age text check (age in ('18-24', '25-34', '35-44', '45-54', '55-64', '65+')),
  gender text check (gender in ('female', 'male', 'other', 'undisclosed')),
  opened_at timestamptz not null default now(),
  primary key (study_id, user_id)
);

alter table public.study_links enable row level security;
alter table public.link_visitors enable row level security;

-- Members read their studies' links (hashes, never tokens). A visitor reads only their own visit.
drop policy if exists study_links_read on public.study_links;
create policy study_links_read on public.study_links for select to authenticated using (private.is_member(org_id));
drop policy if exists link_visitors_own on public.link_visitors;
create policy link_visitors_own on public.link_visitors for select to authenticated using (user_id = (select auth.uid()));

-- The live link a token opens, with its study, if the study takes answers. Null otherwise, whatever the reason.
create or replace function private.live_study_link(p_token text) returns public.study_links
language sql stable security definer set search_path = ''
as $$
  select l.* from public.study_links l join public.studies s on s.id = l.study_id
  where l.hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
    and l.revoked_at is null and s.status = 'published' and s.audience = '{"kind": "link"}'
$$;

-- ── what the console calls ───────────────────────────────────────────────────────────────────────────────────────────

-- A new token for a study open to a link, shown once. Editors and up. `p_cap`: at most this many tasks a person.
create or replace function public.console_study_link_create(p_study uuid, p_cap integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  s public.studies%rowtype;
  v_token text := lower(private.code_chars(32));
  v_id uuid;
begin
  select * into s from public.studies where id = p_study;
  if s.id is null or not private.has_role(s.org_id, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if s.audience <> '{"kind": "link"}' then
    raise exception 'the study is not open to a link' using errcode = '22023';
  end if;
  if p_cap is not null and p_cap not between 1 and 10000 then
    raise exception 'a cap in range' using errcode = '22023';
  end if;
  insert into public.study_links (org_id, study_id, hash, prefix, per_person_cap, created_by)
  values (s.org_id, s.id, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), left(v_token, 6), p_cap, auth.uid())
  returning id into v_id;
  perform private.audit(s.org_id, 'study.link_created', v_id::text, jsonb_build_object('study', s.id, 'cap', p_cap));
  return jsonb_build_object('id', v_id, 'token', v_token);
end $$;

create or replace function public.console_study_link_revoke(p_link uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
begin
  select l.org_id into v_org from public.study_links l where l.id = p_link;
  if v_org is null or not private.has_role(v_org, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.study_links set revoked_at = coalesce(revoked_at, now()) where id = p_link;
  perform private.audit(v_org, 'study.link_revoked', p_link::text, '{}'::jsonb);
end $$;

-- A study's links with how many people opened each. Any member.
create or replace function public.console_study_links(p_study uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_org uuid;
begin
  select s.org_id into v_org from public.studies s where s.id = p_study;
  if v_org is null or not private.is_member(v_org) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', l.id, 'prefix', l.prefix, 'cap', l.per_person_cap, 'revoked_at', l.revoked_at,
        'created_at', l.created_at, 'visitors', (select count(*) from public.link_visitors v where v.link_id = l.id)) order by l.created_at desc)
    from public.study_links l where l.study_id = p_study), '[]'::jsonb);
end $$;

-- ── what a visitor calls ─────────────────────────────────────────────────────────────────────────────────────────────

-- What a live link opens, for anyone holding it, session or not: the study's name, its organization, how many tasks and
-- how long one takes. Null for every token that opens nothing.
create or replace function public.desk_link_peek(p_token text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  l public.study_links%rowtype := private.live_study_link(p_token);
  s public.studies%rowtype;
begin
  if l.id is null then
    return null;
  end if;
  select * into s from public.studies where id = l.study_id;
  return jsonb_build_object('study', s.id, 'name', s.name, 'org', (select o.name from public.organizations o where o.id = s.org_id),
    'tasks', s.task_count, 'seconds_per_task', s.spec #>> '{estimate,seconds_per_task}', 'cap', l.per_person_cap);
end $$;

-- Opens a link for the caller, an account or an anonymous session: they may take the study from now on. Returns the
-- study and whether they gave traits already. The same answer (not found) for every token that opens nothing.
create or replace function public.desk_link_open(p_token text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  l public.study_links%rowtype := private.live_study_link(p_token);
  v public.link_visitors%rowtype;
begin
  if v_user is null then
    raise exception 'signed out' using errcode = '42501';
  end if;
  if l.id is null then
    raise exception 'no such link' using errcode = 'P0002';
  end if;
  insert into public.link_visitors (study_id, user_id, org_id, link_id) values (l.study_id, v_user, l.org_id, l.id)
  on conflict (study_id, user_id) do nothing;
  select * into v from public.link_visitors where study_id = l.study_id and user_id = v_user;
  return jsonb_build_object('study', l.study_id, 'anonymous', not private.has_account(v_user),
    'traits', v.age is not null or v.gender is not null);
end $$;

-- An anonymous visitor's age range and gender, both optional. Only a visitor of the study, for their own visit.
create or replace function public.desk_link_traits(p_study uuid, p_age text, p_gender text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not exists (select 1 from public.link_visitors v where v.study_id = p_study and v.user_id = auth.uid()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.link_visitors set age = p_age, gender = p_gender where study_id = p_study and user_id = auth.uid();
exception
  when check_violation then
    raise exception 'not a range or a gender' using errcode = '22023';
end $$;

-- ── the desk admits a link's visitors ────────────────────────────────────────────────────────────────────────────────

-- 0022's, with a study open to a link: a visitor who opened one of its links, while one of them is live.
create or replace function private.desk_study(p_study uuid) returns public.studies
language sql stable set search_path = ''
as $$
  select s.* from public.studies s
  where s.id = p_study and s.status <> 'draft'
    and (
      (s.audience = '{"kind": "internal"}' and private.is_member(s.org_id))
      or (s.audience ->> 'kind' = 'panel'
        and private.reviewer_ready(auth.uid())
        and exists (select 1 from public.panel_members m join public.panels p on p.id = m.panel_id
          where p.org_id = s.org_id and p.slug = s.audience ->> 'panel' and m.user_id = auth.uid() and m.state = 'active'))
      or (s.audience = '{"kind": "link"}'
        and exists (select 1 from public.link_visitors v where v.study_id = s.id and v.user_id = auth.uid())
        and exists (select 1 from public.study_links l where l.study_id = s.id and l.revoked_at is null))
    )
$$;

-- A link's cap: a task beyond it is not issued to that person (the queue hands out what is left under it).
create or replace function private.link_cap() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_cap integer;
begin
  select l.per_person_cap into v_cap
  from public.link_visitors v join public.study_links l on l.id = v.link_id
  where v.study_id = new.study_id and v.user_id = new.user_id;
  if v_cap is not null and (select count(*) from public.assignments a where a.study_id = new.study_id and a.user_id = new.user_id) >= v_cap then
    return null;
  end if;
  return new;
end $$;

drop trigger if exists assignments_link_cap on public.assignments;
create trigger assignments_link_cap before insert on public.assignments
  for each row execute function private.link_cap();

-- ── an anonymous visitor's segment ───────────────────────────────────────────────────────────────────────────────────

-- 0024's, with what an anonymous visitor said about themselves.
create or replace function private.segment_of(p_response public.responses) returns public.response_segments
language sql stable security definer set search_path = ''
as $$
  select p_response.id, p_response.org_id, p_response.study_id,
    case
      when exists (select 1 from public.org_members m where m.org_id = p_response.org_id and m.user_id = p_response.user_id) then 'member'
      when coalesce((select u.is_anonymous from auth.users u where u.id = p_response.user_id), false) then 'anonymous'
      else 'reviewer' end,
    coalesce(private.age_band(p.birth_year, p_response.created_at), v.age), coalesce(p.gender, v.gender), p.city, p.education, p.occupation
  from (select 1) one
  left join public.reviewer_profiles p on p.user_id = p_response.user_id
  left join public.link_visitors v on v.study_id = p_response.study_id and v.user_id = p_response.user_id
$$;

-- ── an anonymous visitor keeps their answers ─────────────────────────────────────────────────────────────────────────

-- 0020's gate, which also takes the address an anonymous session is confirming (found against the local Auth service).
create or replace function private.signup_gate() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_door text := coalesce(new.raw_user_meta_data ->> 'door', '');
begin
  if tg_op = 'UPDATE' then
    -- Only the step from anonymous to an account is a door; every other change to an account is Auth's own business.
    if not (coalesce(old.is_anonymous, false) and not coalesce(new.is_anonymous, false)) then
      return new;
    end if;
  elsif coalesce(new.is_anonymous, false) then
    if private.setting_open('public_tests') then
      return new;
    end if;
    raise exception 'an account is opened by invitation' using errcode = '42501';
  end if;

  if coalesce(private.email_may_join(new.email::text), false) then
    return new;
  end if;
  -- An anonymous session taking an address is a reviewer signing up, whatever its metadata says.
  -- Auth confirms an anonymous session's new address in two steps: the session stops being anonymous while the
  -- address still waits in `email_change`. Either is the address being taken.
  if coalesce(new.email, case when tg_op = 'UPDATE' then new.email_change end) is not null
    and (v_door = 'reviewer' or tg_op = 'UPDATE') and private.setting_open('reviewer_signup') then
    return new;
  end if;
  raise exception 'an account is opened by invitation' using errcode = '42501';
end $$;

-- ── grants ───────────────────────────────────────────────────────────────────────────────────────────────────────────

revoke all on public.study_links, public.link_visitors from public, anon, authenticated;
grant select on public.study_links, public.link_visitors to authenticated;

revoke execute on function private.signup_gate() from public, anon, authenticated;
revoke execute on function private.audience_ok(jsonb), private.study_spec_problem(jsonb, text), private.live_study_link(text),
  private.desk_study(uuid), private.link_cap(), private.segment_of(public.responses)
  from public, anon, authenticated;
revoke execute on function
  public.console_study_link_create(uuid, integer), public.console_study_link_revoke(uuid), public.console_study_links(uuid),
  public.desk_link_peek(text), public.desk_link_open(text), public.desk_link_traits(uuid, text, text)
  from public, anon, authenticated;
grant execute on function
  public.console_study_link_create(uuid, integer), public.console_study_link_revoke(uuid), public.console_study_links(uuid),
  public.desk_link_open(text), public.desk_link_traits(uuid, text, text)
  to authenticated;
-- A visitor without a session may peek at a live link; it checks the token itself.
grant execute on function public.desk_link_peek(text) to anon, authenticated;
