-- 0011 Migration of the old Review Desk (docs/engineering/porting.md, "Data mapping"; docs/engineering/cutover.md;
-- task P1A-14). The operator's tool (tools/migrate-review-desk) turns the old exports into one plan per study and calls
-- these with the service role key from their own terminal; no browser can reach them.
--
-- A migrated study is written whole, in one transaction: its form, a frozen slice of its items, its tasks in the
-- plan's order, the old groups as they were, and every old decision as a response of the reviewer who made it, at the
-- time it was made, checked against the form like an answer from the desk. Then it is closed: the old work is history,
-- not a study to take. The answers' time on task is unknown and stored as 0; `client` says where a response came from,
-- so timing medians can leave them out.

-- ── writing a study from a plan ──────────────────────────────────────────────────────────────────────────────────────

-- p_plan: {slug, name, language, form, mode, responses_per_task, items: [external id], groups: [{number, items}] | null,
--          responses: [{item, email, answers, created_at, updated_at}]}
create or replace function public.ops_migrate_study(p_org uuid, p_dataset uuid, p_plan jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  d public.datasets;
  v_form jsonb := p_plan -> 'form';
  v_form_id uuid;
  v_slice uuid;
  v_study uuid;
  v_mode text := p_plan ->> 'mode';
  v_items text[];
  v_ids uuid[];
  v_missing integer;
  v_first timestamptz;
  v_group jsonb;
  v_position integer;
  v_response jsonb;
  v_task uuid;
  v_item uuid;
  v_user uuid;
  v_check jsonb;
  v_assignment uuid;
  v_id uuid;
  v_count integer := 0;
begin
  select * into d from public.datasets where id = p_dataset and org_id = p_org;
  if d.id is null then
    raise exception 'no such dataset' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_plan) <> 'object' or jsonb_typeof(p_plan -> 'items') <> 'array' or jsonb_typeof(p_plan -> 'responses') <> 'array'
    or v_mode is null or v_mode not in ('independent', 'shared')
    or private.form_problem(v_form) is not null or v_form ->> 'layout' <> 'single' then
    raise exception 'not a migration plan' using errcode = '22023';
  end if;

  v_items := array(select jsonb_array_elements_text(p_plan -> 'items'));
  if cardinality(v_items) = 0 or cardinality(v_items) > 10000 or cardinality(v_items) <> (select count(distinct x) from unnest(v_items) x) then
    raise exception 'one to ten thousand distinct items' using errcode = '22023';
  end if;
  v_ids := array(select i.id from unnest(v_items) with ordinality as x(external_id, n)
                 join public.items i on i.dataset_id = d.id and i.external_id = x.external_id order by x.n);
  v_missing := cardinality(v_items) - cardinality(v_ids);
  if v_missing > 0 then
    raise exception '% items of the plan are not in the dataset', v_missing using errcode = 'P0002';
  end if;

  -- The form, once per definition, as publishing writes it.
  insert into public.forms (org_id, preset, version, definition, definition_hash)
  values (p_org, v_form ->> 'preset', 1, v_form, encode(sha256(convert_to(v_form::text, 'UTF8')), 'hex'))
  on conflict (org_id, definition_hash) do nothing;
  select f.id into v_form_id from public.forms f where f.org_id = p_org and f.definition_hash = encode(sha256(convert_to(v_form::text, 'UTF8')), 'hex');

  -- A frozen slice of exactly these items, named after the study.
  insert into public.slices (org_id, dataset_id, name, definition, item_count, frozen_at)
  values (p_org, d.id, left(p_plan ->> 'name', 80), jsonb_build_object('ids', to_jsonb(v_items)), cardinality(v_ids), now())
  returning id into v_slice;
  insert into public.slice_items (slice_id, item_id, org_id, position)
  select v_slice, x.id, p_org, x.n from unnest(v_ids) with ordinality as x(id, n);

  insert into public.studies (org_id, dataset_id, form_id, slug, name, language, response_mode, responses_per_task, grouping, seed, spec)
  values (p_org, d.id, v_form_id, p_plan ->> 'slug', p_plan ->> 'name', coalesce(p_plan ->> 'language', 'tr'), v_mode,
          (p_plan ->> 'responses_per_task')::integer,
          case when jsonb_typeof(p_plan -> 'groups') = 'array' then jsonb_build_object('migrated', true) end, 'review-desk',
          jsonb_build_object('name', p_plan ->> 'name', 'dataset', d.slug, 'slice', left(p_plan ->> 'name', 80),
                             'form', jsonb_build_object('preset', v_form ->> 'preset'), 'response_mode', v_mode,
                             'responses_per_task', (p_plan ->> 'responses_per_task')::integer, 'migrated', 'review-desk'))
  returning id into v_study;

  insert into public.tasks (org_id, study_id, seq, layout)
  select p_org, v_study, x.n, 'single' from unnest(v_ids) with ordinality as x(id, n);
  insert into public.task_items (task_id, org_id, slot, item_id)
  select t.id, p_org, 0, x.id from unnest(v_ids) with ordinality as x(id, n) join public.tasks t on t.study_id = v_study and t.seq = x.n;

  -- The old groups, as they were dealt.
  if jsonb_typeof(p_plan -> 'groups') = 'array' then
    for v_group in select * from jsonb_array_elements(p_plan -> 'groups') loop
      insert into public.groups (study_id, org_id, number, size)
      values (v_study, p_org, (v_group ->> 'number')::integer, jsonb_array_length(v_group -> 'items'));
      insert into public.group_tasks (study_id, org_id, number, position, task_id)
      select v_study, p_org, (v_group ->> 'number')::integer, x.n, t.id
      from jsonb_array_elements_text(v_group -> 'items') with ordinality as x(external_id, n)
      join public.items i on i.dataset_id = d.id and i.external_id = x.external_id
      join public.task_items ti on ti.item_id = i.id
      join public.tasks t on t.id = ti.task_id and t.study_id = v_study;
      get diagnostics v_position = row_count;
      if v_position <> jsonb_array_length(v_group -> 'items') then
        raise exception 'group % names an item outside the plan', v_group ->> 'number' using errcode = '22023';
      end if;
    end loop;
  end if;

  select least(coalesce(min((r ->> 'created_at')::timestamptz), now()), now()) into v_first from jsonb_array_elements(p_plan -> 'responses') r;
  update public.studies
  set status = 'published', published_at = v_first, slice_id = v_slice, task_count = cardinality(v_ids),
      group_count = (select nullif(count(*), 0) from public.groups g where g.study_id = v_study)
  where id = v_study;

  for v_response in select * from jsonb_array_elements(p_plan -> 'responses') loop
    select t.id, ti.item_id into v_task, v_item from public.items i join public.task_items ti on ti.item_id = i.id
      join public.tasks t on t.id = ti.task_id and t.study_id = v_study
      where i.dataset_id = d.id and i.external_id = v_response ->> 'item';
    if v_task is null then
      raise exception 'a response names an item outside the plan' using errcode = '22023';
    end if;
    select m.user_id into v_user from public.org_members m join auth.users u on u.id = m.user_id
      where m.org_id = p_org and lower(u.email) = lower(btrim(v_response ->> 'email'));
    if v_user is null then
      raise exception 'a reviewer of the plan is not a member of the organization' using errcode = 'P0002';
    end if;
    v_check := private.answers_check(v_form, v_response -> 'answers');
    if v_check ? 'problem' then
      raise exception 'answers: %', v_check ->> 'problem' using errcode = '22023';
    end if;
    insert into public.assignments (org_id, study_id, task_id, user_id, presented, issued_at, status, answered_at)
    values (p_org, v_study, v_task, v_user, 'a', (v_response ->> 'created_at')::timestamptz, 'answered', (v_response ->> 'updated_at')::timestamptz)
    returning id into v_assignment;
    insert into public.responses (org_id, study_id, task_id, user_id, assignment_id, form_id, shared, answers, duration_ms, client, created_at, updated_at)
    values (p_org, v_study, v_task, v_user, v_assignment, v_form_id, v_mode = 'shared', v_check -> 'answers', 0,
            '{"migrated": "review-desk"}', (v_response ->> 'created_at')::timestamptz, (v_response ->> 'updated_at')::timestamptz)
    returning id into v_id;
    perform private.write_answers(v_id);
    if v_mode = 'shared' then
      insert into public.response_history (org_id, study_id, task_id, response_id, user_id, answers, at)
      values (p_org, v_study, v_task, v_id, v_user, v_check -> 'answers', (v_response ->> 'updated_at')::timestamptz);
    end if;
    v_count := v_count + 1;
  end loop;

  update public.studies set status = 'closed', closed_at = now() where id = v_study;
  perform private.audit(p_org, 'study.migrated', v_study::text, jsonb_build_object('slug', p_plan ->> 'slug', 'responses', v_count));
  return jsonb_build_object('study', v_study, 'tasks', cardinality(v_ids),
    'groups', (select count(*) from public.groups g where g.study_id = v_study), 'responses', v_count);
end $$;

-- What a study holds, counted for the migration's report: tasks, groups and the items in them, responses, and per
-- question how many answers gave each option, label or value (texts as one count).
create or replace function public.ops_migrate_counts(p_study uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'tasks', (select count(*) from public.tasks t where t.study_id = p_study),
    'groups', (select count(*) from public.groups g where g.study_id = p_study),
    'grouped', (select count(*) from public.group_tasks gt where gt.study_id = p_study),
    'responses', (select count(*) from public.responses r where r.study_id = p_study),
    'answers', coalesce((
      select jsonb_object_agg(q.question_key, q.values)
      from (
        select a.question_key, jsonb_object_agg(a.value, a.n) as values
        from (
          select question_key, coalesce(value_key, value_num::text, 'text') as value, count(*) as n
          from public.answers where study_id = p_study group by 1, 2
        ) a group by a.question_key
      ) q), '{}'::jsonb))
$$;

revoke execute on function public.ops_migrate_study(uuid, uuid, jsonb), public.ops_migrate_counts(uuid) from public, anon, authenticated;
grant execute on function public.ops_migrate_study(uuid, uuid, jsonb), public.ops_migrate_counts(uuid) to service_role;
