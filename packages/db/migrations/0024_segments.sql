-- Hakemli 0024: who answered, as groups (P1B-11, D-046, docs/architecture/security.md, "Personal data").
--
-- When an answer is written, the answering person's bands are copied beside it in `response_segments`: whether they are
-- a member of the organization, a reviewer or an anonymous session (`participant`), and from a reviewer's profile their
-- age range at that moment, gender, province, education and occupation. A later change of profile leaves past answers
-- as they were; withdrawing the consent to the profile clears the bands of past answers too. No client reads the table.
--
-- Results break down and filter by `segment:age`, `segment:gender`, `segment:city`, `segment:education`,
-- `segment:occupation` and `segment:participant`. Whenever a segment is a dimension or a filter, a group of fewer than
-- five people is left out of every measure, and the answer says how many groups were left out (`hidden`). A breakdown or
-- filter by reviewer address is refused for a study that is not the organization's own; a text answer's list names no
-- reviewer there.
--
-- Rules followed (docs/engineering/database.md): idempotent; the table carries org_id and RLS with no client read;
-- definer functions with an empty search_path.

-- ── the age range, as core's `ageBand` ───────────────────────────────────────────────────────────────────────────────

create or replace function private.age_band(p_birth_year integer, p_at timestamptz) returns text
language sql immutable set search_path = ''
as $$
  select case
    when p_birth_year is null then null
    when extract(year from p_at at time zone 'utc')::integer - p_birth_year < 18 then null
    when extract(year from p_at at time zone 'utc')::integer - p_birth_year <= 24 then '18-24'
    when extract(year from p_at at time zone 'utc')::integer - p_birth_year <= 34 then '25-34'
    when extract(year from p_at at time zone 'utc')::integer - p_birth_year <= 44 then '35-44'
    when extract(year from p_at at time zone 'utc')::integer - p_birth_year <= 54 then '45-54'
    when extract(year from p_at at time zone 'utc')::integer - p_birth_year <= 64 then '55-64'
    else '65+' end
$$;

-- ── segments ─────────────────────────────────────────────────────────────────────────────────────────────────────────

create table if not exists public.response_segments (
  response_id uuid primary key references public.responses (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  study_id uuid not null references public.studies (id) on delete cascade,
  participant text not null check (participant in ('member', 'reviewer', 'anonymous')),
  age text check (age in ('18-24', '25-34', '35-44', '45-54', '55-64', '65+')),
  gender text check (gender in ('female', 'male', 'other', 'undisclosed')),
  city text check (city ~ '^(0[1-9]|[1-7][0-9]|8[01])$'),
  education text,
  occupation text
);
create index if not exists response_segments_study on public.response_segments (study_id);

alter table public.response_segments enable row level security;

-- Nobody reads a row: only console_insight counts them, and only in groups of five or more.
drop policy if exists response_segments_none on public.response_segments;
create policy response_segments_none on public.response_segments for select to authenticated using (false);

-- The segment of one answer, from what is known about its person now.
create or replace function private.segment_of(p_response public.responses) returns public.response_segments
language sql stable security definer set search_path = ''
as $$
  select p_response.id, p_response.org_id, p_response.study_id,
    case
      when exists (select 1 from public.org_members m where m.org_id = p_response.org_id and m.user_id = p_response.user_id) then 'member'
      when coalesce((select u.is_anonymous from auth.users u where u.id = p_response.user_id), false) then 'anonymous'
      else 'reviewer' end,
    private.age_band(p.birth_year, p_response.created_at), p.gender, p.city, p.education, p.occupation
  from (select 1) one left join public.reviewer_profiles p on p.user_id = p_response.user_id
$$;

create or replace function private.segment_response() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.response_segments select (private.segment_of(new)).* on conflict (response_id) do nothing;
  return new;
end $$;

drop trigger if exists responses_segment on public.responses;
create trigger responses_segment after insert on public.responses
  for each row execute function private.segment_response();

-- Answers written before this migration get their segment from what is known now.
insert into public.response_segments select (private.segment_of(r)).* from public.responses r on conflict (response_id) do nothing;

-- ── the insight helpers, with the answer ─────────────────────────────────────────────────────────────────────────────

-- 0008's, with the answer's segment.
create or replace function private.insight_values(p_dim text, p_item uuid, p_user uuid, p_response uuid) returns setof jsonb
language sql stable set search_path = ''
as $$
  select v from private.insight_values(p_dim, p_item, p_user) v where p_dim not like 'segment:%'
  union all
  select coalesce((
    select to_jsonb(case substr(p_dim, 9)
        when 'age' then rs.age when 'gender' then rs.gender when 'city' then rs.city
        when 'education' then rs.education when 'occupation' then rs.occupation when 'participant' then rs.participant end)
    from public.response_segments rs where rs.response_id = p_response), 'null'::jsonb)
  where p_dim like 'segment:%'
$$;

create or replace function private.insight_groups(p_by text[], p_item uuid, p_user uuid, p_response uuid) returns setof jsonb
language sql stable set search_path = ''
as $$
  select '{}'::jsonb where coalesce(cardinality(p_by), 0) = 0
  union all
  select jsonb_build_object(p_by[1], v1) from private.insight_values(p_by[1], p_item, p_user, p_response) v1 where cardinality(p_by) = 1
  union all
  select jsonb_build_object(p_by[1], v1, p_by[2], v2)
  from private.insight_values(p_by[1], p_item, p_user, p_response) v1, private.insight_values(p_by[2], p_item, p_user, p_response) v2
  where cardinality(p_by) = 2
$$;

create or replace function private.insight_passes(p_filters jsonb, p_item uuid, p_user uuid, p_response uuid) returns boolean
language sql stable set search_path = ''
as $$
  select not exists (
    select 1 from jsonb_each(coalesce(p_filters, '{}')) f
    where not exists (select 1 from private.insight_values(f.key, p_item, p_user, p_response) v where f.value @> jsonb_build_array(v)))
$$;

-- ── the insight, with segments ───────────────────────────────────────────────────────────────────────────────────────

-- 0018's, with segments, the five-person rule, and no reviewer named outside the organization's own studies.
create or replace function public.console_insight(p_query jsonb) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  s public.studies%rowtype;
  v_form jsonb;
  v_question jsonb;
  v_key text := p_query ->> 'question';
  v_measure text := p_query ->> 'measure';
  v_type text;
  v_by text[];
  v_filters jsonb := coalesce(p_query -> 'filters', '{}');
  v_dim constant text := '^(field:[A-Za-z_][A-Za-z0-9_.-]{0,63}|variant|import|reviewer|segment:(age|gender|city|education|occupation|participant))$';
  v_small jsonb[];
  v_internal boolean;
  v_rows jsonb;
  v_set_pick boolean := false;
  v_reference text;
begin
  if not private.has_keys(p_query, array['study', 'question', 'measure', 'by', 'filters'], array['study', 'question', 'measure'])
    or jsonb_typeof(p_query -> 'study') <> 'string'
    or (p_query ->> 'study') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    raise exception 'not an insight query' using errcode = '22023';
  end if;
  select * into s from public.studies where id = (p_query ->> 'study')::uuid;
  if s.id is null or not private.is_member(s.org_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if jsonb_typeof(p_query -> 'question') <> 'string' or jsonb_typeof(p_query -> 'measure') <> 'string'
    or (p_query ? 'by' and not (jsonb_typeof(p_query -> 'by') = 'array' and jsonb_array_length(p_query -> 'by') <= 2
      and not exists (select 1 from jsonb_array_elements(p_query -> 'by') d where jsonb_typeof(d) <> 'string' or (d #>> '{}') !~ v_dim)
      and (select count(distinct d) from jsonb_array_elements(p_query -> 'by') d) = jsonb_array_length(p_query -> 'by')))
    or jsonb_typeof(v_filters) <> 'object'
    or exists (select 1 from jsonb_each(v_filters) f
      where f.key !~ v_dim or jsonb_typeof(f.value) <> 'array' or jsonb_array_length(f.value) > 100
        or exists (select 1 from jsonb_array_elements(f.value) e where jsonb_typeof(e) not in ('string', 'number', 'boolean', 'null'))) then
    raise exception 'not an insight query' using errcode = '22023';
  end if;
  v_by := array(select jsonb_array_elements_text(coalesce(p_query -> 'by', '[]')));
  v_internal := s.audience = '{"kind": "internal"}';
  -- A person is named by address only among the organization's own members: never a panel's people (D-046).
  if not v_internal and ('reviewer' = any (v_by) or v_filters ? 'reviewer') then
    raise exception 'not an insight query' using errcode = '22023';
  end if;
  -- Segments are shown only as groups of five people or more (docs/architecture/security.md, "Personal data"): the
  -- groups below are found first and left out of every measure, and a filter that narrows to fewer leaves nothing.
  if exists (select 1 from unnest(v_by) d where d like 'segment:%') or exists (select 1 from jsonb_object_keys(v_filters) k where k like 'segment:%') then
    select coalesce(array_agg(x.grp), '{}') into v_small from (
      select g.grp
      from public.responses r
      join public.task_items ta on ta.task_id = r.task_id and ta.slot = 0
      cross join lateral private.insight_groups(v_by, ta.item_id, r.user_id, r.id) as g(grp)
      where r.study_id = s.id and private.insight_passes(v_filters, ta.item_id, r.user_id, r.id)
      group by g.grp
      having count(distinct r.user_id) < 5
    ) x;
  end if;

  select f.definition into v_form from public.forms f where f.id = s.form_id;
  select q into v_question from jsonb_array_elements(v_form -> 'questions') q where q ->> 'key' = v_key;
  v_type := v_question ->> 'type';
  if v_question is null or not (case v_measure
      when 'share' then v_type = 'choice'
      when 'distribution' then v_type in ('choice', 'scale', 'slider')
      when 'mean' then v_type in ('scale', 'slider')
      when 'frequency' then v_type = 'multi'
      when 'win_rate' then v_type = 'rank' or (v_form ->> 'layout' = 'pair' and v_type = 'choice'
        and exists (select 1 from jsonb_array_elements(v_question -> 'options') o where o ->> 'key' = 'a'))
      when 'rank' then v_type = 'rank'
      when 'best_worst' then v_type = 'best_worst'
      when 'scores' then v_type = 'multi_slider'
      when 'agreement' then v_type in ('choice', 'scale', 'slider', 'multi_slider')
      when 'cooccurrence' then v_type = 'multi'
      when 'list' then true
      else false end) then
    raise exception 'the measure does not suit the question' using errcode = '22023';
  end if;
  -- A pair's variants, and a set's, are what it compares: they are not a way to break it down.
  if v_form ->> 'layout' in ('pair', 'set') and ('variant' = any (v_by) or v_filters ? 'variant') then
    raise exception 'a pair is not broken down by variant' using errcode = '22023';
  end if;
  -- A set's pick among its items is counted by the variant picked, not by the slot's letter.
  v_set_pick := v_form ->> 'layout' = 'set' and v_type = 'choice'
    and exists (select 1 from jsonb_array_elements(v_question -> 'options') o where o ->> 'key' = 'a');

  if v_measure in ('share', 'distribution', 'frequency') then
    with facts as (
      select r.id as response_id, g.grp
      from public.responses r
      join public.task_items ta on ta.task_id = r.task_id and ta.slot = 0
      cross join lateral private.insight_groups(v_by, ta.item_id, r.user_id, r.id) as g(grp)
      where r.study_id = s.id and private.insight_passes(v_filters, ta.item_id, r.user_id, r.id) and (v_small is null or not (g.grp = any (v_small)))
    ),
    answered as (
      -- A slider's answers are counted in tens: 0-9 under '0', ... 90-100 under '90'.
      select f.grp, f.response_id,
        case when v_type = 'slider' then (least(floor(a.value_num / 10), 9) * 10)::integer::text
          when v_set_pick then (select i.variant from public.items i where i.id = a.item_id)
          else coalesce(a.value_key, a.value_num::text) end as k
      from facts f left join public.answers a on a.response_id = f.response_id and a.question_key = v_key
    ),
    counted as (select x.grp, x.k, count(*) as c from answered x where x.k is not null group by x.grp, x.k),
    totals as (
      select x.grp, count(distinct x.response_id) filter (where v_measure = 'frequency' or x.k is not null) as n
      from answered x group by x.grp
    )
    select jsonb_agg(jsonb_build_object('group', t.grp, 'n', t.n,
        'counts', coalesce((select jsonb_object_agg(c.k, c.c) from counted c where c.grp = t.grp), '{}')) order by private.insight_order(t.grp, v_by) collate "C")
    into v_rows from totals t;

  elsif v_measure = 'mean' then
    with facts as (
      select r.id as response_id, g.grp
      from public.responses r
      join public.task_items ta on ta.task_id = r.task_id and ta.slot = 0
      cross join lateral private.insight_groups(v_by, ta.item_id, r.user_id, r.id) as g(grp)
      where r.study_id = s.id and private.insight_passes(v_filters, ta.item_id, r.user_id, r.id) and (v_small is null or not (g.grp = any (v_small)))
    )
    select jsonb_agg(jsonb_build_object('group', x.grp, 'n', x.n, 'mean', x.mean, 'sd', x.sd, 'median', x.median) order by private.insight_order(x.grp, v_by) collate "C")
    into v_rows
    from (
      select f.grp, count(a.value_num) as n, avg(a.value_num) as mean, stddev_samp(a.value_num) as sd,
        percentile_cont(0.5) within group (order by a.value_num) as median
      from facts f left join public.answers a on a.response_id = f.response_id and a.question_key = v_key
      group by f.grp
    ) x;

  elsif v_measure = 'agreement' then
    with facts as (
      select r.id as response_id, r.task_id, g.grp
      from public.responses r
      join public.task_items ta on ta.task_id = r.task_id and ta.slot = 0
      cross join lateral private.insight_groups(v_by, ta.item_id, r.user_id, r.id) as g(grp)
      where r.study_id = s.id and private.insight_passes(v_filters, ta.item_id, r.user_id, r.id) and (v_small is null or not (g.grp = any (v_small)))
    ),
    valued as (
      -- One value per answer and unit: the task, or the task and the item for a score per item. A choice's value is
      -- its option (a pair's and a set's are slots, the same item for every reviewer); a score's its number.
      select f.grp, f.response_id,
        case when v_type = 'multi_slider' then f.task_id::text || ':' || a.item_id::text else f.task_id::text end as unit,
        coalesce(a.value_key, a.value_num::text) as v
      from facts f join public.answers a on a.response_id = f.response_id and a.question_key = v_key
    ),
    pairable as (
      select x.*, count(*) over (partition by x.grp, x.unit) as m from valued x
    ),
    coincident as (
      -- Every ordered pair of two answers of a unit, weighted 1 / (answers in the unit - 1): Krippendorff's coincidences.
      select p.grp, p.v as a, q.v as b, sum(1.0 / (p.m - 1)) as weight
      from pairable p join pairable q on q.grp = p.grp and q.unit = p.unit and q.response_id <> p.response_id
      where p.m >= 2
      group by p.grp, p.v, q.v
    ),
    totals as (
      select g.grp,
        (select count(*) from pairable p where p.grp = g.grp and p.m >= 2) as n,
        (select count(distinct p.unit) from pairable p where p.grp = g.grp and p.m >= 2) as units
      from (select distinct f.grp from facts f) g
    )
    select jsonb_agg(jsonb_build_object('group', t.grp, 'n', t.n, 'units', t.units,
        'coincidences', coalesce((select jsonb_agg(jsonb_build_object('a', c.a, 'b', c.b, 'weight', c.weight) order by c.a collate "C", c.b collate "C")
          from coincident c where c.grp = t.grp), '[]')) order by private.insight_order(t.grp, v_by) collate "C")
    into v_rows from totals t;

  elsif v_measure = 'cooccurrence' then
    with facts as (
      select r.id as response_id, g.grp
      from public.responses r
      join public.task_items ta on ta.task_id = r.task_id and ta.slot = 0
      cross join lateral private.insight_groups(v_by, ta.item_id, r.user_id, r.id) as g(grp)
      where r.study_id = s.id and private.insight_passes(v_filters, ta.item_id, r.user_id, r.id) and (v_small is null or not (g.grp = any (v_small)))
    ),
    labelled as (
      select f.grp, f.response_id, a.value_key as label
      from facts f join public.answers a on a.response_id = f.response_id and a.question_key = v_key
    ),
    together as (
      -- Every two labels of one response, each pair once (the smaller first, in byte order), and how many picked both.
      select x.grp, x.label as a, y.label as b, count(*) as n
      from labelled x join labelled y on y.response_id = x.response_id and y.grp = x.grp and (x.label collate "C") < (y.label collate "C")
      group by x.grp, x.label, y.label
    ),
    -- A response is in a group once (a list field puts it in a group per element, each once).
    totals as (select f.grp, count(*) as n from facts f group by f.grp)
    select jsonb_agg(jsonb_build_object('group', t.grp, 'n', t.n,
        'together', coalesce((select jsonb_agg(jsonb_build_object('a', p.a, 'b', p.b, 'n', p.n) order by p.n desc, p.a collate "C", p.b collate "C")
          from (select * from together x where x.grp = t.grp order by x.n desc, x.a collate "C", x.b collate "C" limit 50) p), '[]')) order by private.insight_order(t.grp, v_by) collate "C")
    into v_rows from totals t;

  elsif v_measure = 'scores' then
    -- The variant the study names as the reference hidden among the items, if any.
    v_reference := s.spec -> 'pairing' ->> 'hidden_reference';
    with facts as (
      select r.id as response_id, g.grp
      from public.responses r
      join public.task_items ta on ta.task_id = r.task_id and ta.slot = 0
      cross join lateral private.insight_groups(v_by, ta.item_id, r.user_id, r.id) as g(grp)
      where r.study_id = s.id and private.insight_passes(v_filters, ta.item_id, r.user_id, r.id) and (v_small is null or not (g.grp = any (v_small)))
    ),
    scored as (
      -- One row per item an answer scores, by the item's variant.
      select f.grp, f.response_id, i.variant, a.value_num as score
      from facts f
      join public.answers a on a.response_id = f.response_id and a.question_key = v_key
      join public.items i on i.id = a.item_id
    ),
    per as (
      select x.grp, x.variant, count(*) as n, avg(x.score) as mean, stddev_samp(x.score) as sd,
        percentile_cont(0.5) within group (order by x.score) as median
      from scored x group by x.grp, x.variant
    ),
    gaps as (
      -- Each other variant's score less the hidden reference's, in the same answer.
      select x.grp, x.variant, count(*) as n, avg(x.score - h.score) as mean, stddev_samp(x.score - h.score) as sd
      from scored x join scored h on h.response_id = x.response_id and h.grp = x.grp and h.variant = v_reference
      where x.variant <> v_reference
      group by x.grp, x.variant
    ),
    totals as (
      select f.grp, count(distinct x.response_id) as n,
        count(distinct x.response_id) filter (where x.variant = v_reference and x.score >= 90) as high
      from facts f left join scored x on x.response_id = f.response_id and x.grp = f.grp
      group by f.grp
    )
    select jsonb_agg(jsonb_build_object('group', t.grp, 'n', t.n,
        'scores', coalesce((select jsonb_object_agg(p.variant, jsonb_build_object('n', p.n, 'mean', p.mean, 'sd', p.sd, 'median', p.median)) from per p where p.grp = t.grp), '{}'),
        'reference', v_reference,
        'against', coalesce((select jsonb_object_agg(g.variant, jsonb_build_object('n', g.n, 'mean', g.mean, 'sd', g.sd)) from gaps g where g.grp = t.grp), '{}'),
        'reference_high', case when v_reference is not null then t.high end) order by private.insight_order(t.grp, v_by) collate "C")
    into v_rows from totals t;

  elsif v_measure in ('rank', 'best_worst') then
    with facts as (
      select r.id as response_id, g.grp
      from public.responses r
      join public.task_items ta on ta.task_id = r.task_id and ta.slot = 0
      cross join lateral private.insight_groups(v_by, ta.item_id, r.user_id, r.id) as g(grp)
      where r.study_id = s.id and private.insight_passes(v_filters, ta.item_id, r.user_id, r.id) and (v_small is null or not (g.grp = any (v_small)))
    ),
    named as (
      -- One row per item an answer names, by the item's variant: under its place for a ranking (1 the best), under
      -- `best` or `worst` for a best-worst.
      select f.grp, f.response_id, i.variant, coalesce(a.value_key, a.value_num::integer::text) as k
      from facts f
      join public.answers a on a.response_id = f.response_id and a.question_key = v_key
      join public.items i on i.id = a.item_id
    ),
    counted as (select x.grp, x.variant, x.k, count(*) as c from named x group by x.grp, x.variant, x.k),
    tallied as (select c.grp, c.variant, jsonb_object_agg(c.k, c.c) as tally from counted c group by c.grp, c.variant),
    totals as (
      select f.grp, count(distinct a.response_id) as n
      from facts f left join public.answers a on a.response_id = f.response_id and a.question_key = v_key
      group by f.grp
    )
    select jsonb_agg(jsonb_build_object('group', t.grp, 'n', t.n,
        'items', coalesce((select jsonb_object_agg(x.variant, x.tally) from tallied x where x.grp = t.grp), '{}')) order by private.insight_order(t.grp, v_by) collate "C")
    into v_rows from totals t;

  elsif v_measure = 'win_rate' and v_type = 'rank' then
    with facts as (
      select r.id as response_id, r.task_id, g.grp
      from public.responses r
      join public.task_items ta on ta.task_id = r.task_id and ta.slot = 0
      cross join lateral private.insight_groups(v_by, ta.item_id, r.user_id, r.id) as g(grp)
      where r.study_id = s.id and private.insight_passes(v_filters, ta.item_id, r.user_id, r.id) and (v_small is null or not (g.grp = any (v_small)))
    ),
    placed as (
      select f.grp, f.response_id, ti.slot, i.variant, a.value_num as place
      from facts f
      join public.answers a on a.response_id = f.response_id and a.question_key = v_key
      join public.task_items ti on ti.task_id = f.task_id and ti.item_id = a.item_id
      join public.items i on i.id = a.item_id
    ),
    duels as (
      -- A ranking taken apart: every two of its items are a duel the one placed higher won. `a` is the variant of the
      -- lower slot, as in a pair; a ranking has no draw.
      select x.grp, x.variant as va, y.variant as vb,
        count(*) filter (where x.place < y.place) as aw, count(*) filter (where y.place < x.place) as bw
      from placed x join placed y on y.response_id = x.response_id and y.grp = x.grp and y.slot > x.slot
      group by x.grp, x.variant, y.variant
    )
    select jsonb_agg(jsonb_build_object('group', g.grp, 'n', g.n, 'pairs', g.pairs) order by private.insight_order(g.grp, v_by) collate "C")
    into v_rows
    from (
      select d.grp, (select count(distinct p.response_id) from placed p where p.grp = d.grp)::integer as n,
        jsonb_agg(jsonb_build_object('a', d.va, 'b', d.vb, 'a_wins', d.aw, 'b_wins', d.bw, 'ties', 0, 'both_bad', 0)
          order by d.va collate "C", d.vb collate "C") as pairs
      from duels d group by d.grp
    ) g;

  elsif v_measure = 'win_rate' then
    with facts as (
      select r.id as response_id, r.task_id, g.grp
      from public.responses r
      join public.task_items ta on ta.task_id = r.task_id and ta.slot = 0
      cross join lateral private.insight_groups(v_by, ta.item_id, r.user_id, r.id) as g(grp)
      where r.study_id = s.id and private.insight_passes(v_filters, ta.item_id, r.user_id, r.id) and (v_small is null or not (g.grp = any (v_small)))
    ),
    duels as (
      select f.grp, ia.variant as va, ib.variant as vb, a.value_key as k
      from facts f
      join public.answers a on a.response_id = f.response_id and a.question_key = v_key
      join public.task_items ta on ta.task_id = f.task_id and ta.slot = 0
      join public.items ia on ia.id = ta.item_id
      join public.task_items tb on tb.task_id = f.task_id and tb.slot = 1
      join public.items ib on ib.id = tb.item_id
    ),
    tallied as (
      select d.grp, d.va, d.vb, count(*) as c,
        count(*) filter (where d.k = 'a') as aw, count(*) filter (where d.k = 'b') as bw,
        count(*) filter (where d.k = 'tie') as t, count(*) filter (where d.k = 'both_bad') as bb
      from duels d group by d.grp, d.va, d.vb
    )
    select jsonb_agg(jsonb_build_object('group', g.grp, 'n', g.n, 'pairs', g.pairs) order by private.insight_order(g.grp, v_by) collate "C")
    into v_rows
    from (
      select x.grp, sum(x.c)::integer as n,
        jsonb_agg(jsonb_build_object('a', x.va, 'b', x.vb, 'a_wins', x.aw, 'b_wins', x.bw, 'ties', x.t, 'both_bad', x.bb)
          order by x.va collate "C", x.vb collate "C") as pairs
      from tallied x group by x.grp
    ) g;

  else
    with facts as (
      select r.id as response_id, r.task_id, r.user_id, r.answers, g.grp
      from public.responses r
      join public.task_items ta on ta.task_id = r.task_id and ta.slot = 0
      cross join lateral private.insight_groups(v_by, ta.item_id, r.user_id, r.id) as g(grp)
      where r.study_id = s.id and r.answers ? v_key and private.insight_passes(v_filters, ta.item_id, r.user_id, r.id) and (v_small is null or not (g.grp = any (v_small)))
    ),
    entries as (
      select f.grp, t.seq, lower(u.email) as reviewer,
        jsonb_build_object('task', f.task_id, 'response', f.response_id,
          'items', (select jsonb_agg(i.external_id order by ti.slot) from public.task_items ti join public.items i on i.id = ti.item_id where ti.task_id = f.task_id),
          'variants', (select jsonb_agg(i.variant order by ti.slot) from public.task_items ti join public.items i on i.id = ti.item_id where ti.task_id = f.task_id),
          'outputs', (select jsonb_agg((
              select jsonb_strip_nulls(jsonb_build_object('modality', p.modality, 'key', p.storage_key, 'source', p.connection_id, 'text', p.text_content, 'format', p.text_format))
              from public.item_parts p where p.item_id = ti.item_id and p.slot = 'output' order by p.position limit 1) order by ti.slot)
            from public.task_items ti where ti.task_id = f.task_id),
          'value', f.answers -> v_key, 'reviewer', case when v_internal then lower(u.email) end) as entry,
        row_number() over (partition by f.grp order by t.seq, lower(u.email) collate "C") as rn
      from facts f join public.tasks t on t.id = f.task_id left join auth.users u on u.id = f.user_id
    )
    select jsonb_agg(jsonb_build_object('group', l.grp, 'n', l.n, 'entries', l.entries) order by private.insight_order(l.grp, v_by) collate "C")
    into v_rows
    from (
      select e.grp, count(*)::integer as n, jsonb_agg(e.entry order by e.rn) filter (where e.rn <= 200) as entries
      from entries e group by e.grp
    ) l;
  end if;

  return jsonb_build_object('measure', v_measure, 'question', v_key, 'rows', coalesce(v_rows, '[]'), 'hidden', coalesce(cardinality(v_small), 0));
end $$;

-- ── withdrawing the consent to the profile ───────────────────────────────────────────────────────────────────────────

-- 0021's, clearing the bands of past answers with the profile.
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
    -- The consent covered the bands copied to past answers too: they go, the answers stay (P1B-11).
    update public.response_segments rs set age = null, gender = null, city = null, education = null, occupation = null
    where rs.response_id in (select r.id from public.responses r where r.user_id = v_user);
  end if;
end $$;

-- ── grants ───────────────────────────────────────────────────────────────────────────────────────────────────────────

revoke all on public.response_segments from public, anon, authenticated;
grant select on public.response_segments to authenticated;

revoke execute on function private.age_band(integer, timestamptz), private.segment_of(public.responses), private.segment_response(),
  private.insight_values(text, uuid, uuid, uuid), private.insight_groups(text[], uuid, uuid, uuid), private.insight_passes(jsonb, uuid, uuid, uuid)
  from public, anon, authenticated;
revoke execute on function public.console_insight(jsonb), public.reviewer_consent_withdraw(text) from public, anon, authenticated;
grant execute on function public.console_insight(jsonb), public.reviewer_consent_withdraw(text) to authenticated;
