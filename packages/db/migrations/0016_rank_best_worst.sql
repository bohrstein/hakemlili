-- 0016 `rank` and `best_worst` (task P2-03, D-042). Two answer types of a set (D-043): a ranking names every item of
-- the set once, the best first; a best-worst names two, the best and then the worst. Both name items by slot, as a set's
-- pick does, and are written once more as rows: a ranking's one per item with its place (`value_num`, 1 the best), a
-- best-worst's two with `value_key` `best` and `worst`, each against the item.
--
-- Results: `rank` and `best_worst` count, per variant, how often it was named where; `win_rate` takes a ranking apart
-- into the duels of every two variants. Core makes the numbers (`stats/items.ts`, `stats/pairs.ts`).
--
-- The functions below are 0014's and 0015's with that added. Core says the same in `forms/schema.ts`,
-- `forms/answers.ts` and `insights/query.ts`.

-- ── the form ─────────────────────────────────────────────────────────────────────────────────────────────────────────

-- 0014's, with the two types: no options (the items are the options), a set's only, a best-worst's two ends named.
create or replace function private.form_question_problem(p_question jsonb, p_layout text) returns text
language plpgsql immutable set search_path = ''
as $$
declare
  v_type text := p_question ->> 'type';
  v_keys text[];
  v_slots text[];
  v_count integer;
begin
  if jsonb_typeof(p_question) is distinct from 'object' or jsonb_typeof(p_question -> 'type') is distinct from 'string'
    or v_type not in ('choice', 'multi', 'scale', 'text', 'slider', 'rank', 'best_worst') then
    return 'type';
  end if;
  if not private.has_keys(p_question,
      array['type', 'key', 'label', 'required'] || case v_type
        when 'choice' then array['options'] when 'multi' then array['options', 'allowCustom', 'min', 'max']
        when 'scale' then array['min', 'max', 'minLabel', 'maxLabel'] when 'slider' then array['min', 'max', 'minLabel', 'maxLabel']
        when 'rank' then array[]::text[] when 'best_worst' then array['bestLabel', 'worstLabel']
        else array['maxLength', 'multiline'] end,
      array['type', 'key', 'label', 'required'] || case v_type
        when 'choice' then array['options'] when 'multi' then array['options', 'allowCustom']
        when 'scale' then array['min', 'max'] when 'slider' then array['min', 'max']
        when 'rank' then array[]::text[] when 'best_worst' then array['bestLabel', 'worstLabel']
        else array['maxLength', 'multiline'] end) then
    return 'keys';
  end if;
  if jsonb_typeof(p_question -> 'key') <> 'string' or (p_question ->> 'key') !~ '^[a-z][a-z0-9_]*$' or length(p_question ->> 'key') > 40 then
    return 'key';
  end if;
  if not private.is_form_label(p_question -> 'label', 200) then return 'label'; end if;
  if jsonb_typeof(p_question -> 'required') <> 'boolean' then return 'required'; end if;

  if v_type = 'choice' then
    if private.form_options_problem(p_question -> 'options', 2, 9) is not null then return 'options'; end if;
    select array_agg(o ->> 'key') into v_keys from jsonb_array_elements(p_question -> 'options') o;
    v_slots := array(select k from unnest(v_keys) k where k in ('a', 'b', 'tie', 'both_bad'));
    -- In a single layout there is no item a or b; in a pair a choice either picks between the items or is about
    -- something else, never both.
    if p_layout = 'single' and cardinality(v_slots) > 0 then return 'options'; end if;
    if p_layout = 'pair' and cardinality(v_slots) > 0
      and (cardinality(v_slots) <> cardinality(v_keys) or not ('a' = any (v_keys)) or not ('b' = any (v_keys))) then
      return 'options';
    end if;
  elsif v_type = 'multi' then
    if private.form_options_problem(p_question -> 'options', 0, 17) is not null then return 'options'; end if;
    if jsonb_typeof(p_question -> 'allowCustom') <> 'boolean' then return 'allowCustom'; end if;
    if p_question ? 'min' and not private.is_json_int(p_question -> 'min', 0, 1e9) then return 'min'; end if;
    if p_question ? 'max' and not private.is_json_int(p_question -> 'max', 1, 1e9) then return 'max'; end if;
    v_count := jsonb_array_length(p_question -> 'options');
    if v_count = 0 and p_question -> 'allowCustom' = 'false' then return 'options'; end if;
    if p_question ? 'min' and p_question ? 'max' and (p_question ->> 'min')::numeric > (p_question ->> 'max')::numeric then return 'min'; end if;
    if p_question -> 'allowCustom' = 'false' and p_question ? 'max' and (p_question ->> 'max')::numeric > v_count then return 'max'; end if;
    if p_question -> 'allowCustom' = 'false' and p_question ? 'min' and (p_question ->> 'min')::numeric > v_count then return 'min'; end if;
  elsif v_type = 'scale' then
    if p_question -> 'min' is distinct from '1' then return 'min'; end if;
    if (p_question -> 'max') not in ('5', '7') then return 'max'; end if;
    if p_question ? 'minLabel' and not private.is_form_label(p_question -> 'minLabel', 80) then return 'minLabel'; end if;
    if p_question ? 'maxLabel' and not private.is_form_label(p_question -> 'maxLabel', 80) then return 'maxLabel'; end if;
  elsif v_type = 'slider' then
    -- Always 0 to 100, so one study's mean reads like another's.
    if p_question -> 'min' is distinct from '0' then return 'min'; end if;
    if p_question -> 'max' is distinct from '100' then return 'max'; end if;
    if p_question ? 'minLabel' and not private.is_form_label(p_question -> 'minLabel', 80) then return 'minLabel'; end if;
    if p_question ? 'maxLabel' and not private.is_form_label(p_question -> 'maxLabel', 80) then return 'maxLabel'; end if;
  elsif v_type in ('rank', 'best_worst') then
    -- The items are the options, so there is nothing to list; and only a set has items to put in order.
    if p_layout <> 'set' then return 'type'; end if;
    if v_type = 'best_worst' and not private.is_form_label(p_question -> 'bestLabel', 80) then return 'bestLabel'; end if;
    if v_type = 'best_worst' and not private.is_form_label(p_question -> 'worstLabel', 80) then return 'worstLabel'; end if;
  else
    if not private.is_json_int(p_question -> 'maxLength', 1, 10000) then return 'maxLength'; end if;
    if jsonb_typeof(p_question -> 'multiline') <> 'boolean' then return 'multiline'; end if;
  end if;
  return null;
end $$;

-- 0015's, with the two presets.
create or replace function private.form_problem(p_form jsonb) returns text
language plpgsql immutable set search_path = ''
as $$
declare
  v_layout text := p_form ->> 'layout';
  v_show jsonb := p_form -> 'show';
  v_behaviour jsonb := p_form -> 'behaviour';
  v_question jsonb;
  v_size integer;
  v_keys text[];
  v_picked text[];
begin
  if not private.has_keys(p_form, array['version', 'preset', 'layout', 'size', 'reference', 'show', 'questions', 'behaviour'],
      array['version', 'preset', 'layout', 'show', 'questions', 'behaviour']) then
    return 'form';
  end if;
  if p_form -> 'version' is distinct from '1' then return 'version'; end if;
  if jsonb_typeof(p_form -> 'preset') <> 'string' or (p_form ->> 'preset') not in ('binary', 'classify', 'tags', 'rating',
      'rubric', 'checklist', 'comment', 'real_or_generated', 'ab', 'ab_tie', 'ab_graded', 'ab_criteria', 'ref_rating', 'ref_closer',
      'slider', 'best_of_n', 'ranking', 'best_worst') then
    return 'preset';
  end if;
  if jsonb_typeof(p_form -> 'layout') <> 'string' or v_layout not in ('single', 'pair', 'set') then return 'layout'; end if;
  -- A set says how many items it shows, three to eight; nothing else has a size.
  if (v_layout = 'set') <> (p_form ? 'size') then return 'size'; end if;
  if v_layout = 'set' then
    if not private.is_json_int(p_form -> 'size', 3, 8) then return 'size'; end if;
    v_size := (p_form ->> 'size')::integer;
  end if;
  if p_form ? 'reference' and not (private.has_keys(p_form -> 'reference', array['role'], array['role'])
      and jsonb_typeof(p_form -> 'reference' -> 'role') = 'string' and (p_form -> 'reference' ->> 'role') ~ '^[a-z][a-z0-9_]{0,39}$') then
    return 'reference';
  end if;
  if not private.has_keys(v_show, array['inputs', 'fields'], array['inputs', 'fields']) then return 'show'; end if;
  if not ((v_show -> 'inputs') in ('"all"', '"none"') or (jsonb_typeof(v_show -> 'inputs') = 'array'
      and jsonb_array_length(v_show -> 'inputs') <= 32
      and not exists (select 1 from jsonb_array_elements(v_show -> 'inputs') e
        where jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^[a-z][a-z0-9_]{0,39}$'))) then
    return 'show.inputs';
  end if;
  if not (jsonb_typeof(v_show -> 'fields') = 'array' and jsonb_array_length(v_show -> 'fields') <= 100
      and not exists (select 1 from jsonb_array_elements(v_show -> 'fields') e
        where jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^[A-Za-z_][A-Za-z0-9_.-]{0,63}$')) then
    return 'show.fields';
  end if;
  if not (private.has_keys(v_behaviour, array['minViewMs', 'autoAdvance', 'allowSkip'], array['minViewMs', 'autoAdvance', 'allowSkip'])
      and private.is_json_int(v_behaviour -> 'minViewMs', 0, 60000)
      and jsonb_typeof(v_behaviour -> 'autoAdvance') = 'boolean' and jsonb_typeof(v_behaviour -> 'allowSkip') = 'boolean') then
    return 'behaviour';
  end if;
  if jsonb_typeof(p_form -> 'questions') <> 'array' or jsonb_array_length(p_form -> 'questions') not between 1 and 8 then
    return 'questions';
  end if;
  for v_question in select q from jsonb_array_elements(p_form -> 'questions') q loop
    if private.form_question_problem(v_question, v_layout) is not null then return 'questions'; end if;
    -- In a set a choice picks one of its items (every slot of the set and nothing else) or is about something else;
    -- it has no draw.
    if v_layout = 'set' and v_question ->> 'type' = 'choice' then
      v_keys := array(select o ->> 'key' from jsonb_array_elements(v_question -> 'options') o);
      v_picked := array(select k from unnest(v_keys) k where k in ('a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'));
      if v_keys && array['tie', 'both_bad'] then return 'questions'; end if;
      if cardinality(v_picked) > 0 and not (cardinality(v_picked) = cardinality(v_keys) and cardinality(v_keys) = v_size
          and v_keys @> (array['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'])[1:v_size]) then
        return 'questions';
      end if;
    end if;
  end loop;
  if (select count(distinct q ->> 'key') from jsonb_array_elements(p_form -> 'questions') q) <> jsonb_array_length(p_form -> 'questions') then
    return 'questions';
  end if;
  return null;
end $$;

-- ── the answers ──────────────────────────────────────────────────────────────────────────────────────────────────────

-- 0014's, with a ranking and a best-worst: the rules of core's `validateAnswers`, in its order.
create or replace function private.answers_check(p_form jsonb, p_answers jsonb) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  q jsonb;
  v jsonb;
  v_key text;
  v_type text;
  v_clean jsonb := '{}';
  v_options text[];
  v_picked text[];
  v_raw text;
  v_entry text;
  v_size integer := coalesce((p_form ->> 'size')::integer, 0);
  v_named text[];
  v_wanted integer;
begin
  if jsonb_typeof(p_answers) is distinct from 'object' then
    return jsonb_build_object('problem', 'wrong_type');
  end if;
  if exists (select 1 from jsonb_object_keys(p_answers) k
      where not exists (select 1 from jsonb_array_elements(p_form -> 'questions') x where x ->> 'key' = k)) then
    return jsonb_build_object('problem', 'unknown_question');
  end if;
  for q in select x from jsonb_array_elements(p_form -> 'questions') x loop
    v_key := q ->> 'key';
    v_type := q ->> 'type';
    v := p_answers -> v_key;
    -- Left out, null, blank text or an empty list: unanswered.
    if v is null or jsonb_typeof(v) = 'null' or (jsonb_typeof(v) = 'string' and (v #>> '{}') ~ '^\s*$')
      or (jsonb_typeof(v) = 'array' and jsonb_array_length(v) = 0) then
      if q -> 'required' = 'true' then
        return jsonb_build_object('problem', 'required');
      end if;
      continue;
    end if;
    if v_type = 'choice' then
      if jsonb_typeof(v) <> 'string' then return jsonb_build_object('problem', 'wrong_type'); end if;
      if not exists (select 1 from jsonb_array_elements(q -> 'options') o where o ->> 'key' = v #>> '{}') then
        return jsonb_build_object('problem', 'unknown_option');
      end if;
      v_clean := v_clean || jsonb_build_object(v_key, v);
    elsif v_type in ('scale', 'slider') then
      if not private.is_json_int(v, -1e9, 1e9) then return jsonb_build_object('problem', 'wrong_type'); end if;
      if (v #>> '{}')::numeric not between (q ->> 'min')::numeric and (q ->> 'max')::numeric then
        return jsonb_build_object('problem', 'out_of_range');
      end if;
      v_clean := v_clean || jsonb_build_object(v_key, (v #>> '{}')::numeric);
    elsif v_type = 'text' then
      if jsonb_typeof(v) <> 'string' then return jsonb_build_object('problem', 'wrong_type'); end if;
      if length(v #>> '{}') > (q ->> 'maxLength')::integer then return jsonb_build_object('problem', 'too_long'); end if;
      v_clean := v_clean || jsonb_build_object(v_key, v);
    elsif v_type in ('rank', 'best_worst') then
      -- The set's slots in the order named: every one once for a ranking, the best and then the worst for a best-worst.
      if jsonb_typeof(v) <> 'array' or exists (select 1 from jsonb_array_elements(v) e where jsonb_typeof(e) <> 'string') then
        return jsonb_build_object('problem', 'wrong_type');
      end if;
      v_named := array(select x.e from jsonb_array_elements_text(v) with ordinality as x(e, n) order by x.n);
      if exists (select 1 from unnest(v_named) e where e !~ '^[a-h]$' or ascii(e) - 96 > v_size) then
        return jsonb_build_object('problem', 'unknown_option');
      end if;
      if (select count(distinct e) from unnest(v_named) e) <> cardinality(v_named) then return jsonb_build_object('problem', 'duplicate'); end if;
      v_wanted := case when v_type = 'rank' then v_size else 2 end;
      if cardinality(v_named) < v_wanted then return jsonb_build_object('problem', 'too_few'); end if;
      if cardinality(v_named) > v_wanted then return jsonb_build_object('problem', 'too_many'); end if;
      v_clean := v_clean || jsonb_build_object(v_key, v);
    else
      if jsonb_typeof(v) <> 'array' or exists (select 1 from jsonb_array_elements(v) e where jsonb_typeof(e) <> 'string') then
        return jsonb_build_object('problem', 'wrong_type');
      end if;
      v_options := array(select o ->> 'key' from jsonb_array_elements(q -> 'options') o);
      v_picked := '{}';
      for v_raw in select e from jsonb_array_elements_text(v) e loop
        v_entry := v_raw;
        if not (v_raw = any (v_options)) then
          if q -> 'allowCustom' is distinct from 'true' then return jsonb_build_object('problem', 'unknown_option'); end if;
          if length(regexp_replace(v_raw, '^\s+|\s+$', '', 'g')) > 60 then return jsonb_build_object('problem', 'too_long'); end if;
          -- Lower case by Unicode's own rules (ICU's root locale), as JavaScript's toLowerCase, whatever the
          -- database's locale: in the C locale lower() leaves Ç and İ as they are.
          v_entry := left(lower(regexp_replace(regexp_replace(v_raw, '^\s+|\s+$', '', 'g'), '\s+', ' ', 'g') collate "und-x-icu"), 60);
          if v_entry = '' then continue; end if;
        end if;
        if v_entry = any (v_picked) then return jsonb_build_object('problem', 'duplicate'); end if;
        v_picked := v_picked || v_entry;
      end loop;
      if q ? 'min' and cardinality(v_picked) < (q ->> 'min')::integer then return jsonb_build_object('problem', 'too_few'); end if;
      if q ? 'max' and cardinality(v_picked) > (q ->> 'max')::integer then return jsonb_build_object('problem', 'too_many'); end if;
      if cardinality(v_picked) = 0 then
        if q -> 'required' = 'true' then return jsonb_build_object('problem', 'required'); end if;
        continue;
      end if;
      v_clean := v_clean || jsonb_build_object(v_key, to_jsonb(v_picked));
    end if;
  end loop;
  return jsonb_build_object('answers', v_clean);
end $$;

-- 0015's, with a row per item a ranking or a best-worst names.
create or replace function private.write_answers(p_response uuid) returns void
language plpgsql set search_path = ''
as $$
declare
  r public.responses%rowtype;
  v_form jsonb;
  v_a uuid;
  v_b uuid;
begin
  select * into r from public.responses where id = p_response;
  delete from public.answers where response_id = p_response;
  select f.definition into v_form from public.forms f where f.id = r.form_id;
  select (array_agg(ti.item_id) filter (where ti.slot = 0))[1], (array_agg(ti.item_id) filter (where ti.slot = 1))[1]
  into v_a, v_b
  from public.task_items ti where ti.task_id = r.task_id;

  insert into public.answers (org_id, study_id, task_id, response_id, question_key, item_id, value_key, value_num, value_text)
  select r.org_id, r.study_id, r.task_id, r.id, q ->> 'key',
    case
      when v_form ->> 'layout' = 'single' then v_a
      -- A choice between the items names one by its slot: a is 0, b is 1, and on through a set.
      when q ->> 'type' in ('choice', 'rank', 'best_worst') and v.value #>> '{}' ~ '^[a-h]$' then
        (select ti.item_id from public.task_items ti where ti.task_id = r.task_id and ti.slot = ascii(v.value #>> '{}') - 97)
    end,
    case when q ->> 'type' in ('choice', 'multi') then v.value #>> '{}'
      -- A best-worst names two items: the first is the best, the second the worst.
      when q ->> 'type' = 'best_worst' then case v.n when 1 then 'best' else 'worst' end end,
    case when q ->> 'type' in ('scale', 'slider') then (v.value #>> '{}')::numeric
      -- A ranking names every item: each one's row keeps its place, 1 the best.
      when q ->> 'type' = 'rank' then v.n end,
    case when q ->> 'type' = 'text' then v.value #>> '{}' end
  from jsonb_array_elements(v_form -> 'questions') q
  cross join lateral (
    select x.e as value, x.n
    from jsonb_array_elements(case when q ->> 'type' in ('multi', 'rank', 'best_worst') and r.answers ? (q ->> 'key') then r.answers -> (q ->> 'key') else '[]' end)
      with ordinality as x(e, n)
    union all
    select r.answers -> (q ->> 'key'), 1 where q ->> 'type' not in ('multi', 'rank', 'best_worst') and r.answers ? (q ->> 'key')
  ) v;
end $$;

-- ── the results ──────────────────────────────────────────────────────────────────────────────────────────────────────

-- 0015's, with the counts per variant of a ranking and a best-worst, and a ranking's duels.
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
