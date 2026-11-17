-- 0018 Phase 2 insights (task P2-05, D-042): two more measures of `console_insight`. `agreement` sends, per group, the
-- coincidence matrix of the tasks answered by two reviewers or more (a choice's options, a score's numbers; a score per
-- item item by item), from which core computes Krippendorff's alpha (`stats/agreement.ts`): the counts, never who said
-- what. `cooccurrence` sends a multi's labels picked together, every two labels of one response, at most fifty pairs
-- a group, the most frequent first.
--
-- The function below is 0017's with that added.

-- 0017's, with agreement and labels picked together.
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
      cross join lateral private.insight_groups(v_by, ta.item_id, r.user_id) as g(grp)
      where r.study_id = s.id and private.insight_passes(v_filters, ta.item_id, r.user_id)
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
      cross join lateral private.insight_groups(v_by, ta.item_id, r.user_id) as g(grp)
      where r.study_id = s.id and private.insight_passes(v_filters, ta.item_id, r.user_id)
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
      cross join lateral private.insight_groups(v_by, ta.item_id, r.user_id) as g(grp)
      where r.study_id = s.id and private.insight_passes(v_filters, ta.item_id, r.user_id)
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
      cross join lateral private.insight_groups(v_by, ta.item_id, r.user_id) as g(grp)
      where r.study_id = s.id and private.insight_passes(v_filters, ta.item_id, r.user_id)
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
      cross join lateral private.insight_groups(v_by, ta.item_id, r.user_id) as g(grp)
      where r.study_id = s.id and private.insight_passes(v_filters, ta.item_id, r.user_id)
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
      cross join lateral private.insight_groups(v_by, ta.item_id, r.user_id) as g(grp)
      where r.study_id = s.id and private.insight_passes(v_filters, ta.item_id, r.user_id)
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
      cross join lateral private.insight_groups(v_by, ta.item_id, r.user_id) as g(grp)
      where r.study_id = s.id and private.insight_passes(v_filters, ta.item_id, r.user_id)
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
              select jsonb_strip_nulls(jsonb_build_object('modality', p.modality, 'key', p.storage_key, 'source', p.connection_id, 'text', p.text_content, 'format', p.text_format))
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
