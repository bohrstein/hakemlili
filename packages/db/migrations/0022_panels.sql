-- Hakemli 0022: panels and the `panel` audience (P1B-03, D-046).
--
-- A panel is an organization's own group of reviewers. A reviewer joins with a code the organization hands out (a link
-- to /r/katil/<code>); a panel that asks for approval puts them in `requested` until Hakemli's staff approve. Inside a
-- panel a person is a code (`R-` and four characters): the organization sees codes, never addresses. A study whose
-- audience is a panel is taken by that panel's active members who are ready (0021), and by nobody else; it is a queue
-- of independent answers, never groups or a shared decision, so the people of a panel never meet on the board.
--
-- Until now the audience of a study was written in its spec but the `studies.audience` column stayed `internal`: a
-- trigger now copies it from the spec, and checks that the panel exists in the study's organization.
--
-- Rules followed (docs/engineering/database.md): idempotent; tenant tables with org_id and RLS; definer functions with
-- an empty search_path, checking the caller first; every change of the console audited; explicit grants at the end.

-- ── the audience ─────────────────────────────────────────────────────────────────────────────────────────────────────

-- The audiences a study may have: the organization's own members, or one of its panels by slug.
create or replace function private.audience_ok(p_audience jsonb) returns boolean
language sql immutable set search_path = ''
as $$
  select coalesce(p_audience = '{"kind": "internal"}'
    or (private.has_keys(p_audience, array['kind', 'panel'], array['kind', 'panel'])
      and p_audience ->> 'kind' = 'panel'
      and jsonb_typeof(p_audience -> 'panel') = 'string'
      and (p_audience ->> 'panel') ~ '^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$'), false)
$$;

-- `not valid`: every new or changed row is checked, by the function as it is then; rows already there are not checked
-- again here. Applying the migrations once more over a database that later migrations widened (a public link, 0025)
-- would otherwise judge those rows by this file's narrower function. Every row before this file was `internal`.
alter table public.studies drop constraint if exists studies_audience_check;
alter table public.studies add constraint studies_audience_check check (private.audience_ok(audience)) not valid;

create or replace function private.study_spec_problem(p_spec jsonb, p_layout text) returns text
language plpgsql immutable set search_path = ''
as $$
declare
  v_grouping jsonb := p_spec -> 'grouping';
  v_pairing jsonb := p_spec -> 'pairing';
begin
  if not private.has_keys(p_spec, array['name', 'language', 'dataset', 'slice', 'form', 'pairing', 'audience',
      'responses_per_task', 'response_mode', 'grouping', 'seed'], array['name', 'dataset', 'slice', 'form']) then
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
  if p_spec -> 'audience' ->> 'kind' = 'panel' and (p_spec ? 'grouping' or p_spec -> 'response_mode' = '"shared"') then
    return 'audience';
  end if;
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

-- ── panels ───────────────────────────────────────────────────────────────────────────────────────────────────────────

create table if not exists public.panels (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$'),
  name text not null check (length(name) between 1 and 80),
  join_mode text not null default 'code' check (join_mode in ('code', 'request')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (org_id, slug)
);

create table if not exists public.panel_members (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  panel_id uuid not null references public.panels (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  code text not null check (code ~ '^R-[2-9A-HJ-NP-Z]{4}$'),
  state text not null check (state in ('requested', 'active', 'removed')),
  joined_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (panel_id, user_id),
  unique (panel_id, code)
);
create index if not exists panel_members_person on public.panel_members (user_id);

-- A code is shown once; only its sha256 and its first characters are kept.
create table if not exists public.panel_invites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  panel_id uuid not null references public.panels (id) on delete cascade,
  hash text not null unique check (hash ~ '^[0-9a-f]{64}$'),
  prefix text not null,
  max_uses integer check (max_uses between 1 and 100000),
  uses integer not null default 0 check (uses >= 0),
  expires_at timestamptz,
  revoked_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists panel_invites_panel on public.panel_invites (panel_id);

alter table public.panels enable row level security;
alter table public.panel_members enable row level security;
alter table public.panel_invites enable row level security;

-- Members of the organization read its panels and invitations (hashes, never codes). Panel members are read by the
-- person who is one, never by the organization: the console sees them through console_panel, by code.
drop policy if exists panels_read on public.panels;
create policy panels_read on public.panels for select to authenticated using (private.is_member(org_id));
drop policy if exists panel_invites_read on public.panel_invites;
create policy panel_invites_read on public.panel_invites for select to authenticated using (private.is_member(org_id));
drop policy if exists panel_members_own on public.panel_members;
create policy panel_members_own on public.panel_members for select to authenticated using (user_id = (select auth.uid()));

-- ── the audience follows the spec ────────────────────────────────────────────────────────────────────────────────────

-- A study's audience is its spec's; a panel must be one of the study's organization.
create or replace function private.study_audience_from_spec() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.audience := coalesce(new.spec -> 'audience', '{"kind": "internal"}'::jsonb);
  if new.audience ->> 'kind' = 'panel'
    and not exists (select 1 from public.panels p where p.org_id = new.org_id and p.slug = new.audience ->> 'panel') then
    raise exception 'no such panel' using errcode = '22023';
  end if;
  return new;
end $$;

drop trigger if exists studies_audience_from_spec on public.studies;
create trigger studies_audience_from_spec before insert or update of spec on public.studies
  for each row execute function private.study_audience_from_spec();

-- ── codes ────────────────────────────────────────────────────────────────────────────────────────────────────────────

-- Thirty-two letters and digits that cannot be mistaken for each other when read aloud or typed (no 0, 1, I, O), so
-- each character is five random bits. The bytes are the sha256 of two version 4 UUIDs (the server's strong source, as
-- 0019's keys), so no byte carries a UUID's fixed version bits; a byte modulo 32 is even, as 256 is a multiple of 32.
-- At most 32 characters.
create or replace function private.code_chars(p_length integer) returns text
language sql volatile set search_path = ''
as $$
  select string_agg(substr('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', get_byte(b, i) % 32 + 1, 1), '' order by i)
  from (select sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')) as b) r,
       generate_series(0, least(p_length, 32) - 1) i
$$;

-- What a person typed, as it is hashed: capitals, letters and digits only.
create or replace function private.invite_hash(p_code text) returns text
language sql immutable set search_path = ''
as $$ select encode(sha256(convert_to(regexp_replace(upper(coalesce(p_code, '')), '[^0-9A-Z]', '', 'g'), 'UTF8')), 'hex') $$;

-- ── what the console calls ───────────────────────────────────────────────────────────────────────────────────────────

-- The organization's panels with how many people each has. Any member.
create or replace function public.console_panels(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.is_member(p_org) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', p.id, 'slug', p.slug, 'name', p.name, 'join_mode', p.join_mode, 'created_at', p.created_at,
        'active', (select count(*) from public.panel_members m where m.panel_id = p.id and m.state = 'active'),
        'requested', (select count(*) from public.panel_members m where m.panel_id = p.id and m.state = 'requested'))
      order by p.name, p.slug)
    from public.panels p where p.org_id = p_org), '[]'::jsonb);
end $$;

-- A new panel. Editors and up. Its slug is folded from the name, made unique in the organization.
create or replace function public.console_panel_create(p_org uuid, p_name text, p_join_mode text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_base text;
  v_slug text;
  v_id uuid;
  n integer := 1;
begin
  if not private.has_role(p_org, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if length(v_name) not between 1 and 80 or p_join_mode is null or p_join_mode not in ('code', 'request') then
    raise exception 'a name and a way to join' using errcode = '22023';
  end if;
  v_base := private.slug_from(v_name, 'panel');
  v_slug := v_base;
  while exists (select 1 from public.panels p where p.org_id = p_org and p.slug = v_slug) loop
    n := n + 1;
    v_slug := left(v_base, 60) || '-' || n;
  end loop;
  insert into public.panels (org_id, slug, name, join_mode, created_by) values (p_org, v_slug, v_name, p_join_mode, auth.uid())
  returning id into v_id;
  perform private.audit(p_org, 'panel.created', v_id::text, jsonb_build_object('name', v_name, 'join_mode', p_join_mode));
  return jsonb_build_object('id', v_id, 'slug', v_slug);
end $$;

-- A panel with its people (by code) and its invitations (by prefix). Any member of its organization.
create or replace function public.console_panel(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  p public.panels%rowtype;
begin
  select * into p from public.panels where id = p_id;
  if p.id is null or not private.is_member(p.org_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'panel', jsonb_build_object('id', p.id, 'org_id', p.org_id, 'slug', p.slug, 'name', p.name, 'join_mode', p.join_mode, 'created_at', p.created_at),
    'members', coalesce((select jsonb_agg(jsonb_build_object('code', m.code, 'state', m.state, 'joined_at', m.joined_at) order by m.joined_at, m.code)
      from public.panel_members m where m.panel_id = p.id), '[]'::jsonb),
    'invites', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'prefix', i.prefix, 'uses', i.uses, 'max_uses', i.max_uses,
        'expires_at', i.expires_at, 'revoked_at', i.revoked_at, 'created_at', i.created_at) order by i.created_at desc)
      from public.panel_invites i where i.panel_id = p.id), '[]'::jsonb));
end $$;

-- A new code for a panel, shown once: `XXXXX-XXXXX`, 50 bits. Editors and up. At most `p_max_uses` people, until
-- `p_days` days from now; null is no limit.
create or replace function public.console_panel_invite_create(p_panel uuid, p_max_uses integer, p_days integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
  v_chars text := private.code_chars(10);
  v_code text;
  v_id uuid;
begin
  select p.org_id into v_org from public.panels p where p.id = p_panel;
  if v_org is null or not private.has_role(v_org, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if (p_max_uses is not null and p_max_uses not between 1 and 100000) or (p_days is not null and p_days not between 1 and 365) then
    raise exception 'a limit of uses or days in range' using errcode = '22023';
  end if;
  v_code := left(v_chars, 5) || '-' || right(v_chars, 5);
  insert into public.panel_invites (org_id, panel_id, hash, prefix, max_uses, expires_at, created_by)
  values (v_org, p_panel, private.invite_hash(v_code), left(v_code, 5), p_max_uses,
    case when p_days is not null then now() + make_interval(days => p_days) end, auth.uid())
  returning id into v_id;
  perform private.audit(v_org, 'panel.invite_created', v_id::text, jsonb_build_object('panel', p_panel, 'max_uses', p_max_uses, 'days', p_days));
  return jsonb_build_object('id', v_id, 'code', v_code);
end $$;

-- A code stops working at once. Editors and up.
create or replace function public.console_panel_invite_revoke(p_invite uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
begin
  select i.org_id into v_org from public.panel_invites i where i.id = p_invite;
  if v_org is null or not private.has_role(v_org, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.panel_invites set revoked_at = coalesce(revoked_at, now()) where id = p_invite;
  perform private.audit(v_org, 'panel.invite_revoked', p_invite::text, '{}'::jsonb);
end $$;

-- Takes a person out of a panel, by their code. Editors and up. They keep what they answered; they take no more tasks.
create or replace function public.console_panel_member_remove(p_panel uuid, p_code text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
begin
  select p.org_id into v_org from public.panels p where p.id = p_panel;
  if v_org is null or not private.has_role(v_org, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.panel_members set state = 'removed', updated_at = now() where panel_id = p_panel and code = p_code and state <> 'removed';
  if not found then
    raise exception 'no such member' using errcode = 'P0002';
  end if;
  perform private.audit(v_org, 'panel.member_removed', p_panel::text, jsonb_build_object('code', p_code));
end $$;

-- Ours, until the staff screens exist (`P1B-04`): approves a person who asked to join a panel.
create or replace function public.ops_panel_member_approve(p_panel uuid, p_code text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.panel_members set state = 'active', updated_at = now() where panel_id = p_panel and code = p_code and state = 'requested';
  if not found then
    raise exception 'no such request' using errcode = 'P0002';
  end if;
end $$;

-- ── what the reviewer app calls ──────────────────────────────────────────────────────────────────────────────────────

-- Joins the panel a code opens. A person with an account; readiness comes later, before the first task. Every code
-- that does not open a panel now (unknown, revoked, expired, used up) gets the same answer, so a code cannot be probed.
-- Someone already in the panel keeps their place; someone removed stays out.
create or replace function public.reviewer_panel_join(p_code text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := private.account_caller();
  v_invite public.panel_invites%rowtype;
  v_panel public.panels%rowtype;
  v_member public.panel_members%rowtype;
  v_code text;
begin
  select * into v_invite from public.panel_invites i
  where i.hash = private.invite_hash(p_code) and i.revoked_at is null and (i.expires_at is null or i.expires_at > now())
    and (i.max_uses is null or i.uses < i.max_uses)
  for update;
  if v_invite.id is null then
    raise exception 'no such code' using errcode = 'P0002';
  end if;
  select * into v_panel from public.panels where id = v_invite.panel_id;
  select * into v_member from public.panel_members m where m.panel_id = v_panel.id and m.user_id = v_user;
  if v_member.id is null then
    loop
      v_code := 'R-' || private.code_chars(4);
      exit when not exists (select 1 from public.panel_members m where m.panel_id = v_panel.id and m.code = v_code);
    end loop;
    insert into public.panel_members (org_id, panel_id, user_id, code, state)
    values (v_panel.org_id, v_panel.id, v_user, v_code, case when v_panel.join_mode = 'request' then 'requested' else 'active' end)
    returning * into v_member;
    update public.panel_invites set uses = uses + 1 where id = v_invite.id;
  end if;
  return jsonb_build_object('panel', v_panel.name, 'org', (select o.name from public.organizations o where o.id = v_panel.org_id),
    'state', v_member.state, 'code', v_member.code);
end $$;

-- The caller's panels: which organization, their code and where they stand.
create or replace function public.reviewer_panels() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_user uuid := private.account_caller();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('panel', p.name, 'org', o.name, 'code', m.code, 'state', m.state, 'joined_at', m.joined_at)
      order by m.joined_at desc)
    from public.panel_members m join public.panels p on p.id = m.panel_id join public.organizations o on o.id = p.org_id
    where m.user_id = v_user), '[]'::jsonb);
end $$;

-- The published panel studies the caller may take, with how many tasks are left for them: tasks they have not
-- answered that still want an answer. Paused and closed studies are not listed.
create or replace function public.reviewer_tasks() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_user uuid := private.account_caller();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'study', s.id, 'name', s.name, 'org', o.name, 'panel', p.name,
        'done', (select count(*) from public.responses r where r.study_id = s.id and r.user_id = v_user),
        'left', (select count(*) from public.tasks t
          where t.study_id = s.id
            and not exists (select 1 from public.responses r where r.task_id = t.id and r.user_id = v_user)
            and (select count(*) from public.responses r where r.task_id = t.id) < s.responses_per_task),
        'seconds_per_task', s.spec #>> '{estimate,seconds_per_task}')
      order by s.published_at desc)
    from public.studies s
    join public.panels p on p.org_id = s.org_id and p.slug = s.audience ->> 'panel'
    join public.panel_members m on m.panel_id = p.id and m.user_id = v_user and m.state = 'active'
    join public.organizations o on o.id = s.org_id
    where s.status = 'published' and s.audience ->> 'kind' = 'panel'), '[]'::jsonb);
end $$;

-- ── the desk admits a panel ──────────────────────────────────────────────────────────────────────────────────────────

-- The study, if the caller may take it, out of draft: a member of its organization for an internal study; an active
-- member of its panel who is ready (0021) for a panel study. Null otherwise.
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
    )
$$;

-- ── grants ───────────────────────────────────────────────────────────────────────────────────────────────────────────

revoke all on public.panels, public.panel_members, public.panel_invites from public, anon, authenticated;
grant select on public.panels, public.panel_members, public.panel_invites to authenticated;

revoke execute on function private.audience_ok(jsonb), private.study_audience_from_spec(), private.code_chars(integer),
  private.invite_hash(text), private.study_spec_problem(jsonb, text), private.desk_study(uuid)
  from public, anon, authenticated;
revoke execute on function
  public.console_panels(uuid), public.console_panel_create(uuid, text, text), public.console_panel(uuid),
  public.console_panel_invite_create(uuid, integer, integer), public.console_panel_invite_revoke(uuid),
  public.console_panel_member_remove(uuid, text), public.ops_panel_member_approve(uuid, text),
  public.reviewer_panel_join(text), public.reviewer_panels(), public.reviewer_tasks()
  from public, anon, authenticated;
grant execute on function
  public.console_panels(uuid), public.console_panel_create(uuid, text, text), public.console_panel(uuid),
  public.console_panel_invite_create(uuid, integer, integer), public.console_panel_invite_revoke(uuid),
  public.console_panel_member_remove(uuid, text),
  public.reviewer_panel_join(text), public.reviewer_panels(), public.reviewer_tasks()
  to authenticated;
grant execute on function public.ops_panel_member_approve(uuid, text) to service_role;
