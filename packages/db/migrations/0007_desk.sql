-- Hakemli 0007: the desk. Who takes which tasks, in which side order, what they answered and how long it took
-- (docs/product/studies.md, "Response mode" and "Groups"; docs/architecture/data-model.md).
--
-- - An assignment is a task issued to a person, with the side order the database chose for them at random.
-- - A response is one person's answers to one task (independent mode), or the one live decision on a task that any
--   taker may change (shared mode, every write kept in `response_history`). Answers are checked against the study's
--   form by `private.answers_check`, the rules of core's `validateAnswers`; a test feeds both the same answers.
-- - `answers` holds one row per answered question (one per label of a multi), the shape the insight query reads.
-- - Time on task is measured here: from the later of the assignment and the person's previous answer in the study.
-- - The desk never receives a variant, a case, an item's id or a hidden field (AGENTS.md, rule 5): `desk_queue` sends
--   slots, parts and the fields the form shows that the dataset has marked shown.
--
-- Rules followed (docs/engineering/database.md): idempotent; every tenant table has org_id and RLS; clients read,
-- functions write; definer functions check authorization first and have an empty search_path; explicit grants.

-- ── tables ───────────────────────────────────────────────────────────────────────────────────────────────────────────

-- A task names its study by id and study, so an assignment's task is always one of its study's.
create unique index if not exists tasks_id_study_idx on public.tasks (id, study_id);

create table if not exists public.assignments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  study_id uuid not null,
  task_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- The slots as shown, left to right: a single item, a then b, or b then a. Chosen by the database at random.
  presented text not null check (presented in ('a', 'ab', 'ba')),
  issued_at timestamptz not null default now(),
  status text not null default 'issued' check (status in ('issued', 'answered')),
  answered_at timestamptz,
  unique (task_id, user_id),
  unique (id, org_id),
  check ((status = 'answered') = (answered_at is not null)),
  foreign key (study_id, org_id) references public.studies (id, org_id) on delete cascade,
  foreign key (task_id, study_id) references public.tasks (id, study_id) on delete cascade
);
create index if not exists assignments_user_idx on public.assignments (study_id, user_id, status);

create table if not exists public.responses (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  study_id uuid not null,
  task_id uuid not null,
  -- The author: the reviewer in independent mode, whoever decided last in shared mode.
  user_id uuid not null references auth.users (id) on delete cascade,
  assignment_id uuid not null,
  form_id uuid not null,
  -- Shared mode: one live response per task (the partial index below).
  shared boolean not null,
  -- As checked and tidied by `private.answers_check`.
  answers jsonb not null check (jsonb_typeof(answers) = 'object'),
  duration_ms integer not null check (duration_ms >= 0),
  -- What the browser reported (playback and the like): never trusted, at most 4 KB.
  client jsonb not null default '{}' check (jsonb_typeof(client) = 'object' and length(client::text) <= 4096),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, org_id),
  foreign key (study_id, org_id) references public.studies (id, org_id) on delete cascade,
  foreign key (task_id, study_id) references public.tasks (id, study_id) on delete cascade,
  foreign key (assignment_id, org_id) references public.assignments (id, org_id) on delete cascade,
  foreign key (form_id, org_id) references public.forms (id, org_id) on delete no action deferrable initially deferred
);
create unique index if not exists responses_one_per_reviewer on public.responses (task_id, user_id);
create unique index if not exists responses_one_live on public.responses (task_id) where shared;
create index if not exists responses_study_idx on public.responses (study_id, user_id);

-- Shared mode: every decision and every withdrawal, in order. Kept when the live decision is withdrawn for good.
create table if not exists public.response_history (
  id bigint generated always as identity primary key,
  org_id uuid not null,
  study_id uuid not null,
  task_id uuid not null,
  response_id uuid references public.responses (id) on delete set null,
  user_id uuid references auth.users (id) on delete set null,
  -- Null: the decision was withdrawn.
  answers jsonb check (answers is null or jsonb_typeof(answers) = 'object'),
  at timestamptz not null default now(),
  foreign key (task_id, org_id) references public.tasks (id, org_id) on delete cascade
);
create index if not exists response_history_task_idx on public.response_history (task_id, id);

create table if not exists public.answers (
  id bigint generated always as identity primary key,
  org_id uuid not null,
  study_id uuid not null,
  task_id uuid not null,
  response_id uuid not null,
  question_key text not null check (question_key ~ '^[a-z][a-z0-9_]*$' and length(question_key) <= 40),
  -- The item the answer is about: the item of a single task; in a pair, the chosen slot's item, else none.
  item_id uuid,
  value_key text,
  value_num numeric,
  value_text text,
  check (num_nonnulls(value_key, value_num, value_text) = 1),
  foreign key (response_id, org_id) references public.responses (id, org_id) on delete cascade,
  foreign key (study_id, org_id) references public.studies (id, org_id) on delete cascade,
  foreign key (item_id, org_id) references public.items (id, org_id) on delete no action deferrable initially deferred
);
create index if not exists answers_study_question_idx on public.answers (study_id, question_key);
create index if not exists answers_response_idx on public.answers (response_id);

alter table public.assignments enable row level security;
alter table public.responses enable row level security;
alter table public.response_history enable row level security;
alter table public.answers enable row level security;

-- Members read their organization's rows, as they read its results. The desk functions never hand one reviewer
-- another's answers in independent mode.
drop policy if exists assignments_read on public.assignments;
create policy assignments_read on public.assignments for select to authenticated using (private.is_member(org_id));
drop policy if exists responses_read on public.responses;
create policy responses_read on public.responses for select to authenticated using (private.is_member(org_id));
drop policy if exists response_history_read on public.response_history;
create policy response_history_read on public.response_history for select to authenticated using (private.is_member(org_id));
drop policy if exists answers_read on public.answers;
create policy answers_read on public.answers for select to authenticated using (private.is_member(org_id));

-- The history is written once; only a cascade removes it. The one change allowed is a key's own: when the response
-- it was written to is withdrawn for good, or its author's account is removed, that reference becomes null.
create or replace function private.history_is_fixed() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if (new.id, new.org_id, new.study_id, new.task_id, new.answers, new.at)
      is distinct from (old.id, old.org_id, old.study_id, old.task_id, old.answers, old.at)
    or (new.response_id is not null and new.response_id is distinct from old.response_id)
    or (new.user_id is not null and new.user_id is distinct from old.user_id) then
    raise exception 'response_history rows do not change' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists response_history_fixed on public.response_history;
create trigger response_history_fixed before update on public.response_history
  for each row execute function private.history_is_fixed();

-- ── helpers ──────────────────────────────────────────────────────────────────────────────────────────────────────────

-- A response's answers, checked against its form by core's `validateAnswers` rules: {"answers": tidied} or
-- {"problem": code}. Free tags are tidied as `normalizeTag` does (trimmed, single spaces, lower case, at most 60).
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
    elsif v_type = 'scale' then
      if not private.is_json_int(v, -1e9, 1e9) then return jsonb_build_object('problem', 'wrong_type'); end if;
      if (v #>> '{}')::numeric not between (q ->> 'min')::numeric and (q ->> 'max')::numeric then
        return jsonb_build_object('problem', 'out_of_range');
      end if;
      v_clean := v_clean || jsonb_build_object(v_key, (v #>> '{}')::numeric);
    elsif v_type = 'text' then
      if jsonb_typeof(v) <> 'string' then return jsonb_build_object('problem', 'wrong_type'); end if;
      if length(v #>> '{}') > (q ->> 'maxLength')::integer then return jsonb_build_object('problem', 'too_long'); end if;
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

-- Writes a response's answers as rows: one per answered question, one per label of a multi. The item is the task's
-- item in a single layout and the chosen slot's item in a pair; none for anything else in a pair.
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
      when q ->> 'type' = 'choice' and v.value #>> '{}' = 'a' then v_a
      when q ->> 'type' = 'choice' and v.value #>> '{}' = 'b' then v_b
    end,
    case when q ->> 'type' in ('choice', 'multi') then v.value #>> '{}' end,
    case when q ->> 'type' = 'scale' then (v.value #>> '{}')::numeric end,
    case when q ->> 'type' = 'text' then v.value #>> '{}' end
  from jsonb_array_elements(v_form -> 'questions') q
  cross join lateral (
    select e as value from jsonb_array_elements(case when q ->> 'type' = 'multi' and r.answers ? (q ->> 'key') then r.answers -> (q ->> 'key') else '[]' end) e
    union all
    select r.answers -> (q ->> 'key') where q ->> 'type' <> 'multi' and r.answers ? (q ->> 'key')
  ) v;
end $$;

-- The study, if the caller may take it: a member of its organization (the only audience until Phase 1b) and the
-- study out of draft. Null otherwise.
create or replace function private.desk_study(p_study uuid) returns public.studies
language sql stable set search_path = ''
as $$
  select s.* from public.studies s
  where s.id = p_study and s.status <> 'draft' and s.audience = '{"kind": "internal"}' and private.is_member(s.org_id)
$$;

-- A side order for a new assignment, at random.
create or replace function private.side_order(p_layout text) returns text
language sql volatile set search_path = ''
as $$ select case when p_layout = 'single' then 'a' when random() < 0.5 then 'ab' else 'ba' end $$;

-- Issue the caller an assignment for each of these tasks they do not have yet.
create or replace function private.issue(p_study public.studies, p_tasks uuid[]) returns void
language sql volatile set search_path = ''
as $$
  insert into public.assignments (org_id, study_id, task_id, user_id, presented)
  select p_study.org_id, p_study.id, t.id, auth.uid(), private.side_order(t.layout)
  from public.tasks t where t.study_id = p_study.id and t.id = any (p_tasks)
  on conflict (task_id, user_id) do nothing
$$;

-- In independent mode, the people who hold a group: those with an assignment for one of its tasks.
create or replace function private.group_holders(p_study uuid, p_number integer) returns bigint
language sql stable set search_path = ''
as $$
  select count(distinct a.user_id) from public.assignments a
  join public.group_tasks g on g.task_id = a.task_id
  where g.study_id = p_study and g.number = p_number
$$;

-- What the desk may show of an item: its output parts, and its input parts the form shows (`show.inputs`). The
-- reference part goes separately. Parts as `{modality, key | text, format, mime, role}`, in their order.
create or replace function private.desk_parts(p_item uuid, p_slot text, p_inputs jsonb) returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'modality', p.modality, 'key', p.storage_key, 'text', p.text_content, 'format', p.text_format, 'mime', p.mime, 'role', p.role))
    order by p.position), '[]')
  from public.item_parts p
  where p.item_id = p_item and p.slot = p_slot
    and (p_slot = 'output' or p_inputs = '"all"' or (jsonb_typeof(p_inputs) = 'array' and p_inputs ? p.role))
$$;

-- The fields the desk may show of an item: those the form names that the dataset has marked shown.
create or replace function private.desk_fields(p_item uuid, p_form jsonb) returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_object_agg(f.key, i.fields -> f.key), '{}')
  from public.items i
  join public.dataset_fields f on f.dataset_id = i.dataset_id and f.visibility = 'shown'
  where i.id = p_item and i.fields ? f.key
    and f.key in (select jsonb_array_elements_text(p_form -> 'show' -> 'fields'))
$$;

-- One task as the desk receives it, for the caller: its slots and their parts and fields, the inputs and the
-- reference (of the item in slot a), the side order of the caller's assignment, and the answers the caller may see:
-- their own in independent mode, the live decision in shared mode.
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
        'slot', case ti.slot when 0 then 'a' else 'b' end,
        'parts', private.desk_parts(ti.item_id, 'output', null),
        'fields', private.desk_fields(ti.item_id, p_form)) order by ti.slot)
      from public.task_items ti where ti.task_id = t.id),
    'inputs', private.desk_parts(slot_a.item_id, 'input', p_form -> 'show' -> 'inputs'),
    'reference', (select jsonb_strip_nulls(jsonb_build_object(
        'modality', p.modality, 'key', p.storage_key, 'text', p.text_content, 'format', p.text_format, 'mime', p.mime, 'role', p.role))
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

-- ── functions the desk calls ─────────────────────────────────────────────────────────────────────────────────────────

-- The board of a study: its groups, how far each is, who holds what, and where the caller left off. Any taker.
-- A group's `cells` are its positions in order: null while undecided, else the answer to the form's first question
-- (true when that one was left out). Independent mode: the caller's own answers, never anyone else's. Shared mode: the
-- live decisions, which every holder sees. `fields` are the labels of the fields the desk shows.
create or replace function public.desk_board(p_study uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  s public.studies%rowtype;
  v_shared boolean;
  v_form jsonb;
  v_first text;
begin
  s := private.desk_study(p_study);
  if s.id is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  v_shared := s.response_mode = 'shared';
  select f.definition into v_form from public.forms f where f.id = s.form_id;
  v_first := v_form -> 'questions' -> 0 ->> 'key';
  return jsonb_build_object(
    'study', jsonb_build_object('id', s.id, 'slug', s.slug, 'name', s.name, 'status', s.status, 'layout', v_form ->> 'layout',
      'response_mode', s.response_mode, 'responses_per_task', s.responses_per_task, 'tasks', s.task_count,
      'grouped', s.grouping is not null),
    'form', v_form,
    'fields', (select coalesce(jsonb_agg(jsonb_build_object('key', f.key, 'label', coalesce(f.label, f.key)) order by k.n), '[]')
      from jsonb_array_elements_text(v_form -> 'show' -> 'fields') with ordinality as k(key, n)
      join public.dataset_fields f on f.dataset_id = s.dataset_id and f.key = k.key and f.visibility = 'shown'),
    'mine', jsonb_build_object(
      'done', (select count(*) from public.assignments a where a.study_id = s.id and a.user_id = auth.uid() and a.status = 'answered'),
      'issued', (select count(*) from public.assignments a where a.study_id = s.id and a.user_id = auth.uid())),
    'decided', case when v_shared then (select count(*) from public.responses r where r.study_id = s.id and r.shared) end,
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
          'number', g.number,
          'size', g.size,
          'mine', (select count(*) from public.group_tasks gt join public.assignments a on a.task_id = gt.task_id and a.user_id = auth.uid()
            where gt.study_id = s.id and gt.number = g.number) > 0,
          'done_by_me', (select count(*) from public.group_tasks gt join public.assignments a on a.task_id = gt.task_id
            and a.user_id = auth.uid() and a.status = 'answered' where gt.study_id = s.id and gt.number = g.number),
          'decided', case when v_shared then (select count(*) from public.group_tasks gt join public.responses r on r.task_id = gt.task_id and r.shared
            where gt.study_id = s.id and gt.number = g.number) end,
          'cells', (select coalesce(jsonb_agg((
              select coalesce(r.answers -> v_first, 'true') from public.responses r
              where r.task_id = gt.task_id and (case when v_shared then r.shared else r.user_id = auth.uid() end))
            order by gt.position), '[]')
            from public.group_tasks gt where gt.study_id = s.id and gt.number = g.number),
          'my_last_at', (select max(a.answered_at) from public.group_tasks gt join public.assignments a on a.task_id = gt.task_id
            and a.user_id = auth.uid() where gt.study_id = s.id and gt.number = g.number),
          'holders', case
            when v_shared then case when g.claimed_by is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object(
              'email', (select lower(u.email) from auth.users u where u.id = g.claimed_by), 'me', g.claimed_by = auth.uid(),
              'since', g.claimed_at)) end
            else (select coalesce(jsonb_agg(jsonb_build_object('email', lower(u.email), 'me', h.user_id = auth.uid(), 'done', h.done)
                order by h.first_at, lower(u.email)), '[]')
              from (select a.user_id, count(*) filter (where a.status = 'answered') as done, min(a.issued_at) as first_at
                from public.assignments a join public.group_tasks gt on gt.task_id = a.task_id
                where gt.study_id = s.id and gt.number = g.number group by a.user_id) h
              join auth.users u on u.id = h.user_id)
          end)
        order by g.number)
      from public.groups g where g.study_id = s.id), '[]'));
end $$;

-- Take a group of a published study, or continue the caller's: the given one, or (null) the caller's unfinished
-- group, else the first free one. Shared mode: one holder per group, one group per holder. Independent mode: as many
-- holders as responses per task. The caller is issued every task of the group. Returns the group's number, or null
-- when none is free. 22023: the study has no groups; 55006: not published, or the group is not free.
create or replace function public.desk_claim(p_study uuid, p_group integer default null) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  s public.studies%rowtype;
  v_mine integer;
  v_number integer;
  g public.groups%rowtype;
begin
  s := private.desk_study(p_study);
  if s.id is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if s.grouping is null then
    raise exception 'the study has no groups' using errcode = '22023';
  end if;
  if s.status <> 'published' then
    raise exception 'the study is not open' using errcode = '55006';
  end if;

  if s.response_mode = 'shared' then
    select x.number into v_mine from public.groups x where x.study_id = s.id and x.claimed_by = auth.uid();
    if p_group is null and v_mine is not null then
      return v_mine;
    end if;
    if p_group is null then
      -- The first group nobody holds and not every task of which is decided; one a concurrent claim holds is skipped.
      for v_number in select x.number from public.groups x where x.study_id = s.id and x.claimed_by is null order by x.number loop
        select * into g from public.groups x where x.study_id = s.id and x.number = v_number for update skip locked;
        if g.number is not null and g.claimed_by is null and exists (
            select 1 from public.group_tasks gt where gt.study_id = s.id and gt.number = v_number
              and not exists (select 1 from public.responses r where r.task_id = gt.task_id and r.shared)) then
          exit;
        end if;
        g := null;
      end loop;
      if g.number is null then
        return null;
      end if;
    else
      select * into g from public.groups x where x.study_id = s.id and x.number = p_group for update;
      if g.number is null then
        raise exception 'no such group' using errcode = 'P0002';
      end if;
      if g.claimed_by = auth.uid() then
        return g.number;
      end if;
      if g.claimed_by is not null or v_mine is not null then
        raise exception 'the group is taken, or the caller holds another' using errcode = '55006';
      end if;
    end if;
    update public.groups set claimed_by = auth.uid(), claimed_at = now() where study_id = s.id and number = g.number;
  else
    if p_group is null then
      -- The caller's unfinished group first.
      select gt.number into v_mine from public.group_tasks gt
      join public.assignments a on a.task_id = gt.task_id and a.user_id = auth.uid() and a.status = 'issued'
      where gt.study_id = s.id order by gt.number limit 1;
      if v_mine is not null then
        return v_mine;
      end if;
      for v_number in select x.number from public.groups x where x.study_id = s.id order by x.number loop
        select * into g from public.groups x where x.study_id = s.id and x.number = v_number for update skip locked;
        -- Counted after the lock, so two claims never let in more holders than responses per task.
        if g.number is not null
          and not exists (select 1 from public.group_tasks gt join public.assignments a on a.task_id = gt.task_id and a.user_id = auth.uid()
            where gt.study_id = s.id and gt.number = v_number)
          and private.group_holders(s.id, v_number) < s.responses_per_task then
          exit;
        end if;
        g := null;
      end loop;
      if g.number is null then
        return null;
      end if;
    else
      select * into g from public.groups x where x.study_id = s.id and x.number = p_group for update;
      if g.number is null then
        raise exception 'no such group' using errcode = 'P0002';
      end if;
      if not exists (select 1 from public.group_tasks gt join public.assignments a on a.task_id = gt.task_id and a.user_id = auth.uid()
          where gt.study_id = s.id and gt.number = g.number)
        and private.group_holders(s.id, g.number) >= s.responses_per_task then
        raise exception 'the group has all its holders' using errcode = '55006';
      end if;
    end if;
  end if;

  perform private.issue(s, array(select gt.task_id from public.group_tasks gt where gt.study_id = s.id and gt.number = g.number));
  return g.number;
end $$;

-- Give a group back. Shared mode: the group is free again. Independent mode: the caller's unanswered tasks of it are
-- taken back; what they answered stays. Giving back a group the caller does not hold changes nothing.
create or replace function public.desk_release(p_study uuid, p_group integer) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  s public.studies%rowtype;
begin
  s := private.desk_study(p_study);
  if s.id is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if s.response_mode = 'shared' then
    update public.groups set claimed_by = null, claimed_at = null
    where study_id = s.id and number = p_group and claimed_by = auth.uid();
  else
    delete from public.assignments a
    using public.group_tasks gt
    where gt.task_id = a.task_id and gt.study_id = s.id and gt.number = p_group and a.user_id = auth.uid() and a.status = 'issued';
  end if;
end $$;

-- The caller's tasks, as the desk shows them, after a place (`p_after`: a position in a group, a seq without one), at
-- most p_limit (1 to 50). In a group: the caller must hold it. Without groups: independent mode issues new tasks while
-- the study is published (each task to at most responses-per-task people, counting answered ones and those issued in
-- the last 30 minutes); shared mode shows every task in order. Paused: only what was issued already.
create or replace function public.desk_queue(p_study uuid, p_group integer, p_after integer, p_limit integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  s public.studies%rowtype;
  v_form jsonb;
  v_shared boolean;
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_after integer := coalesce(p_after, 0);
  v_open integer;
  v_tasks uuid[];
begin
  s := private.desk_study(p_study);
  if s.id is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if s.status not in ('published', 'paused') then
    raise exception 'the study is closed' using errcode = '55006';
  end if;
  select f.definition into v_form from public.forms f where f.id = s.form_id;
  v_shared := s.response_mode = 'shared';

  if s.grouping is not null then
    if p_group is null then
      raise exception 'the study has groups' using errcode = '22023';
    end if;
    if (v_shared and not exists (select 1 from public.groups g where g.study_id = s.id and g.number = p_group and g.claimed_by = auth.uid()))
      or (not v_shared and not exists (select 1 from public.group_tasks gt join public.assignments a on a.task_id = gt.task_id and a.user_id = auth.uid()
        where gt.study_id = s.id and gt.number = p_group)) then
      raise exception 'the caller does not hold the group' using errcode = '55006';
    end if;
    v_tasks := array(
      select gt.task_id from public.group_tasks gt
      where gt.study_id = s.id and gt.number = p_group and gt.position > v_after
        and exists (select 1 from public.assignments a where a.task_id = gt.task_id and a.user_id = auth.uid())
      order by gt.position limit v_limit);
  elsif p_group is not null then
    raise exception 'the study has no groups' using errcode = '22023';
  elsif v_shared then
    if s.status = 'published' then
      perform private.issue(s, array(select t.id from public.tasks t where t.study_id = s.id and t.seq > v_after order by t.seq limit v_limit));
    end if;
    v_tasks := array(
      select t.id from public.tasks t join public.assignments a on a.task_id = t.id and a.user_id = auth.uid()
      where t.study_id = s.id and t.seq > v_after order by t.seq limit v_limit);
  else
    if s.status = 'published' then
      select count(*) into v_open from public.assignments a where a.study_id = s.id and a.user_id = auth.uid() and a.status = 'issued';
      if v_open < v_limit then
        -- Locked while counted, so two people asking at once do not both take a task's last place.
        perform private.issue(s, array(
          select t.id from public.tasks t
          where t.study_id = s.id
            and not exists (select 1 from public.assignments a where a.task_id = t.id and a.user_id = auth.uid())
            and (select count(*) from public.assignments a where a.task_id = t.id
                 and (a.status = 'answered' or a.issued_at > now() - interval '30 minutes')) < s.responses_per_task
          order by t.seq
          limit v_limit - v_open
          for update skip locked));
      end if;
    end if;
    v_tasks := array(
      select t.id from public.tasks t join public.assignments a on a.task_id = t.id and a.user_id = auth.uid()
      where t.study_id = s.id and t.seq > v_after order by t.seq limit v_limit);
  end if;

  return coalesce((select jsonb_agg(private.desk_task(x.task, v_form, v_shared) order by x.n)
    from unnest(v_tasks) with ordinality as x(task, n)), '[]');
end $$;

-- Answer a task the caller was issued. Independent mode: the caller's response, written or replaced. Shared mode:
-- the task's one live decision becomes the caller's, and the write is kept in the history. The answers are checked
-- against the form (22023); time on task is measured here, from the later of the assignment and the caller's previous
-- answer in the study. Allowed while the study is published or paused; closed is 55006.
create or replace function public.desk_submit(p_task uuid, p_answers jsonb, p_client jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tasks%rowtype;
  s public.studies%rowtype;
  a public.assignments%rowtype;
  v_form jsonb;
  v_check jsonb;
  v_since timestamptz;
  v_duration integer;
  v_response uuid;
begin
  select * into t from public.tasks where id = p_task;
  s := private.desk_study(t.study_id);
  if t.id is null or s.id is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into a from public.assignments x where x.task_id = t.id and x.user_id = auth.uid();
  if a.id is null then
    raise exception 'the task was not issued to the caller' using errcode = '42501';
  end if;
  if s.status not in ('published', 'paused') then
    raise exception 'the study is closed' using errcode = '55006';
  end if;
  if s.response_mode = 'shared' and s.grouping is not null and not exists (
      select 1 from public.group_tasks gt join public.groups g on g.study_id = gt.study_id and g.number = gt.number
      where gt.task_id = t.id and g.claimed_by = auth.uid()) then
    raise exception 'the caller does not hold the group' using errcode = '55006';
  end if;
  select f.definition into v_form from public.forms f where f.id = s.form_id;
  v_check := private.answers_check(v_form, p_answers);
  if v_check ? 'problem' then
    raise exception 'answers: %', v_check ->> 'problem' using errcode = '22023';
  end if;
  if p_client is null or jsonb_typeof(p_client) <> 'object' or length(p_client::text) > 4096 then
    raise exception 'client: an object of at most 4 KB' using errcode = '22023';
  end if;

  select greatest(a.issued_at, max(x.answered_at)) into v_since
  from public.assignments x where x.study_id = s.id and x.user_id = auth.uid();
  v_duration := least(greatest(extract(epoch from now() - v_since) * 1000, 0), 2147483647)::integer;

  if s.response_mode = 'shared' then
    insert into public.responses (org_id, study_id, task_id, user_id, assignment_id, form_id, shared, answers, duration_ms, client)
    values (s.org_id, s.id, t.id, auth.uid(), a.id, s.form_id, true, v_check -> 'answers', v_duration, p_client)
    on conflict (task_id) where shared do update set
      user_id = excluded.user_id, assignment_id = excluded.assignment_id, answers = excluded.answers,
      duration_ms = excluded.duration_ms, client = excluded.client, updated_at = now()
    returning id into v_response;
    insert into public.response_history (org_id, study_id, task_id, response_id, user_id, answers)
    values (s.org_id, s.id, t.id, v_response, auth.uid(), v_check -> 'answers');
  else
    insert into public.responses (org_id, study_id, task_id, user_id, assignment_id, form_id, shared, answers, duration_ms, client)
    values (s.org_id, s.id, t.id, auth.uid(), a.id, s.form_id, false, v_check -> 'answers', v_duration, p_client)
    on conflict (task_id, user_id) do update set
      answers = excluded.answers, duration_ms = excluded.duration_ms, client = excluded.client, updated_at = now()
    returning id into v_response;
  end if;
  perform private.write_answers(v_response);
  update public.assignments set status = 'answered', answered_at = now() where id = a.id;
  return jsonb_build_object('response', v_response, 'duration_ms', v_duration);
end $$;

-- Take back an answer. Independent mode: the caller's response goes and the task is theirs to answer again. Shared
-- mode: only the caller's own live decision; the decision before it comes back (or none), and the withdrawal is kept
-- in the history. Allowed while the study is published or paused.
create or replace function public.desk_undo(p_task uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tasks%rowtype;
  s public.studies%rowtype;
  r public.responses%rowtype;
  v_before public.response_history%rowtype;
  v_assignment uuid;
begin
  select * into t from public.tasks where id = p_task;
  s := private.desk_study(t.study_id);
  if t.id is null or s.id is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if s.status not in ('published', 'paused') then
    raise exception 'the study is closed' using errcode = '55006';
  end if;

  if s.response_mode = 'shared' then
    select * into r from public.responses x where x.task_id = t.id and x.shared for update;
    if r.id is null or r.user_id <> auth.uid() then
      raise exception 'only the caller''s own decision can be taken back' using errcode = '55006';
    end if;
    -- The state before the caller's last write: the history entry just before it.
    select * into v_before from public.response_history h
    where h.task_id = t.id and h.id < (select max(x.id) from public.response_history x where x.task_id = t.id and x.user_id = auth.uid() and x.answers is not null)
    order by h.id desc limit 1;
    select x.id into v_assignment from public.assignments x where x.task_id = t.id and x.user_id = v_before.user_id;
    if v_before.answers is not null and v_assignment is not null then
      update public.responses set user_id = v_before.user_id, assignment_id = v_assignment, answers = v_before.answers, updated_at = now()
      where id = r.id;
      perform private.write_answers(r.id);
    else
      delete from public.responses where id = r.id;
    end if;
    insert into public.response_history (org_id, study_id, task_id, response_id, user_id, answers)
    values (s.org_id, s.id, t.id, case when v_before.answers is not null and v_assignment is not null then r.id end, auth.uid(), null);
  else
    delete from public.responses where task_id = t.id and user_id = auth.uid();
  end if;
  update public.assignments set status = 'issued', answered_at = null where task_id = t.id and user_id = auth.uid();
end $$;

-- May the caller read this key for this task? Yes when it is a part the desk shows of one of the task's items (an
-- output, an input the form shows, the reference) and the task was issued to the caller. The connection to sign with
-- and the key, in the shape of `console_media_grant`; no key when it is not one of those parts; null without access.
create or replace function public.desk_media_grant(p_task uuid, p_key text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  t public.tasks%rowtype;
  s public.studies%rowtype;
  v_form jsonb;
  c public.connections%rowtype;
  v_shown boolean;
begin
  select * into t from public.tasks where id = p_task;
  s := private.desk_study(t.study_id);
  if t.id is null or s.id is null or s.status not in ('published', 'paused')
    or not exists (select 1 from public.assignments a where a.task_id = t.id and a.user_id = auth.uid()) then
    return null;
  end if;
  select f.definition into v_form from public.forms f where f.id = s.form_id;
  select x.* into c from public.connections x join public.datasets d on d.connection_id = x.id where d.id = s.dataset_id;
  select exists (
    select 1 from public.task_items ti join public.item_parts p on p.item_id = ti.item_id
    where ti.task_id = t.id and p.storage_key = p_key
      and (p.slot = 'output'
        or (ti.slot = 0 and p.slot = 'input' and (v_form -> 'show' -> 'inputs' = '"all"'
          or (jsonb_typeof(v_form -> 'show' -> 'inputs') = 'array' and v_form -> 'show' -> 'inputs' ? p.role)
          or p.role = v_form -> 'reference' ->> 'role'))))
  into v_shown;
  return jsonb_build_object(
    'connection', jsonb_build_object('id', c.id, 'bucket', c.bucket, 'region', c.region, 'prefix', c.prefix, 'role_arn', c.role_arn, 'external_id', c.external_id),
    'keys', case when v_shown then jsonb_build_array(p_key) else '[]'::jsonb end);
end $$;

-- ── the console's preview of the desk ────────────────────────────────────────────────────────────────────────────────

-- A planned task as the desk will show it, before anyone is issued it: its slots with their output parts and shown
-- fields, the inputs the form shows and the reference (of slot a's item). The shape of `desk_task` without what an
-- assignment adds.
create or replace function private.preview_task(p_seq integer, p_item_a uuid, p_item_b uuid, p_form jsonb) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'seq', p_seq,
    'layout', p_form ->> 'layout',
    'items', (select jsonb_agg(jsonb_build_object(
        'slot', x.slot, 'parts', private.desk_parts(x.item, 'output', null), 'fields', private.desk_fields(x.item, p_form)) order by x.slot)
      from (values ('a', p_item_a), ('b', p_item_b)) as x(slot, item) where x.item is not null),
    'inputs', private.desk_parts(p_item_a, 'input', p_form -> 'show' -> 'inputs'),
    'reference', (select jsonb_strip_nulls(jsonb_build_object(
        'modality', p.modality, 'key', p.storage_key, 'text', p.text_content, 'format', p.text_format, 'mime', p.mime, 'role', p.role))
      from public.item_parts p
      where p.item_id = p_item_a and p.slot = 'input' and p.role = p_form -> 'reference' ->> 'role'
      order by p.position limit 1))
$$;

-- The first tasks a spec makes on the organization's own items (1 to 20, 5 by default), as the desk will show them:
-- for the console's preview, which can then show nothing the desk would not. The same checks and answers as
-- `console_study_validate`: a dataset or slice that is not there is a problem; a spec or form core would refuse, 22023.
-- Any member. A published study is previewed by naming its frozen slice in the spec.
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
  if private.form_problem(p_form) is not null or private.study_spec_problem(p_spec, p_form ->> 'layout') is not null then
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
    select jsonb_agg(private.preview_task(p.seq, p.item_a, p.item_b, p_form) order by p.seq)
    from (
      select x.seq, x.item_a, x.item_b
      from private.study_plan(v_items, p_form ->> 'layout', p_form -> 'reference' ->> 'role', p_spec -> 'pairing', coalesce(p_spec ->> 'seed', '')) x
      where x.reason is null
      order by x.seq
      limit least(greatest(coalesce(p_limit, 5), 1), 20)
    ) p), '[]'));
end $$;

-- ── grants ───────────────────────────────────────────────────────────────────────────────────────────────────────────

revoke all on public.assignments, public.responses, public.response_history, public.answers from public, anon, authenticated;
grant select on public.assignments, public.responses, public.response_history, public.answers to authenticated;

revoke execute on function
  public.desk_board(uuid), public.desk_claim(uuid, integer), public.desk_release(uuid, integer),
  public.desk_queue(uuid, integer, integer, integer), public.desk_submit(uuid, jsonb, jsonb), public.desk_undo(uuid),
  public.desk_media_grant(uuid, text), public.console_study_preview(uuid, jsonb, jsonb, integer),
  private.answers_check(jsonb, jsonb), private.write_answers(uuid), private.desk_study(uuid), private.side_order(text),
  private.history_is_fixed(),
  private.issue(public.studies, uuid[]), private.group_holders(uuid, integer), private.desk_parts(uuid, text, jsonb),
  private.desk_fields(uuid, jsonb), private.desk_task(uuid, jsonb, boolean), private.preview_task(integer, uuid, uuid, jsonb)
from public, anon, authenticated;
grant execute on function
  public.desk_board(uuid), public.desk_claim(uuid, integer), public.desk_release(uuid, integer),
  public.desk_queue(uuid, integer, integer, integer), public.desk_submit(uuid, jsonb, jsonb), public.desk_undo(uuid),
  public.desk_media_grant(uuid, text), public.console_study_preview(uuid, jsonb, jsonb, integer)
to authenticated;
