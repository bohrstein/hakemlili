-- Hakemli 0026: quality v1 and Hakemli's own staff (P1B-04, D-046, docs/product/quality-and-abuse.md).
--
-- When an answer to a panel or link study is written, two signals are looked for:
--   too_fast   the answer came faster than the form's minimum view time, or under a quarter of the study's estimate;
--   same_side  in a pair study, at every twelfth pick, eleven or more of the person's last twelve picks were the item on
--              the same side of the screen (sides are drawn at random per task, so a person who reads does not do this).
-- A flag is `open` until one of our staff decides it: `confirmed` voids the answer's earning, `dismissed` lets it go
-- on. An earning under an open or confirmed flag does not become payable. Disagreeing with the majority is never a
-- signal (quality-and-abuse.md, "Subjective tasks").
--
-- Staff are Hakemli's own people, added by the service role (`ops_staff_add`); they decide flags and the requests to
-- join panels that ask for approval, through `staff_*` functions, every decision in the audit log of the organization it
-- touches. Nobody else reads a flag.
--
-- Rules followed (docs/engineering/database.md): idempotent; the flags carry org_id and RLS with no client read; staff
-- live in the private schema; definer functions with an empty search_path, checking the caller first.

-- ── staff ────────────────────────────────────────────────────────────────────────────────────────────────────────────

create table if not exists private.staff (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);

create or replace function private.is_staff() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from private.staff s where s.user_id = auth.uid()) $$;

-- Ours: makes a person with an account one of our staff. The service role or the SQL editor only.
create or replace function public.ops_staff_add(p_email text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid;
begin
  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(coalesce(p_email, ''))) and not coalesce(u.is_anonymous, false);
  if v_user is null then
    raise exception 'no such account' using errcode = 'P0002';
  end if;
  insert into private.staff (user_id) values (v_user) on conflict do nothing;
end $$;

-- ── flags ────────────────────────────────────────────────────────────────────────────────────────────────────────────

create table if not exists public.quality_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  study_id uuid not null references public.studies (id) on delete cascade,
  response_id uuid not null references public.responses (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('too_fast', 'same_side')),
  detail jsonb not null default '{}',
  state text not null default 'open' check (state in ('open', 'confirmed', 'dismissed')),
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  unique (response_id, kind),
  check ((state = 'open') = (decided_at is null))
);
create index if not exists quality_events_open on public.quality_events (state, created_at);

alter table public.quality_events enable row level security;
drop policy if exists quality_events_none on public.quality_events;
create policy quality_events_none on public.quality_events for select to authenticated using (false);

-- Looks for the two signals in an answer to a panel or link study. The time is the database's own (desk_submit).
create or replace function private.flag_response() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  s public.studies%rowtype;
  v_form jsonb;
  v_min_ms integer;
  v_floor_ms integer;
  v_pick text;
  v_picks integer;
  v_sides text[];
begin
  select * into s from public.studies where id = new.study_id;
  if s.audience ->> 'kind' not in ('panel', 'link') then
    return new;
  end if;
  select f.definition into v_form from public.forms f where f.id = new.form_id;

  v_min_ms := coalesce((v_form #>> '{behaviour,minViewMs}')::integer, 0);
  v_floor_ms := greatest(v_min_ms, coalesce(ceil((s.spec #>> '{estimate,seconds_per_task}')::numeric * 250)::integer, 0));
  if new.duration_ms is not null and v_floor_ms > 0 and new.duration_ms < v_floor_ms then
    insert into public.quality_events (org_id, study_id, response_id, user_id, kind, detail)
    values (new.org_id, new.study_id, new.id, new.user_id, 'too_fast', jsonb_build_object('duration_ms', new.duration_ms, 'floor_ms', v_floor_ms))
    on conflict (response_id, kind) do nothing;
  end if;

  -- The question that picks between the two items: the form's first choice with the slots a and b.
  if v_form ->> 'layout' = 'pair' then
    select q ->> 'key' into v_pick
    from jsonb_array_elements(v_form -> 'questions') with ordinality as x(q, i)
    where q ->> 'type' = 'choice' and exists (select 1 from jsonb_array_elements(q -> 'options') o where o ->> 'key' = 'a')
    order by i limit 1;
  end if;
  if v_pick is not null then
    -- At every twelfth pick of the person's in this study, the side of the screen each of their last twelve picks was on:
    -- slot a is on the left when shown `ab`. A tie or "both bad" is no side and is not counted.
    select count(*) into v_picks
    from public.responses r join public.assignments a on a.id = r.assignment_id
    where r.study_id = new.study_id and r.user_id = new.user_id and r.answers ->> v_pick in ('a', 'b') and a.presented in ('ab', 'ba');
    if v_picks > 0 and v_picks % 12 = 0 then
      select array_agg(x.side) into v_sides from (
        select case when (a.presented = 'ab') = (r.answers ->> v_pick = 'a') then 'left' else 'right' end as side
        from public.responses r join public.assignments a on a.id = r.assignment_id
        where r.study_id = new.study_id and r.user_id = new.user_id and r.answers ->> v_pick in ('a', 'b') and a.presented in ('ab', 'ba')
        order by r.created_at desc, r.id
        limit 12
      ) x;
      if greatest(cardinality(array_positions(v_sides, 'left')), cardinality(array_positions(v_sides, 'right'))) >= 11 then
        insert into public.quality_events (org_id, study_id, response_id, user_id, kind, detail)
        values (new.org_id, new.study_id, new.id, new.user_id, 'same_side',
          jsonb_build_object('of', 12, 'left', cardinality(array_positions(v_sides, 'left')), 'right', cardinality(array_positions(v_sides, 'right'))))
        on conflict (response_id, kind) do nothing;
      end if;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists responses_flag on public.responses;
create trigger responses_flag after insert on public.responses
  for each row execute function private.flag_response();

-- 0023's, holding back an earning under an open or confirmed flag.
create or replace function private.earnings_mature(p_user uuid) returns void
language sql volatile set search_path = ''
as $$
  update public.earnings e set state = 'payable', updated_at = now()
  where e.state = 'pending' and e.payable_at <= now() and (p_user is null or e.user_id = p_user)
    and not exists (select 1 from public.quality_events q where q.response_id = e.response_id and q.state in ('open', 'confirmed'))
$$;

-- ── what our staff call ──────────────────────────────────────────────────────────────────────────────────────────────

create or replace function public.staff_whoami() returns jsonb
language sql stable security definer set search_path = ''
as $$ select jsonb_build_object('staff', private.is_staff()) $$;

-- The open flags, oldest first, with what a person needs to decide: the study, the organization, the reviewer's
-- address, the time and the signal's detail.
create or replace function public.staff_quality_queue() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.is_staff() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'detail', q.detail, 'created_at', q.created_at,
        'study', s.name, 'org', o.name, 'reviewer', coalesce(lower(u.email), 'anonymous'), 'duration_ms', r.duration_ms,
        'earning_minor', (select e.amount_minor from public.earnings e where e.response_id = q.response_id))
      order by q.created_at, q.id)
    from public.quality_events q
    join public.studies s on s.id = q.study_id join public.organizations o on o.id = q.org_id
    join public.responses r on r.id = q.response_id left join auth.users u on u.id = q.user_id
    where q.state = 'open'), '[]'::jsonb);
end $$;

-- Decides a flag. Confirmed voids the answer's earning; dismissed lets it mature. Audited in the study's organization.
create or replace function public.staff_quality_decide(p_event uuid, p_decision text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  q public.quality_events%rowtype;
begin
  if not private.is_staff() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('confirmed', 'dismissed') then
    raise exception 'confirmed or dismissed' using errcode = '22023';
  end if;
  update public.quality_events set state = p_decision, decided_by = auth.uid(), decided_at = now()
  where id = p_event and state = 'open' returning * into q;
  if q.id is null then
    raise exception 'no such open flag' using errcode = 'P0002';
  end if;
  if p_decision = 'confirmed' then
    update public.earnings set state = 'void', void_reason = 'quality', updated_at = now()
    where response_id = q.response_id and state in ('pending', 'payable');
  end if;
  perform private.audit(q.org_id, 'quality.' || p_decision, q.id::text, jsonb_build_object('kind', q.kind, 'study', q.study_id));
end $$;

-- The people waiting to join a panel that asks for approval, with what we know of them.
create or replace function public.staff_panel_requests() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.is_staff() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('panel', p.id, 'panel_name', p.name, 'org', o.name, 'code', m.code, 'joined_at', m.joined_at,
        'reviewer', lower(u.email), 'ready', private.reviewer_ready(m.user_id),
        'age', private.age_band(rp.birth_year, now()), 'gender', rp.gender, 'city', rp.city)
      order by m.joined_at, m.code)
    from public.panel_members m join public.panels p on p.id = m.panel_id join public.organizations o on o.id = p.org_id
    join auth.users u on u.id = m.user_id left join public.reviewer_profiles rp on rp.user_id = m.user_id
    where m.state = 'requested'), '[]'::jsonb);
end $$;

-- Lets a person into a panel, or keeps them out. Audited in the panel's organization.
create or replace function public.staff_panel_decide(p_panel uuid, p_code text, p_decision text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
begin
  if not private.is_staff() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('approve', 'reject') then
    raise exception 'approve or reject' using errcode = '22023';
  end if;
  update public.panel_members set state = case when p_decision = 'approve' then 'active' else 'removed' end, updated_at = now()
  where panel_id = p_panel and code = p_code and state = 'requested'
  returning org_id into v_org;
  if v_org is null then
    raise exception 'no such request' using errcode = 'P0002';
  end if;
  perform private.audit(v_org, case when p_decision = 'approve' then 'panel.request_approved' else 'panel.request_rejected' end, p_panel::text, jsonb_build_object('code', p_code));
end $$;

-- ── grants ───────────────────────────────────────────────────────────────────────────────────────────────────────────

revoke all on private.staff from public, anon, authenticated;
revoke all on public.quality_events from public, anon, authenticated;
grant select on public.quality_events to authenticated;

revoke execute on function private.is_staff(), private.flag_response(), private.earnings_mature(uuid) from public, anon, authenticated;
revoke execute on function public.ops_staff_add(text), public.staff_whoami(), public.staff_quality_queue(), public.staff_quality_decide(uuid, text),
  public.staff_panel_requests(), public.staff_panel_decide(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.staff_whoami(), public.staff_quality_queue(), public.staff_quality_decide(uuid, text),
  public.staff_panel_requests(), public.staff_panel_decide(uuid, text, text)
  to authenticated;
grant execute on function public.ops_staff_add(text) to service_role;
