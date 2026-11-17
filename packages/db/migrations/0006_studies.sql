-- Hakemli 0006: studies. A study is a slice of a dataset, a form and an audience (docs/product/studies.md). A draft
-- holds the spec as it was written and the form as core resolved it; publishing freezes the slice, makes the tasks and
-- deals the groups, and from then on the study's items and form never change.
--
-- `private.study_plan` makes the tasks and `private.study_deal` deals the groups the way packages/core/src/studies does
-- (`planTasks`, `planGroups`); a test publishes studies and compares them task by task and group by group. The spec is
-- checked by `private.study_spec_problem`, core's `parseSpec` rules but the form's. The form arrives resolved (core's
-- `validateSpec`) and `private.form_problem` checks its shape, complete as `parseForm` returns it. A preset's own rules
-- and the keymap stay in core: they guide the editor, and a form that breaks them is still one the desk can show and
-- the answers can be checked against.
--
-- Rules followed (docs/engineering/database.md): idempotent; every tenant table has org_id and RLS; clients read,
-- functions write; definer functions check authorization first and have an empty search_path; explicit grants. Keys
-- that protect a row from deletion are checked at commit, so an organization or a dataset removed whole takes its
-- studies with it (0005, `slice_items`).

-- ── tables ───────────────────────────────────────────────────────────────────────────────────────────────────────────

-- A form, resolved and immutable. One row per distinct definition in an organization; a change is a new row.
create table if not exists public.forms (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  preset text not null,
  version integer not null check (version = 1),
  definition jsonb not null check (jsonb_typeof(definition) = 'object'),
  -- sha256 of the definition as jsonb prints it (keys in a fixed order), in hex.
  definition_hash text not null check (definition_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (org_id, definition_hash),
  unique (id, org_id),
  check (preset = definition ->> 'preset')
);

-- A study names its slice by id and dataset, so the slice is always one of the study's dataset.
create unique index if not exists slices_id_dataset_idx on public.slices (id, dataset_id);

create table if not exists public.studies (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  dataset_id uuid not null,
  -- Set at save when the spec names a frozen slice, at publish when it writes a definition.
  slice_id uuid,
  form_id uuid not null,
  slug text not null check (slug ~ '^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$'),
  name text not null check (length(name) between 1 and 120),
  language text not null check (language in ('tr', 'en')),
  status text not null default 'draft' check (status in ('draft', 'published', 'paused', 'closed')),
  -- Only the organization's own members until Phase 1b.
  audience jsonb not null default '{"kind": "internal"}' check (audience = '{"kind": "internal"}'),
  response_mode text not null check (response_mode in ('independent', 'shared')),
  responses_per_task integer not null check (responses_per_task between 1 and 20),
  grouping jsonb check (grouping is null or jsonb_typeof(grouping) = 'object'),
  pairing jsonb check (pairing is null or jsonb_typeof(pairing) = 'object'),
  seed text not null default '' check (length(seed) <= 100),
  -- The document as it was written (studies.md, "Spec").
  spec jsonb not null check (jsonb_typeof(spec) = 'object'),
  task_count integer check (task_count is null or task_count >= 1),
  group_count integer check (group_count is null or group_count >= 1),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  closed_at timestamptz,
  unique (org_id, slug),
  unique (id, org_id),
  check ((status = 'draft') = (published_at is null)),
  check ((status = 'draft') = (task_count is null)),
  check (status = 'draft' or slice_id is not null),
  check ((status = 'closed') = (closed_at is not null)),
  check (response_mode = 'independent' or responses_per_task = 1),
  foreign key (dataset_id, org_id) references public.datasets (id, org_id) on delete cascade,
  foreign key (slice_id, dataset_id) references public.slices (id, dataset_id) on delete no action deferrable initially deferred,
  foreign key (form_id, org_id) references public.forms (id, org_id) on delete no action deferrable initially deferred
);
create index if not exists studies_org_idx on public.studies (org_id, created_at desc);
create index if not exists studies_slice_idx on public.studies (slice_id) where slice_id is not null;
create index if not exists studies_form_idx on public.studies (form_id);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  study_id uuid not null,
  -- The task's place in the study's seeded order, from 1.
  seq integer not null check (seq >= 1),
  layout text not null check (layout in ('single', 'pair')),
  unique (study_id, seq),
  unique (id, org_id),
  foreign key (study_id, org_id) references public.studies (id, org_id) on delete cascade
);

create table if not exists public.task_items (
  task_id uuid not null,
  org_id uuid not null,
  -- 0 is a, 1 is b. Answers are stored against these, never against left and right (forms.md).
  slot smallint not null check (slot between 0 and 1),
  item_id uuid not null,
  primary key (task_id, slot),
  foreign key (task_id, org_id) references public.tasks (id, org_id) on delete cascade,
  foreign key (item_id, org_id) references public.items (id, org_id) on delete no action deferrable initially deferred
);
create index if not exists task_items_item_idx on public.task_items (item_id);

create table if not exists public.groups (
  study_id uuid not null,
  org_id uuid not null,
  number integer not null check (number >= 1),
  size integer not null check (size >= 1),
  claimed_by uuid,
  claimed_at timestamptz,
  primary key (study_id, number),
  check ((claimed_by is null) = (claimed_at is null)),
  foreign key (study_id, org_id) references public.studies (id, org_id) on delete cascade
);

create table if not exists public.group_tasks (
  study_id uuid not null,
  org_id uuid not null,
  number integer not null,
  position integer not null check (position >= 1),
  task_id uuid not null unique,
  primary key (study_id, number, position),
  foreign key (study_id, number) references public.groups (study_id, number) on delete cascade,
  foreign key (task_id, org_id) references public.tasks (id, org_id) on delete cascade
);

alter table public.forms enable row level security;
alter table public.studies enable row level security;
alter table public.tasks enable row level security;
alter table public.task_items enable row level security;
alter table public.groups enable row level security;
alter table public.group_tasks enable row level security;

drop policy if exists forms_read on public.forms;
create policy forms_read on public.forms for select to authenticated using (private.is_member(org_id));
drop policy if exists studies_read on public.studies;
create policy studies_read on public.studies for select to authenticated using (private.is_member(org_id));
drop policy if exists tasks_read on public.tasks;
create policy tasks_read on public.tasks for select to authenticated using (private.is_member(org_id));
drop policy if exists task_items_read on public.task_items;
create policy task_items_read on public.task_items for select to authenticated using (private.is_member(org_id));
drop policy if exists groups_read on public.groups;
create policy groups_read on public.groups for select to authenticated using (private.is_member(org_id));
drop policy if exists group_tasks_read on public.group_tasks;
create policy group_tasks_read on public.group_tasks for select to authenticated using (private.is_member(org_id));

-- ── what a published study keeps ─────────────────────────────────────────────────────────────────────────────────────

-- The lifecycle (studies.md): draft -> published <-> paused, and published or paused -> closed. Staying put is allowed.
create or replace function private.study_may_become(p_from text, p_to text) returns boolean
language sql immutable set search_path = ''
as $$
  select p_from = p_to
    or (p_from, p_to) in (('draft', 'published'), ('published', 'paused'), ('paused', 'published'), ('published', 'closed'), ('paused', 'closed'))
$$;

-- A published study keeps what decides its items and its form, and moves only along the lifecycle.
create or replace function private.study_keeps_its_terms() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if not private.study_may_become(old.status, new.status) then
    raise exception 'a study cannot go from % to %', old.status, new.status using errcode = '55006';
  end if;
  if old.status <> 'draft' and (new.dataset_id, new.slice_id, new.form_id, new.spec, new.pairing, new.grouping, new.seed,
      new.responses_per_task, new.response_mode, new.language, new.task_count, new.group_count, new.published_at)
    is distinct from (old.dataset_id, old.slice_id, old.form_id, old.spec, old.pairing, old.grouping, old.seed,
      old.responses_per_task, old.response_mode, old.language, old.task_count, old.group_count, old.published_at) then
    raise exception 'a published study keeps its items and its form' using errcode = '55006';
  end if;
  return new;
end $$;

drop trigger if exists studies_keep_terms on public.studies;
create trigger studies_keep_terms before update on public.studies
  for each row execute function private.study_keeps_its_terms();

-- Forms, tasks, their items and the groups' tasks are written once and never changed.
create or replace function private.study_rows_are_fixed() returns trigger
language plpgsql set search_path = ''
as $$ begin raise exception '% rows do not change', tg_table_name using errcode = '42501'; end $$;

drop trigger if exists forms_fixed on public.forms;
create trigger forms_fixed before update on public.forms for each row execute function private.study_rows_are_fixed();
drop trigger if exists tasks_fixed on public.tasks;
create trigger tasks_fixed before update on public.tasks for each row execute function private.study_rows_are_fixed();
drop trigger if exists task_items_fixed on public.task_items;
create trigger task_items_fixed before update on public.task_items for each row execute function private.study_rows_are_fixed();
drop trigger if exists group_tasks_fixed on public.group_tasks;
create trigger group_tasks_fixed before update on public.group_tasks for each row execute function private.study_rows_are_fixed();

-- Tasks and groups are added only while their study is a draft: publishing adds them, then publishes.
create or replace function private.study_rows_added_to_draft() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_table_name = 'task_items' then
    if exists (select 1 from added a join public.tasks t on t.id = a.task_id join public.studies s on s.id = t.study_id where s.status <> 'draft') then
      raise exception 'the study is published' using errcode = '55006';
    end if;
  elsif exists (select 1 from added a join public.studies s on s.id = a.study_id where s.status <> 'draft') then
    raise exception 'the study is published' using errcode = '55006';
  end if;
  return null;
end $$;

drop trigger if exists tasks_added on public.tasks;
create trigger tasks_added after insert on public.tasks referencing new table as added
  for each statement execute function private.study_rows_added_to_draft();
drop trigger if exists task_items_added on public.task_items;
create trigger task_items_added after insert on public.task_items referencing new table as added
  for each statement execute function private.study_rows_added_to_draft();
drop trigger if exists groups_added on public.groups;
create trigger groups_added after insert on public.groups referencing new table as added
  for each statement execute function private.study_rows_added_to_draft();
drop trigger if exists group_tasks_added on public.group_tasks;
create trigger group_tasks_added after insert on public.group_tasks referencing new table as added
  for each statement execute function private.study_rows_added_to_draft();

-- ── helpers ──────────────────────────────────────────────────────────────────────────────────────────────────────────

-- core's `md5Hash`: the first 32 bits of md5, as a number. The deal sorts by it.
create or replace function private.md5_hash(p_text text) returns bigint
language sql immutable set search_path = ''
as $$ select ('x' || left(md5(p_text), 8))::bit(32)::bigint $$;

-- A slug from a name, as 0004's `slugify`, with a word of our choosing when nothing of the name is left.
create or replace function private.slug_from(p_name text, p_fallback text) returns text
language sql immutable set search_path = ''
as $$
  select coalesce(nullif(left(btrim(regexp_replace(
    translate(lower(replace(coalesce(p_name, ''), 'İ', 'i')), 'çğıöşüâîû', 'cgiosuaiu'),
    '[^a-z0-9]+', '-', 'g'), '-'), 64), ''), p_fallback)
$$;

-- Is this a JSON whole number between the bounds? (A cast only after the type is known: a CASE keeps the order.)
create or replace function private.is_json_int(p_value jsonb, p_min numeric, p_max numeric) returns boolean
language sql immutable set search_path = ''
as $$
  select case when jsonb_typeof(p_value) = 'number'
    then (p_value #>> '{}')::numeric = trunc((p_value #>> '{}')::numeric) and (p_value #>> '{}')::numeric between p_min and p_max
    else false end
$$;

-- Text a person reads in a form: a string of at most p_max characters, not only spaces.
create or replace function private.is_form_label(p_value jsonb, p_max integer) returns boolean
language sql immutable set search_path = ''
as $$ select coalesce(jsonb_typeof(p_value) = 'string' and length(p_value #>> '{}') <= p_max and (p_value #>> '{}') !~ '^\s*$', false) $$;

-- Does an object have only these keys, and all of the required ones?
create or replace function private.has_keys(p_value jsonb, p_allowed text[], p_required text[]) returns boolean
language sql immutable set search_path = ''
as $$
  select coalesce(jsonb_typeof(p_value) = 'object'
    and p_value ?& p_required
    and not exists (select 1 from jsonb_object_keys(p_value) k where not (k = any (p_allowed))), false)
$$;

-- The options of a choice or a multi: objects with a key and a label, perhaps a tone; keys unique. Null when fine.
create or replace function private.form_options_problem(p_options jsonb, p_min integer, p_max integer) returns text
language sql immutable set search_path = ''
as $$
  select case
    when jsonb_typeof(p_options) is distinct from 'array' then 'options'
    when jsonb_array_length(p_options) not between p_min and p_max then 'options'
    when exists (
      select 1 from jsonb_array_elements(p_options) o
      where not private.has_keys(o, array['key', 'label', 'tone'], array['key', 'label'])
        or jsonb_typeof(o -> 'key') is distinct from 'string' or (o ->> 'key') !~ '^[a-z][a-z0-9_]*$' or length(o ->> 'key') > 40
        or not private.is_form_label(o -> 'label', 80)
        or (o ? 'tone' and (o -> 'tone') not in ('"good"', '"bad"', '"neutral"'))) then 'options'
    when (select count(distinct o ->> 'key') from jsonb_array_elements(p_options) o) <> jsonb_array_length(p_options) then 'options'
  end
$$;

-- One question of a form, complete as core's `parseForm` returns it. Null when fine, else what is wrong.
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
    or v_type not in ('choice', 'multi', 'scale', 'text') then
    return 'type';
  end if;
  if not private.has_keys(p_question,
      array['type', 'key', 'label', 'required'] || case v_type
        when 'choice' then array['options'] when 'multi' then array['options', 'allowCustom', 'min', 'max']
        when 'scale' then array['min', 'max', 'minLabel', 'maxLabel'] else array['maxLength', 'multiline'] end,
      array['type', 'key', 'label', 'required'] || case v_type
        when 'choice' then array['options'] when 'multi' then array['options', 'allowCustom']
        when 'scale' then array['min', 'max'] else array['maxLength', 'multiline'] end) then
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
  else
    if not private.is_json_int(p_question -> 'maxLength', 1, 10000) then return 'maxLength'; end if;
    if jsonb_typeof(p_question -> 'multiline') <> 'boolean' then return 'multiline'; end if;
  end if;
  return null;
end $$;

-- A resolved form, complete as core's `parseForm` returns it (every default written out). Null when fine, else the
-- key that is wrong. Mirrors packages/core/src/forms/schema.ts; a test feeds both the same forms.
create or replace function private.form_problem(p_form jsonb) returns text
language plpgsql immutable set search_path = ''
as $$
declare
  v_layout text := p_form ->> 'layout';
  v_show jsonb := p_form -> 'show';
  v_behaviour jsonb := p_form -> 'behaviour';
  v_question jsonb;
begin
  if not private.has_keys(p_form, array['version', 'preset', 'layout', 'reference', 'show', 'questions', 'behaviour'],
      array['version', 'preset', 'layout', 'show', 'questions', 'behaviour']) then
    return 'form';
  end if;
  if p_form -> 'version' is distinct from '1' then return 'version'; end if;
  if jsonb_typeof(p_form -> 'preset') <> 'string' or (p_form ->> 'preset') not in ('binary', 'classify', 'tags', 'rating',
      'rubric', 'checklist', 'comment', 'real_or_generated', 'ab', 'ab_tie', 'ab_graded', 'ab_criteria', 'ref_rating', 'ref_closer') then
    return 'preset';
  end if;
  if jsonb_typeof(p_form -> 'layout') <> 'string' or v_layout not in ('single', 'pair') then return 'layout'; end if;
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
  end loop;
  if (select count(distinct q ->> 'key') from jsonb_array_elements(p_form -> 'questions') q) <> jsonb_array_length(p_form -> 'questions') then
    return 'questions';
  end if;
  return null;
end $$;

-- A study spec, by core's `parseSpec` rules but the form's (the form only has to be an object), and the rule between
-- the spec and its form's layout: a pair needs a pairing, a single layout has none. Null when fine, else the key.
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
      and (not v_pairing ? 'compare' or (jsonb_typeof(v_pairing -> 'compare') = 'array' and jsonb_array_length(v_pairing -> 'compare') = 2
        and not exists (select 1 from jsonb_array_elements(v_pairing -> 'compare') v
          where jsonb_typeof(v) <> 'string' or length(v #>> '{}') not between 1 and 100)
        and (v_pairing -> 'compare' -> 0) <> (v_pairing -> 'compare' -> 1)))) then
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
  if p_layout = 'pair' and not p_spec ? 'pairing' then return 'pairing'; end if;
  if p_layout = 'single' and p_spec ? 'pairing' then return 'pairing'; end if;
  return null;
end $$;

-- The items of a study's slice: a frozen slice's list, or what a definition selects now.
create or replace function private.study_items(p_dataset uuid, p_slice uuid, p_definition jsonb) returns uuid[]
language sql stable set search_path = ''
as $$
  select case when p_slice is not null
    then (select coalesce(array_agg(si.item_id), '{}') from public.slice_items si where si.slice_id = p_slice)
    else (select coalesce(array_agg(s.item_id), '{}') from private.slice_select(p_dataset, coalesce(p_definition, '{}')) s)
  end
$$;

-- The tasks of a study, and what could not take part, as core's `planTasks` (packages/core/src/studies/tasks.ts). A
-- task is a row with no reason, its place (`seq`), key and items; every other row is one thing left out: an item
-- (`no_case`, `other_variant`), a case (`missing_partner`, `ambiguous`) or a task (`no_reference`).
create or replace function private.study_plan(p_items uuid[], p_layout text, p_reference text, p_pairing jsonb, p_seed text)
returns table (reason text, seq integer, task_key text, item_a uuid, item_b uuid)
language sql stable set search_path = ''
as $$
  with src as (
    select i.id, i.external_id, i.case_key, i.variant,
      (p_reference is null or exists (
        select 1 from public.item_parts p where p.item_id = i.id and p.slot = 'input' and p.role = p_reference)) as has_ref
    from public.items i
    where i.id = any (p_items)
  ),
  -- In a pair, an item without a case, or whose variant does not meet another, takes no part.
  left_out as (
    select s.id, case when s.case_key is null then 'no_case' else 'other_variant' end as reason
    from src s
    where p_layout = 'pair' and (s.case_key is null or s.variant is null
      or (p_pairing ? 'compare' and s.variant not in (p_pairing -> 'compare' ->> 0, p_pairing -> 'compare' ->> 1)))
  ),
  meeting as (
    select s.* from src s where p_layout = 'pair' and not exists (select 1 from left_out l where l.id = s.id)
  ),
  cases as (
    select c.case_key, case when max(c.n) > 1 then 'ambiguous' when count(*) < 2 then 'missing_partner' end as reason
    from (select m.case_key, m.variant, count(*) as n from meeting m group by m.case_key, m.variant) c
    group by c.case_key
  ),
  candidates as (
    select s.id as a, null::uuid as b, s.external_id as a_id, s.external_id as task_key, s.has_ref
    from src s where p_layout = 'single'
    union all
    select a.id, b.id, a.external_id, a.external_id || E'\n' || b.external_id, a.has_ref and b.has_ref
    from meeting a
    join meeting b on b.case_key = a.case_key
    join cases c on c.case_key = a.case_key and c.reason is null
    where case when p_pairing ? 'compare'
      then a.variant = p_pairing -> 'compare' ->> 0 and b.variant = p_pairing -> 'compare' ->> 1
      else a.variant collate "C" < b.variant collate "C" end
  ),
  made as (
    select c.a, c.b, c.task_key,
      row_number() over (order by md5(p_seed || ':' || c.task_key) collate "C", c.task_key collate "C", c.a_id collate "C")::integer as seq
    from candidates c where c.has_ref
  )
  select null::text, m.seq, m.task_key, m.a, m.b from made m
  union all select l.reason, null, null, null, null from left_out l
  union all select c.reason, null, null, null, null from cases c where c.reason is not null
  union all select 'no_reference', null, null, null, null from candidates c where not c.has_ref
$$;

-- Deal a study's tasks into groups, as core's `planGroups` (the Review Desk dealer with md5 and byte order): every
-- task, into ceil(tasks / size) groups. Balanced: the deck is ordered by slot a's fields, then by md5(seed:deal:key);
-- else by md5(seed:key). Dealt round-robin; inside a group, balanced, by md5(seed:order:key), else in dealing order.
-- Returns the number of groups.
create or replace function private.study_deal(p_study uuid, p_org uuid, p_size integer, p_seed text, p_balance text[]) returns integer
language plpgsql set search_path = ''
as $$
declare
  v_tasks integer;
  v_groups integer;
  v_balanced boolean := cardinality(p_balance) > 0;
begin
  select count(*) into v_tasks from public.tasks t where t.study_id = p_study;
  if v_tasks = 0 then
    return null;
  end if;
  v_groups := ceil(v_tasks::numeric / p_size)::integer;

  -- Round-robin gives the first (tasks mod groups) groups one more.
  insert into public.groups (study_id, org_id, number, size)
  select p_study, p_org, g, v_tasks / v_groups + case when g <= v_tasks % v_groups then 1 else 0 end
  from generate_series(1, v_groups) g;

  insert into public.group_tasks (study_id, org_id, number, position, task_id)
  with cards as (
    select t.id as task_id,
      string_agg(i.external_id, E'\n' order by ti.slot) as card,
      (array_agg(i.fields order by ti.slot))[1] as fields
    from public.tasks t
    join public.task_items ti on ti.task_id = t.id
    join public.items i on i.id = ti.item_id
    where t.study_id = p_study
    group by t.id
  ),
  keyed as (
    select c.task_id, c.card,
      array(
        select case when jsonb_typeof(c.fields -> b.key) in ('string', 'number', 'boolean') then c.fields ->> b.key else '' end
        from unnest(p_balance) with ordinality as b(key, n) order by b.n) as balance,
      private.md5_hash(p_seed || ':' || c.card) as h_sample,
      private.md5_hash(p_seed || ':deal:' || c.card) as h_deal,
      private.md5_hash(p_seed || ':order:' || c.card) as h_order
    from cards c
  ),
  deck as (
    select k.*, (row_number() over (order by
        case when v_balanced then k.balance end collate "C",
        case when v_balanced then k.h_deal else k.h_sample end,
        k.card collate "C") - 1)::integer as i
    from keyed k
  )
  select p_study, p_org, d.i % v_groups + 1,
    row_number() over (partition by d.i % v_groups order by
      case when v_balanced then d.h_order end, case when v_balanced then d.card end collate "C", d.i)::integer,
    d.task_id
  from deck d;
  return v_groups;
end $$;

-- ── functions the console calls ──────────────────────────────────────────────────────────────────────────────────────

-- What a spec would make, now, spending nothing: items, tasks, groups, what was left out, and warnings (hidden fields
-- the form shows, fields the dataset does not have, file paths that name a variant). A dataset or slice the spec names
-- that is not there is answered as a problem; a spec or form that breaks the rules is refused (22023), core says why.
-- Any member.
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
  select count(*) filter (where p.reason is null),
    jsonb_build_object(
      'no_case', count(*) filter (where p.reason = 'no_case'),
      'other_variant', count(*) filter (where p.reason = 'other_variant'),
      'missing_partner', count(*) filter (where p.reason = 'missing_partner'),
      'ambiguous', count(*) filter (where p.reason = 'ambiguous'),
      'no_reference', count(*) filter (where p.reason = 'no_reference'))
  into v_tasks, v_report
  from private.study_plan(v_items, p_form ->> 'layout', p_form -> 'reference' ->> 'role', p_spec -> 'pairing', coalesce(p_spec ->> 'seed', '')) p;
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
      'blind_paths', (select count(distinct p.item_id) from public.item_parts p
        where p.item_id = any (v_items) and p.storage_key is not null
          and exists (
            select 1 from (select distinct v.variant from public.items v where v.dataset_id = v_dataset and length(v.variant) >= 3) labels
            where strpos(lower(p.storage_key), lower(labels.variant)) > 0))));
end $$;

-- Create a draft (p_id null) or change one. The spec as written, the form as core resolved it. Editors and up. An
-- unknown dataset or slice is P0002; a slice still a draft, or a form of another preset than the spec's, 22023; a
-- published study 55006. The same form twice is one row.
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

-- Publish a draft: freeze its slice when the spec writes a definition (a slice named after the study), make its tasks,
-- deal its groups. Editors and up. Returns the counts. Nothing to review is 22023; not a draft, 55006.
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
    select p.* from private.study_plan(private.study_items(s.dataset_id, v_slice, null), v_form ->> 'layout',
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
    select m.id, s.org_id, 0, p.item_a from made m join plan p on p.seq = m.seq
    union all
    select m.id, s.org_id, 1, p.item_b from made m join plan p on p.seq = m.seq where p.item_b is not null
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

-- Pause, resume or close a published study (draft -> published is publishing). Editors and up. The same state again
-- changes nothing; a move the lifecycle does not have is 55006.
create or replace function public.console_study_set_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  s public.studies%rowtype;
begin
  select * into s from public.studies where id = p_id for update;
  if s.id is null or not private.has_role(s.org_id, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('published', 'paused', 'closed') then
    raise exception 'not a status' using errcode = '22023';
  end if;
  if s.status = p_status then
    return;
  end if;
  if s.status = 'draft' or not private.study_may_become(s.status, p_status) then
    raise exception 'a study cannot go from % to %', s.status, p_status using errcode = '55006';
  end if;
  update public.studies set status = p_status, closed_at = case when p_status = 'closed' then now() end, updated_at = now()
  where id = s.id;
  perform private.audit(s.org_id, 'study.status', s.id::text, jsonb_build_object('from', s.status, 'to', p_status));
end $$;

-- The studies of an organization, newest first. Any member (row-level security filters the rows).
create or replace function public.console_studies(p_org uuid)
returns table (id uuid, slug text, name text, status text, dataset_id uuid, dataset_name text, preset text, layout text,
  task_count integer, group_count integer, created_at timestamptz, published_at timestamptz, closed_at timestamptz)
language sql stable set search_path = ''
as $$
  select s.id, s.slug, s.name, s.status, s.dataset_id, d.name, f.preset, f.definition ->> 'layout',
    s.task_count, s.group_count, s.created_at, s.published_at, s.closed_at
  from public.studies s
  join public.datasets d on d.id = s.dataset_id
  join public.forms f on f.id = s.form_id
  where s.org_id = p_org
  order by s.created_at desc, s.slug
$$;

-- One study with its form, its slice and its spec. Any member; null for a study the caller cannot see.
create or replace function public.console_study(p_id uuid) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'id', s.id, 'org_id', s.org_id, 'slug', s.slug, 'name', s.name, 'status', s.status,
    'dataset', jsonb_build_object('id', d.id, 'slug', d.slug, 'name', d.name),
    'slice', case when x.id is null then null else jsonb_build_object('id', x.id, 'name', x.name) end,
    'form', f.definition, 'spec', s.spec, 'task_count', s.task_count, 'group_count', s.group_count,
    'created_at', s.created_at, 'published_at', s.published_at, 'closed_at', s.closed_at)
  from public.studies s
  join public.datasets d on d.id = s.dataset_id
  join public.forms f on f.id = s.form_id
  left join public.slices x on x.id = s.slice_id
  where s.id = p_id
$$;

-- 0005's remove, now refusing a slice a study uses (55006) before the key at commit would.
create or replace function public.console_slice_remove(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
begin
  select s.org_id into v_org from public.slices s where s.id = p_id;
  if v_org is null or not private.has_role(v_org, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if exists (select 1 from public.studies st where st.slice_id = p_id) then
    raise exception 'a study uses the slice' using errcode = '55006';
  end if;
  delete from public.slices where id = p_id;
  perform private.audit(v_org, 'slice.removed', p_id::text, '{}'::jsonb);
end $$;

-- ── grants ───────────────────────────────────────────────────────────────────────────────────────────────────────────

revoke all on public.forms, public.studies, public.tasks, public.task_items, public.groups, public.group_tasks
from public, anon, authenticated;
grant select on public.forms, public.studies, public.tasks, public.task_items, public.groups, public.group_tasks to authenticated;

revoke execute on function
  public.console_study_validate(uuid, jsonb, jsonb), public.console_study_save(uuid, uuid, jsonb, jsonb),
  public.console_study_publish(uuid), public.console_study_set_status(uuid, text), public.console_studies(uuid),
  public.console_study(uuid), public.console_slice_remove(uuid),
  private.study_may_become(text, text), private.study_keeps_its_terms(), private.study_rows_are_fixed(),
  private.study_rows_added_to_draft(), private.md5_hash(text), private.slug_from(text, text),
  private.is_json_int(jsonb, numeric, numeric), private.is_form_label(jsonb, integer), private.has_keys(jsonb, text[], text[]),
  private.form_options_problem(jsonb, integer, integer), private.form_question_problem(jsonb, text), private.form_problem(jsonb),
  private.study_spec_problem(jsonb, text), private.study_items(uuid, uuid, jsonb),
  private.study_plan(uuid[], text, text, jsonb, text), private.study_deal(uuid, uuid, integer, text, text[])
from public, anon, authenticated;
grant execute on function
  public.console_study_validate(uuid, jsonb, jsonb), public.console_study_save(uuid, uuid, jsonb, jsonb),
  public.console_study_publish(uuid), public.console_study_set_status(uuid, text), public.console_studies(uuid),
  public.console_study(uuid), public.console_slice_remove(uuid)
to authenticated;
