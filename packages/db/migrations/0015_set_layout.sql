-- 0015 The `set` layout and `best_of_n` (D-043; task P2-02). A task may show three to eight items of one case: the
-- variants a study's `pairing.compare` names, each in the slot of its place in that list (a, b, c ...). The order on
-- screen is drawn per reviewer when a task is issued and kept (`assignments.presented`, the slots in the order shown).
-- An answer names an item by its slot, never by where it was shown; a set's pick is counted by the variant picked.
--
-- The functions below are 0006's, 0007's, 0012's and 0014's with that added. Core says the same in `forms/schema.ts`
-- (`size`, `ITEM_SLOTS`), `studies/spec.ts`, `studies/validate.ts` and `studies/tasks.ts`.

-- ── more than two items in a task ────────────────────────────────────────────────────────────────────────────────────

alter table public.tasks drop constraint if exists tasks_layout_check;
alter table public.tasks add constraint tasks_layout_check check (layout in ('single', 'pair', 'set'));
alter table public.task_items drop constraint if exists task_items_slot_check;
alter table public.task_items add constraint task_items_slot_check check (slot between 0 and 7);
-- One item, a pair either way round, or a set's slots in the order they were shown.
alter table public.assignments drop constraint if exists assignments_presented_check;
alter table public.assignments add constraint assignments_presented_check check (presented ~ '^(a|ab|ba|[a-h]{3,8})$');

-- ── the form and the spec ────────────────────────────────────────────────────────────────────────────────────────────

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
      'slider', 'best_of_n') then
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
  if p_spec ? 'pairing' and not (private.has_keys(v_pairing, array['compare', 'all_pairs'], array[]::text[])
      and (v_pairing ? 'compare') <> (v_pairing ? 'all_pairs')
      and (not v_pairing ? 'all_pairs' or v_pairing -> 'all_pairs' = 'true')
      and (not v_pairing ? 'compare' or (jsonb_typeof(v_pairing -> 'compare') = 'array' and jsonb_array_length(v_pairing -> 'compare') between 2 and 8
        and not exists (select 1 from jsonb_array_elements(v_pairing -> 'compare') v
          where jsonb_typeof(v) <> 'string' or length(v #>> '{}') not between 1 and 100)
        and (select count(distinct v) from jsonb_array_elements(v_pairing -> 'compare') v) = jsonb_array_length(v_pairing -> 'compare')))) then
    return 'pairing';
  end if;
  if p_spec ? 'audience' and (p_spec -> 'audience') <> '{"kind": "internal"}' then return 'audience'; end if;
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

-- A set shows as many variants as its form's size says: true when the spec's pairing names another number.
create or replace function private.set_pairing_mismatch(p_spec jsonb, p_form jsonb) returns boolean
language sql immutable set search_path = ''
as $$
  select p_form ->> 'layout' = 'set'
    and jsonb_array_length(p_spec -> 'pairing' -> 'compare') is distinct from (p_form ->> 'size')::integer
$$;

-- ── the tasks ────────────────────────────────────────────────────────────────────────────────────────────────────────

-- A study's tasks with their items in slot order, whatever the layout: `study_plan`'s for a single item and a pair,
-- and a set's here, as core's `planTasks`. A case gives one task of the items of the compared variants, in the order
-- `compare` lists them; a case without all of them is `missing_partner`, the rest is counted as for a pair.
create or replace function private.study_tasks(p_items uuid[], p_layout text, p_reference text, p_pairing jsonb, p_seed text)
returns table (reason text, seq integer, task_key text, items uuid[])
language sql stable set search_path = ''
as $$
  select p.reason, p.seq, p.task_key, case when p.reason is null then array_remove(array[p.item_a, p.item_b], null) end
  from private.study_plan(p_items, p_layout, p_reference, p_pairing, p_seed) p
  where p_layout <> 'set'
  union all
  select x.reason, x.seq, x.task_key, x.items from (
    with compared as (
      select v.variant, v.n from jsonb_array_elements_text(p_pairing -> 'compare') with ordinality as v(variant, n)
    ),
    src as (
      select i.id, i.external_id, i.case_key, i.variant,
        (p_reference is null or exists (
          select 1 from public.item_parts p where p.item_id = i.id and p.slot = 'input' and p.role = p_reference)) as has_ref
      from public.items i
      where i.id = any (p_items)
    ),
    left_out as (
      select s.id, case when s.case_key is null then 'no_case' else 'other_variant' end as reason
      from src s
      where s.case_key is null or s.variant is null or s.variant not in (select c.variant from compared c)
    ),
    meeting as (
      select s.*, c.n from src s join compared c on c.variant = s.variant where s.case_key is not null
    ),
    cases as (
      select c.case_key,
        case when max(c.n) > 1 then 'ambiguous' when count(*) < (select count(*) from compared) then 'missing_partner' end as reason
      from (select m.case_key, m.variant, count(*) as n from meeting m group by m.case_key, m.variant) c
      group by c.case_key
    ),
    candidates as (
      select array_agg(m.id order by m.n) as items, string_agg(m.external_id, E'\n' order by m.n) as task_key,
        (array_agg(m.external_id order by m.n))[1] as a_id, bool_and(m.has_ref) as has_ref
      from meeting m join cases c on c.case_key = m.case_key and c.reason is null
      group by m.case_key
    ),
    made as (
      select c.items, c.task_key,
        row_number() over (order by md5(p_seed || ':' || c.task_key) collate "C", c.task_key collate "C", c.a_id collate "C")::integer as seq
      from candidates c where c.has_ref
    )
    select null::text as reason, m.seq, m.task_key, m.items from made m
    union all select l.reason, null, null, null from left_out l
    union all select c.reason, null, null, null from cases c where c.reason is not null
    union all select 'no_reference', null, null, null from candidates c where not c.has_ref
  ) x
  where p_layout = 'set'
$$;

-- 0012's, with the tasks of any layout and the set's rule between the form and the pairing.
create or replace function public.console_study_validate(p_org uuid, p_spec jsonb, p_form jsonb) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_dataset uuid;
  v_slice uuid;
  v_frozen timestamptz;
  v_items uuid[];
  v_tasks integer;
  v_report jsonb;
  v_size integer;
  v_fields text[];
  v_planned uuid[];
begin
  if not private.is_member(p_org) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if private.form_problem(p_form) is not null or private.study_spec_problem(p_spec, p_form ->> 'layout') is not null
    or private.set_pairing_mismatch(p_spec, p_form) then
    raise exception 'not a study spec' using errcode = '22023';
  end if;
  select d.id into v_dataset from public.datasets d where d.org_id = p_org and d.slug = p_spec ->> 'dataset';
  if v_dataset is null then
    return jsonb_build_object('ok', false, 'problems', jsonb_build_array(jsonb_build_object('code', 'not_found', 'at', 'dataset')));
  end if;
  if jsonb_typeof(p_spec -> 'slice') = 'string' then
    select s.id, s.frozen_at into v_slice, v_frozen from public.slices s where s.dataset_id = v_dataset and s.name = p_spec ->> 'slice';
    if v_slice is null or v_frozen is null then
      return jsonb_build_object('ok', false, 'problems', jsonb_build_array(jsonb_build_object(
        'code', case when v_slice is null then 'not_found' else 'not_frozen' end, 'at', 'slice')));
    end if;
  end if;

  v_items := private.study_items(v_dataset, v_slice, case when v_slice is null then p_spec -> 'slice' end);
  select count(*) filter (where p.reason is null),
    jsonb_build_object(
      'no_case', count(*) filter (where p.reason = 'no_case'),
      'other_variant', count(*) filter (where p.reason = 'other_variant'),
      'missing_partner', count(*) filter (where p.reason = 'missing_partner'),
      'ambiguous', count(*) filter (where p.reason = 'ambiguous'),
      'no_reference', count(*) filter (where p.reason = 'no_reference')),
    -- Every task of a study has as many items, so their lists stack; flattened below.
    array_agg(p.items) filter (where p.reason is null)
  into v_tasks, v_report, v_planned
  from private.study_tasks(v_items, p_form ->> 'layout', p_form -> 'reference' ->> 'role', p_spec -> 'pairing', coalesce(p_spec ->> 'seed', '')) p;
  v_planned := array(select unnest(v_planned));
  v_size := (p_spec -> 'grouping' ->> 'size')::numeric::integer;
  v_fields := array(select jsonb_array_elements_text(p_form -> 'show' -> 'fields'));

  return jsonb_build_object(
    'ok', true,
    'items', cardinality(v_items),
    'tasks', v_tasks,
    'groups', case when v_size is null then null when v_tasks = 0 then 0 else ceil(v_tasks::numeric / v_size)::integer end,
    'report', v_report,
    'warnings', jsonb_build_object(
      'hidden_fields', (select coalesce(jsonb_agg(f.key order by f.key collate "C"), '[]') from public.dataset_fields f
        where f.dataset_id = v_dataset and f.visibility = 'hidden' and f.key = any (v_fields)),
      'unknown_fields', (select coalesce(jsonb_agg(u.key order by u.key collate "C"), '[]') from (
        select distinct k.key
        from unnest(v_fields || array(select jsonb_array_elements_text(coalesce(p_spec -> 'grouping' -> 'balance_by', '[]')))) k(key)
        where not exists (select 1 from public.dataset_fields f where f.dataset_id = v_dataset and f.key = k.key)) u),
      -- Variants of the planned tasks whose files come from different connections: the link's address could tell the
      -- sides apart (D-040).
      'mixed_sources', (
        select case when count(distinct x.sources) > 1 then coalesce(jsonb_agg(x.variant order by x.variant collate "C"), '[]') else '[]'::jsonb end
        from (
          select i.variant, array_agg(distinct p.connection_id order by p.connection_id) as sources
          from public.items i join public.item_parts p on p.item_id = i.id
          where i.id = any (v_planned) and i.variant is not null and p.slot = 'output' and p.connection_id is not null
          group by i.variant) x),
      'blind_paths', (select count(distinct p.item_id) from public.item_parts p
        where p.item_id = any (v_items) and p.storage_key is not null
          and exists (
            select 1 from (select distinct v.variant from public.items v where v.dataset_id = v_dataset and length(v.variant) >= 3) labels
            where strpos(lower(p.storage_key), lower(labels.variant)) > 0))));
end $$;

-- 0006's, with the set's rule between the form and the pairing.
create or replace function public.console_study_save(p_org uuid, p_id uuid, p_spec jsonb, p_form jsonb) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_dataset uuid;
  v_slice uuid;
  v_frozen timestamptz;
  v_hash text;
  v_form uuid;
  v_name text := p_spec ->> 'name';
  v_base text;
  v_slug text;
  v_id uuid;
  n integer := 1;
begin
  if not private.has_role(p_org, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if private.form_problem(p_form) is not null or private.study_spec_problem(p_spec, p_form ->> 'layout') is not null
    or private.set_pairing_mismatch(p_spec, p_form)
    or (p_spec -> 'form' ? 'preset' and p_spec -> 'form' -> 'preset' is distinct from p_form -> 'preset') then
    raise exception 'not a study spec' using errcode = '22023';
  end if;
  select d.id into v_dataset from public.datasets d where d.org_id = p_org and d.slug = p_spec ->> 'dataset';
  if v_dataset is null then
    raise exception 'no such dataset' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_spec -> 'slice') = 'string' then
    select s.id, s.frozen_at into v_slice, v_frozen from public.slices s where s.dataset_id = v_dataset and s.name = p_spec ->> 'slice';
    if v_slice is null then
      raise exception 'no such slice' using errcode = 'P0002';
    end if;
    if v_frozen is null then
      raise exception 'the slice is a draft' using errcode = '22023';
    end if;
  end if;

  v_hash := encode(sha256(convert_to(p_form::text, 'UTF8')), 'hex');
  insert into public.forms (org_id, preset, version, definition, definition_hash, created_by)
  values (p_org, p_form ->> 'preset', 1, p_form, v_hash, auth.uid())
  on conflict (org_id, definition_hash) do nothing;
  select f.id into v_form from public.forms f where f.org_id = p_org and f.definition_hash = v_hash;

  if p_id is null then
    v_base := private.slug_from(v_name, 'calisma');
    v_slug := v_base;
    while exists (select 1 from public.studies s where s.org_id = p_org and s.slug = v_slug) loop
      n := n + 1;
      v_slug := left(v_base, 60) || '-' || n;
    end loop;
    insert into public.studies (org_id, dataset_id, slice_id, form_id, slug, name, language, response_mode, responses_per_task,
      grouping, pairing, seed, spec, created_by)
    values (p_org, v_dataset, v_slice, v_form, v_slug, v_name, coalesce(p_spec ->> 'language', 'tr'),
      coalesce(p_spec ->> 'response_mode', 'independent'), coalesce((p_spec ->> 'responses_per_task')::numeric::integer, 1),
      p_spec -> 'grouping', p_spec -> 'pairing', coalesce(p_spec ->> 'seed', ''), p_spec, auth.uid())
    returning id into v_id;
    perform private.audit(p_org, 'study.created', v_id::text, jsonb_build_object('name', v_name, 'slug', v_slug));
    return v_id;
  end if;

  if exists (select 1 from public.studies s where s.id = p_id and s.org_id = p_org and s.status <> 'draft') then
    raise exception 'the study is published' using errcode = '55006';
  end if;
  update public.studies s set
    dataset_id = v_dataset, slice_id = v_slice, form_id = v_form, name = v_name,
    language = coalesce(p_spec ->> 'language', 'tr'),
    response_mode = coalesce(p_spec ->> 'response_mode', 'independent'),
    responses_per_task = coalesce((p_spec ->> 'responses_per_task')::numeric::integer, 1),
    grouping = p_spec -> 'grouping', pairing = p_spec -> 'pairing', seed = coalesce(p_spec ->> 'seed', ''),
    spec = p_spec, updated_at = now()
  where s.id = p_id and s.org_id = p_org
  returning s.id into v_id;
  if v_id is null then
    raise exception 'no such study' using errcode = 'P0002';
  end if;
  return v_id;
end $$;

-- 0006's, with a task's items written slot by slot, however many.
create or replace function public.console_study_publish(p_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  s public.studies%rowtype;
  v_form jsonb;
  v_slice uuid;
  v_name text;
  v_tasks integer;
  v_groups integer;
  n integer := 1;
begin
  select * into s from public.studies where id = p_id for update;
  if s.id is null or not private.has_role(s.org_id, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if s.status <> 'draft' then
    raise exception 'the study is published' using errcode = '55006';
  end if;
  select f.definition into v_form from public.forms f where f.id = s.form_id;

  v_slice := s.slice_id;
  if v_slice is null then
    v_name := s.slug;
    while exists (select 1 from public.slices x where x.dataset_id = s.dataset_id and x.name = v_name) loop
      n := n + 1;
      v_name := left(s.slug, 70) || '-' || n;
    end loop;
    v_slice := public.console_slice_save(s.dataset_id, null, v_name, s.spec -> 'slice');
    -- Refuses a definition that selects nothing (22023).
    perform public.console_slice_freeze(v_slice);
  end if;

  with plan as (
    select p.* from private.study_tasks(private.study_items(s.dataset_id, v_slice, null), v_form ->> 'layout',
      v_form -> 'reference' ->> 'role', s.pairing, s.seed) p
    where p.reason is null
  ),
  made as (
    insert into public.tasks (org_id, study_id, seq, layout)
    select s.org_id, s.id, p.seq, v_form ->> 'layout' from plan p
    returning id, seq
  ),
  slots as (
    insert into public.task_items (task_id, org_id, slot, item_id)
    -- Slot a is 0, b is 1, and on through a set's items in the order the planner gave them.
    select m.id, s.org_id, (x.n - 1)::smallint, x.item
    from made m join plan p on p.seq = m.seq cross join lateral unnest(p.items) with ordinality as x(item, n)
    returning 1
  )
  select count(*) into v_tasks from made;
  if v_tasks = 0 then
    raise exception 'the study has no task' using errcode = '22023';
  end if;

  if s.grouping is not null then
    v_groups := private.study_deal(s.id, s.org_id, (s.grouping ->> 'size')::numeric::integer, coalesce(s.grouping ->> 'seed', s.seed),
      array(select jsonb_array_elements_text(coalesce(s.grouping -> 'balance_by', '[]'))));
  end if;

  update public.studies set status = 'published', slice_id = v_slice, task_count = v_tasks, group_count = v_groups,
    published_at = now(), updated_at = now()
  where id = s.id;
  perform private.audit(s.org_id, 'study.published', s.id::text, jsonb_build_object('tasks', v_tasks, 'groups', v_groups));
  return jsonb_build_object('tasks', v_tasks, 'groups', v_groups);
end $$;

-- A planned task as the desk will show it (0012's `preview_task`, for any number of items): slots a, b, c ... in the
-- planner's order, the inputs and the reference of slot a's item.
create or replace function private.preview_items(p_seq integer, p_items uuid[], p_form jsonb) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'seq', p_seq,
    'layout', p_form ->> 'layout',
    'items', (select jsonb_agg(jsonb_build_object(
        'slot', chr(96 + x.n::integer), 'parts', private.desk_parts(x.item, 'output', null), 'fields', private.desk_fields(x.item, p_form)) order by x.n)
      from unnest(p_items) with ordinality as x(item, n)),
    'inputs', private.desk_parts(p_items[1], 'input', p_form -> 'show' -> 'inputs'),
    'reference', (select jsonb_strip_nulls(jsonb_build_object(
        'modality', p.modality, 'key', p.storage_key, 'source', p.connection_id, 'text', p.text_content, 'format', p.text_format, 'mime', p.mime, 'role', p.role))
      from public.item_parts p
      where p.item_id = p_items[1] and p.slot = 'input' and p.role = p_form -> 'reference' ->> 'role'
      order by p.position limit 1))
$$;

-- 0007's, with the tasks of any layout.
create or replace function public.console_study_preview(p_org uuid, p_spec jsonb, p_form jsonb, p_limit integer) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_dataset uuid;
  v_slice uuid;
  v_frozen timestamptz;
  v_items uuid[];
begin
  if not private.is_member(p_org) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if private.form_problem(p_form) is not null or private.study_spec_problem(p_spec, p_form ->> 'layout') is not null
    or private.set_pairing_mismatch(p_spec, p_form) then
    raise exception 'not a study spec' using errcode = '22023';
  end if;
  select d.id into v_dataset from public.datasets d where d.org_id = p_org and d.slug = p_spec ->> 'dataset';
  if v_dataset is null then
    return jsonb_build_object('ok', false, 'problems', jsonb_build_array(jsonb_build_object('code', 'not_found', 'at', 'dataset')));
  end if;
  if jsonb_typeof(p_spec -> 'slice') = 'string' then
    select s.id, s.frozen_at into v_slice, v_frozen from public.slices s where s.dataset_id = v_dataset and s.name = p_spec ->> 'slice';
    if v_slice is null or v_frozen is null then
      return jsonb_build_object('ok', false, 'problems', jsonb_build_array(jsonb_build_object(
        'code', case when v_slice is null then 'not_found' else 'not_frozen' end, 'at', 'slice')));
    end if;
  end if;
  v_items := private.study_items(v_dataset, v_slice, case when v_slice is null then p_spec -> 'slice' end);
  return jsonb_build_object('ok', true, 'tasks', coalesce((
    select jsonb_agg(private.preview_items(p.seq, p.items, p_form) order by p.seq)
    from (
      select x.seq, x.items
      from private.study_tasks(v_items, p_form ->> 'layout', p_form -> 'reference' ->> 'role', p_spec -> 'pairing', coalesce(p_spec ->> 'seed', '')) x
      where x.reason is null
      order by x.seq
      limit least(greatest(coalesce(p_limit, 5), 1), 20)
    ) p), '[]'));
end $$;

-- ── the desk ─────────────────────────────────────────────────────────────────────────────────────────────────────────

-- The order a task's items are shown in to one reviewer, at random: one item, a pair either way round, or a set's
-- slots shuffled.
create or replace function private.shown_order(p_layout text, p_size integer) returns text
language sql volatile set search_path = ''
as $$
  select case
    when p_layout = 'single' then 'a'
    when p_layout = 'pair' then case when random() < 0.5 then 'ab' else 'ba' end
    else (select string_agg(chr(96 + g), '' order by random()) from generate_series(1, p_size) g)
  end
$$;

-- 0007's, drawing the order of however many items the task has.
create or replace function private.issue(p_study public.studies, p_tasks uuid[]) returns void
language sql volatile set search_path = ''
as $$
  insert into public.assignments (org_id, study_id, task_id, user_id, presented)
  select p_study.org_id, p_study.id, t.id, auth.uid(),
    private.shown_order(t.layout, (select count(*)::integer from public.task_items ti where ti.task_id = t.id))
  from public.tasks t where t.study_id = p_study.id and t.id = any (p_tasks)
  on conflict (task_id, user_id) do nothing
$$;

-- 0012's, naming every slot by its letter.
create or replace function private.desk_task(p_task uuid, p_form jsonb, p_shared boolean) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'task', t.id,
    'seq', t.seq,
    'position', (select g.position from public.group_tasks g where g.task_id = t.id),
    'layout', t.layout,
    'presented', a.presented,
    'items', (select jsonb_agg(jsonb_build_object(
        'slot', chr(97 + ti.slot),
        'parts', private.desk_parts(ti.item_id, 'output', null),
        'fields', private.desk_fields(ti.item_id, p_form)) order by ti.slot)
      from public.task_items ti where ti.task_id = t.id),
    'inputs', private.desk_parts(slot_a.item_id, 'input', p_form -> 'show' -> 'inputs'),
    'reference', (select jsonb_strip_nulls(jsonb_build_object(
        'modality', p.modality, 'key', p.storage_key, 'source', p.connection_id, 'text', p.text_content, 'format', p.text_format, 'mime', p.mime, 'role', p.role))
      from public.item_parts p
      where p.item_id = slot_a.item_id and p.slot = 'input' and p.role = p_form -> 'reference' ->> 'role'
      order by p.position limit 1),
    'answers', case when p_shared then live.answers else mine.answers end,
    'decided_by_me', case when p_shared then live.user_id = auth.uid() end)
  from public.tasks t
  join public.task_items slot_a on slot_a.task_id = t.id and slot_a.slot = 0
  left join public.assignments a on a.task_id = t.id and a.user_id = auth.uid()
  left join public.responses mine on mine.task_id = t.id and mine.user_id = auth.uid() and not p_shared
  left join public.responses live on live.task_id = t.id and live.shared and p_shared
  where t.id = p_task
$$;

-- 0014's, with a choice among a set's items written against the item picked.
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
      when q ->> 'type' = 'choice' and v.value #>> '{}' ~ '^[a-h]$' then
        (select ti.item_id from public.task_items ti where ti.task_id = r.task_id and ti.slot = ascii(v.value #>> '{}') - 97)
    end,
    case when q ->> 'type' in ('choice', 'multi') then v.value #>> '{}' end,
    case when q ->> 'type' in ('scale', 'slider') then (v.value #>> '{}')::numeric end,
    case when q ->> 'type' = 'text' then v.value #>> '{}' end
  from jsonb_array_elements(v_form -> 'questions') q
  cross join lateral (
    select e as value from jsonb_array_elements(case when q ->> 'type' = 'multi' and r.answers ? (q ->> 'key') then r.answers -> (q ->> 'key') else '[]' end) e
    union all
    select r.answers -> (q ->> 'key') where q ->> 'type' <> 'multi' and r.answers ? (q ->> 'key')
  ) v;
end $$;

-- ── the results ──────────────────────────────────────────────────────────────────────────────────────────────────────

-- 0014's: a set's pick is a share per variant picked, and a set, like a pair, is not broken down by variant.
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
      when 'win_rate' then v_form ->> 'layout' = 'pair' and v_type = 'choice'
        and exists (select 1 from jsonb_array_elements(v_question -> 'options') o where o ->> 'key' = 'a')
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

-- ── grants ───────────────────────────────────────────────────────────────────────────────────────────────────────────

revoke execute on function private.set_pairing_mismatch(jsonb, jsonb), private.study_tasks(uuid[], text, text, jsonb, text),
  private.preview_items(integer, uuid[], jsonb), private.shown_order(text, integer)
from public, anon, authenticated;
