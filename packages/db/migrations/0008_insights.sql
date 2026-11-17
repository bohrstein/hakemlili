-- Hakemli 0008: the insight query (docs/product/insights.md, "Query contract"). One function answers every question
-- the results page, exports and reports ask: one question of a study, one measure, broken down by up to two
-- dimensions and narrowed by filters. It answers with counts; core's `insightRows` turns them into shares, means, win
-- rates and rankings with their intervals, so the statistics live in one place.
--
-- A dimension is a field of the item (slot a's in a pair; a list field counts once per element, a missing one as
-- null), the item's variant (single items only: a pair's variants are what it compares), the label of the import that
-- last wrote the item, or the reviewer (members see each other's addresses; every study is internal in Phase 1a).
--
-- Rules followed (docs/engineering/database.md): idempotent; the definer function checks membership first and has an
-- empty search_path; explicit grants.

-- The common queries: one question's answers of one response.
create index if not exists answers_response_question_idx on public.answers (response_id, question_key);

-- The values of one dimension for a response's item and reviewer. Several for a list field, one otherwise.
create or replace function private.insight_values(p_dim text, p_item uuid, p_user uuid) returns setof jsonb
language sql stable set search_path = ''
as $$
  select to_jsonb(i.variant) from public.items i where p_dim = 'variant' and i.id = p_item
  union all
  select to_jsonb(m.label) from public.items i left join public.imports m on m.id = i.import_id where p_dim = 'import' and i.id = p_item
  union all
  select to_jsonb(lower(u.email)) from auth.users u where p_dim = 'reviewer' and u.id = p_user
  union all
  select v.value
  from public.items i
  cross join lateral (select i.fields -> substr(p_dim, 7) as raw) f
  cross join lateral (
    select e as value from jsonb_array_elements(case when jsonb_typeof(f.raw) = 'array' then f.raw else '[]' end) e
    union all
    -- No element, no field, or null: the null group.
    select case when jsonb_typeof(f.raw) = 'array' then 'null'::jsonb else coalesce(f.raw, 'null') end
    where case when jsonb_typeof(f.raw) = 'array' then jsonb_array_length(f.raw) = 0 else true end
  ) v
  where p_dim like 'field:%' and i.id = p_item
$$;

-- The groups a response falls in: one per combination of its dimensions' values; one empty group without dimensions.
create or replace function private.insight_groups(p_by text[], p_item uuid, p_user uuid) returns setof jsonb
language sql stable set search_path = ''
as $$
  select '{}'::jsonb where coalesce(cardinality(p_by), 0) = 0
  union all
  select jsonb_build_object(p_by[1], v1) from private.insight_values(p_by[1], p_item, p_user) v1 where cardinality(p_by) = 1
  union all
  select jsonb_build_object(p_by[1], v1, p_by[2], v2)
  from private.insight_values(p_by[1], p_item, p_user) v1, private.insight_values(p_by[2], p_item, p_user) v2
  where cardinality(p_by) = 2
$$;

-- Does a response pass the filters: for each filtered dimension, one of its values is among the wanted ones?
create or replace function private.insight_passes(p_filters jsonb, p_item uuid, p_user uuid) returns boolean
language sql stable set search_path = ''
as $$
  select not exists (
    select 1 from jsonb_each(coalesce(p_filters, '{}')) f
    where not exists (select 1 from private.insight_values(f.key, p_item, p_user) v where f.value @> jsonb_build_array(v)))
$$;

-- The order of groups: by the first dimension's value, then the second's, as JSON text in byte order (jsonb would sort
-- a group's keys by their length, not by the order the query names them).
create or replace function private.insight_order(p_group jsonb, p_by text[]) returns text
language sql immutable set search_path = ''
as $$ select jsonb_build_array(p_group -> p_by[1], p_group -> p_by[2])::text $$;

-- One insight question, answered with counts per group (core's `RawInsightRow`), in group order:
--   share, distribution, frequency: {group, n, counts}; a multi's n is every response in the group, the others' the
--     responses that answered;
--   mean: {group, n, mean, sd};
--   win_rate: {group, n, pairs: [{a, b, a_wins, b_wins, ties, both_bad}]}, a and b the variants in slots a and b;
--   list: {group, n, entries: [{task, response, items, variants, outputs, value, reviewer}]}, at most 200 entries a
--     group; `items` are the task's items' ids in slot order, `variants` their variants and `outputs` their first output
--     part ({modality, key | text, format}), for the page to open the items behind a number (members see variants).
-- Any member of the study's organization (42501 otherwise). A query core would refuse, a question the form does not
-- have, or a measure that does not suit it: 22023.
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
  v_dim constant text := '^(field:[A-Za-z_][A-Za-z0-9_.-]{0,63}|variant|import|reviewer)$';
  v_rows jsonb;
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

  select f.definition into v_form from public.forms f where f.id = s.form_id;
  select q into v_question from jsonb_array_elements(v_form -> 'questions') q where q ->> 'key' = v_key;
  v_type := v_question ->> 'type';
  if v_question is null or not (case v_measure
      when 'share' then v_type = 'choice'
      when 'distribution' then v_type in ('choice', 'scale')
      when 'mean' then v_type = 'scale'
      when 'frequency' then v_type = 'multi'
      when 'win_rate' then v_form ->> 'layout' = 'pair' and v_type = 'choice'
        and exists (select 1 from jsonb_array_elements(v_question -> 'options') o where o ->> 'key' = 'a')
      when 'list' then true
      else false end) then
    raise exception 'the measure does not suit the question' using errcode = '22023';
  end if;
  -- A pair's variants are what it compares: they are not a way to break it down.
  if v_form ->> 'layout' = 'pair' and ('variant' = any (v_by) or v_filters ? 'variant') then
    raise exception 'a pair is not broken down by variant' using errcode = '22023';
  end if;

  if v_measure in ('share', 'distribution', 'frequency') then
    with facts as (
      select r.id as response_id, g.grp
      from public.responses r
      join public.task_items ta on ta.task_id = r.task_id and ta.slot = 0
      cross join lateral private.insight_groups(v_by, ta.item_id, r.user_id) as g(grp)
      where r.study_id = s.id and private.insight_passes(v_filters, ta.item_id, r.user_id)
    ),
    answered as (
      select f.grp, f.response_id, coalesce(a.value_key, a.value_num::text) as k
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
      cross join lateral private.insight_groups(v_by, ta.item_id, r.user_id) as g(grp)
      where r.study_id = s.id and private.insight_passes(v_filters, ta.item_id, r.user_id)
    )
    select jsonb_agg(jsonb_build_object('group', x.grp, 'n', x.n, 'mean', x.mean, 'sd', x.sd) order by private.insight_order(x.grp, v_by) collate "C")
    into v_rows
    from (
      select f.grp, count(a.value_num) as n, avg(a.value_num) as mean, stddev_samp(a.value_num) as sd
      from facts f left join public.answers a on a.response_id = f.response_id and a.question_key = v_key
      group by f.grp
    ) x;

  elsif v_measure = 'win_rate' then
    with facts as (
      select r.id as response_id, r.task_id, g.grp
      from public.responses r
      join public.task_items ta on ta.task_id = r.task_id and ta.slot = 0
      cross join lateral private.insight_groups(v_by, ta.item_id, r.user_id) as g(grp)
      where r.study_id = s.id and private.insight_passes(v_filters, ta.item_id, r.user_id)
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
      cross join lateral private.insight_groups(v_by, ta.item_id, r.user_id) as g(grp)
      where r.study_id = s.id and r.answers ? v_key and private.insight_passes(v_filters, ta.item_id, r.user_id)
    ),
    entries as (
      select f.grp, t.seq, lower(u.email) as reviewer,
        jsonb_build_object('task', f.task_id, 'response', f.response_id,
          'items', (select jsonb_agg(i.external_id order by ti.slot) from public.task_items ti join public.items i on i.id = ti.item_id where ti.task_id = f.task_id),
          'variants', (select jsonb_agg(i.variant order by ti.slot) from public.task_items ti join public.items i on i.id = ti.item_id where ti.task_id = f.task_id),
          'outputs', (select jsonb_agg((
              select jsonb_strip_nulls(jsonb_build_object('modality', p.modality, 'key', p.storage_key, 'text', p.text_content, 'format', p.text_format))
              from public.item_parts p where p.item_id = ti.item_id and p.slot = 'output' order by p.position limit 1) order by ti.slot)
            from public.task_items ti where ti.task_id = f.task_id),
          'value', f.answers -> v_key, 'reviewer', lower(u.email)) as entry,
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

  return jsonb_build_object('measure', v_measure, 'question', v_key, 'rows', coalesce(v_rows, '[]'));
end $$;

revoke execute on function
  public.console_insight(jsonb), private.insight_values(text, uuid, uuid), private.insight_groups(text[], uuid, uuid),
  private.insight_passes(jsonb, uuid, uuid), private.insight_order(jsonb, text[])
from public, anon, authenticated;
grant execute on function public.console_insight(jsonb) to authenticated;
