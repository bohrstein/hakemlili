-- Hakemli 0004: datasets. Items enter from a manifest, in batches, and their fields are inferred
-- (docs/product/content-model.md, docs/architecture/data-model.md "Phase 0: data").
--
-- How an import runs: `console_import_begin` opens one; the importer (packages/db/src/importer.ts, in the browser for an
-- uploaded file, on our server for a manifest in the bucket) reads the manifest in byte ranges, parses the lines with
-- packages/core/src/manifest, and hands each batch to `console_import_items`; `console_import_finish` infers the types
-- of new fields and looks for variant labels in file paths. The database checks every row again: the importer is a
-- convenience, not a gatekeeper.
--
-- Rules followed (docs/engineering/database.md): idempotent; every tenant table has org_id and RLS; clients read,
-- functions write; definer functions check authorization first and have an empty search_path; explicit grants.

-- ── composite keys, so a child row can never point into another organization ─────────────────────────────────────────

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'connections_id_org_key') then
    alter table public.connections add constraint connections_id_org_key unique (id, org_id);
  end if;
end $$;

-- ── tables ───────────────────────────────────────────────────────────────────────────────────────────────────────────

create table if not exists public.datasets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  connection_id uuid not null,
  slug text not null check (slug ~ '^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$'),
  name text not null check (name = btrim(name) and length(name) between 1 and 80),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, slug),
  unique (id, org_id),
  -- A connection in use by a dataset cannot be removed (0003's remove function then fails with 23503).
  foreign key (connection_id, org_id) references public.connections (id, org_id) on delete restrict
);
create index if not exists datasets_connection_idx on public.datasets (connection_id);

create table if not exists public.imports (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  dataset_id uuid not null,
  label text not null check (label = btrim(label) and length(label) between 1 and 80),
  source text not null check (source in ('bucket', 'upload')),
  -- The manifest's key in the bucket, or the uploaded file's name.
  source_ref text not null check (length(source_ref) between 1 and 1024),
  -- packages/core MANIFEST_LIMITS.fileBytes.
  source_size bigint not null check (source_size between 0 and 268435456),
  status text not null default 'running' check (status in ('running', 'done', 'failed')),
  cursor jsonb not null default '{"bytes": 0, "lines": 0, "skipping": false}',
  counts jsonb not null default '{"lines": 0, "imported": 0, "updated": 0, "rejected": 0, "mismatched": 0, "blind": 0}',
  created_by uuid,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (id, org_id),
  foreign key (dataset_id, org_id) references public.datasets (id, org_id) on delete cascade
);
-- One running import per dataset: two at once would write the same items.
create unique index if not exists imports_one_running on public.imports (dataset_id) where status = 'running';
create index if not exists imports_dataset_idx on public.imports (dataset_id, started_at desc);

-- Lines that were not imported, and values that did not match their field's type. At most 1,000 kept per import; the
-- counts on the import keep the full numbers.
create table if not exists public.import_problems (
  id bigint generated always as identity primary key,
  import_id uuid not null,
  org_id uuid not null,
  line integer not null check (line >= 1),
  code text not null check (code in ('encoding', 'json', 'not_an_object', 'line_too_long', 'unknown_key', 'missing',
    'wrong_type', 'bad_path', 'too_long', 'bad_value', 'duplicate_id', 'type_mismatch')),
  at text check (at is null or length(at) <= 200),
  foreign key (import_id, org_id) references public.imports (id, org_id) on delete cascade
);
create index if not exists import_problems_import_idx on public.import_problems (import_id, line);

create table if not exists public.dataset_fields (
  dataset_id uuid not null,
  org_id uuid not null,
  key text not null check (key ~ '^[A-Za-z_][A-Za-z0-9_.-]{0,63}$'),
  type text not null check (type in ('text', 'number', 'boolean', 'category', 'list', 'date')),
  visibility text not null default 'hidden' check (visibility in ('hidden', 'shown')),
  -- A person looked at the inferred type and kept or changed it.
  confirmed boolean not null default false,
  label text check (label is null or (label = btrim(label) and length(label) between 1 and 80)),
  distinct_count integer not null default 0,
  is_dimension boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (dataset_id, key),
  foreign key (dataset_id, org_id) references public.datasets (id, org_id) on delete cascade
);

create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  dataset_id uuid not null,
  -- The import that wrote this item last.
  import_id uuid references public.imports (id) on delete set null,
  external_id text not null check (length(external_id) between 1 and 200),
  case_key text check (case_key is null or length(case_key) between 1 and 200),
  variant text check (variant is null or length(variant) between 1 and 100),
  fields jsonb not null default '{}' check (jsonb_typeof(fields) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (dataset_id, external_id),
  unique (id, org_id),
  foreign key (dataset_id, org_id) references public.datasets (id, org_id) on delete cascade
);
create index if not exists items_case_idx on public.items (dataset_id, case_key);
create index if not exists items_import_idx on public.items (import_id);
create index if not exists items_fields_idx on public.items using gin (fields jsonb_path_ops);

create table if not exists public.item_parts (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null,
  org_id uuid not null,
  slot text not null check (slot in ('output', 'input')),
  position smallint not null check (position between 0 and 31),
  role text check ((slot = 'output' and role is null) or (slot = 'input' and role ~ '^[a-z][a-z0-9_]{0,39}$')),
  modality text not null check (modality in ('text', 'image', 'audio', 'video')),
  -- The full key in the bucket: the connection's folder, a slash, and the manifest's path.
  storage_key text check (storage_key is null or private.is_storage_key(storage_key)),
  text_content text check (text_content is null or length(text_content) <= 20000),
  text_format text check (text_format is null or text_format in ('plain', 'markdown', 'code')),
  mime text check (mime is null or mime ~ '^(image|audio|video|text)/[A-Za-z0-9.+-]+$'),
  check ((storage_key is null) <> (text_content is null)),
  check (text_content is null or modality = 'text'),
  check (text_format is null or modality = 'text'),
  unique (item_id, slot, position),
  foreign key (item_id, org_id) references public.items (id, org_id) on delete cascade
);
create index if not exists item_parts_key_idx on public.item_parts (storage_key) where storage_key is not null;

alter table public.datasets enable row level security;
alter table public.imports enable row level security;
alter table public.import_problems enable row level security;
alter table public.dataset_fields enable row level security;
alter table public.items enable row level security;
alter table public.item_parts enable row level security;

drop policy if exists datasets_read on public.datasets;
create policy datasets_read on public.datasets for select to authenticated using (private.is_member(org_id));
drop policy if exists imports_read on public.imports;
create policy imports_read on public.imports for select to authenticated using (private.is_member(org_id));
drop policy if exists import_problems_read on public.import_problems;
create policy import_problems_read on public.import_problems for select to authenticated using (private.is_member(org_id));
drop policy if exists dataset_fields_read on public.dataset_fields;
create policy dataset_fields_read on public.dataset_fields for select to authenticated using (private.is_member(org_id));
drop policy if exists items_read on public.items;
create policy items_read on public.items for select to authenticated using (private.is_member(org_id));
drop policy if exists item_parts_read on public.item_parts;
create policy item_parts_read on public.item_parts for select to authenticated using (private.is_member(org_id));

-- ── helpers ──────────────────────────────────────────────────────────────────────────────────────────────────────────

-- A slug from a name: Turkish letters folded, anything else a hyphen, at most 64 characters.
create or replace function private.slugify(p_name text) returns text
language sql immutable set search_path = ''
as $$
  select coalesce(nullif(left(btrim(regexp_replace(
    translate(lower(replace(coalesce(p_name, ''), 'İ', 'i')), 'çğıöşüâîû', 'cgiosuaiu'),
    '[^a-z0-9]+', '-', 'g'), '-'), 64), ''), 'veri-seti')
$$;

create or replace function private.is_date_text(p_value text) returns boolean
language sql immutable set search_path = ''
as $$ select p_value ~ '^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$' $$;

-- Does a value fit a field type? A missing value fits every type.
create or replace function private.field_value_fits(p_type text, p_value jsonb) returns boolean
language sql immutable set search_path = ''
as $$
  select case
    when p_value is null or jsonb_typeof(p_value) = 'null' then true
    when p_type in ('text', 'category') then jsonb_typeof(p_value) = 'string'
    when p_type = 'number' then jsonb_typeof(p_value) = 'number'
    when p_type = 'boolean' then jsonb_typeof(p_value) = 'boolean'
    when p_type = 'date' then jsonb_typeof(p_value) = 'string' and private.is_date_text(p_value #>> '{}')
    when p_type = 'list' then jsonb_typeof(p_value) = 'array'
    else false
  end
$$;

-- The type of a new field from what one import held (docs/product/content-model.md, "Fields"). Short labels repeated
-- across items are categories; anything mixed is text. The company confirms or corrects it once.
create or replace function private.infer_field_type(
  p_present bigint, p_strings bigint, p_numbers bigint, p_booleans bigint, p_lists bigint, p_dates bigint,
  p_distinct bigint, p_max_length integer
) returns text
language sql immutable set search_path = ''
as $$
  select case
    when p_present = 0 then 'text'
    when p_lists = p_present then 'list'
    when p_booleans = p_present then 'boolean'
    when p_numbers = p_present then 'number'
    when p_strings = p_present and p_dates = p_present then 'date'
    when p_strings = p_present and p_distinct <= 50 and coalesce(p_max_length, 0) <= 60 then 'category'
    else 'text'
  end
$$;

-- The first thing wrong with one part of a manifest row, as {code, at}, or null. Mirrors
-- packages/core/src/manifest: the importer checks first, this checks again.
create or replace function private.manifest_part_problem(p_part jsonb, p_at text, p_input boolean) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  v_type text;
  v_key text;
  v_allowed text[];
  v_has_text boolean;
  v_has_path boolean;
begin
  if jsonb_typeof(p_part) is distinct from 'object' then
    return jsonb_build_object('code', 'wrong_type', 'at', p_at);
  end if;
  if not p_part ? 'type' then
    return jsonb_build_object('code', 'missing', 'at', p_at || '.type');
  end if;
  v_type := p_part ->> 'type';
  if jsonb_typeof(p_part -> 'type') <> 'string' or v_type not in ('text', 'image', 'audio', 'video') then
    return jsonb_build_object('code', 'bad_value', 'at', p_at || '.type');
  end if;
  v_allowed := case when v_type = 'text' then array['type', 'text', 'path', 'format'] else array['type', 'path', 'mime'] end;
  if p_input then
    v_allowed := v_allowed || 'role'::text;
  end if;
  for v_key in select jsonb_object_keys(p_part) loop
    if not v_key = any (v_allowed) then
      return jsonb_build_object('code', 'unknown_key', 'at', p_at || '.' || v_key);
    end if;
  end loop;
  if p_input then
    if not p_part ? 'role' then
      return jsonb_build_object('code', 'missing', 'at', p_at || '.role');
    end if;
    if jsonb_typeof(p_part -> 'role') <> 'string' or (p_part ->> 'role') !~ '^[a-z][a-z0-9_]{0,39}$' then
      return jsonb_build_object('code', 'bad_value', 'at', p_at || '.role');
    end if;
  end if;
  v_has_text := p_part ? 'text';
  v_has_path := p_part ? 'path';
  if v_type = 'text' then
    if v_has_text = v_has_path then
      return jsonb_build_object('code', 'bad_value', 'at', p_at);
    end if;
    if v_has_text then
      if jsonb_typeof(p_part -> 'text') <> 'string' then
        return jsonb_build_object('code', 'wrong_type', 'at', p_at || '.text');
      end if;
      if length(p_part ->> 'text') > 20000 then
        return jsonb_build_object('code', 'too_long', 'at', p_at || '.text');
      end if;
    end if;
    if p_part ? 'format' and (jsonb_typeof(p_part -> 'format') <> 'string' or (p_part ->> 'format') not in ('plain', 'markdown', 'code')) then
      return jsonb_build_object('code', 'bad_value', 'at', p_at || '.format');
    end if;
  elsif not v_has_path then
    return jsonb_build_object('code', 'missing', 'at', p_at || '.path');
  end if;
  if v_has_path then
    if jsonb_typeof(p_part -> 'path') <> 'string' then
      return jsonb_build_object('code', 'wrong_type', 'at', p_at || '.path');
    end if;
    if not private.is_storage_key(p_part ->> 'path') then
      return jsonb_build_object('code', 'bad_path', 'at', p_at || '.path');
    end if;
  end if;
  if p_part ? 'mime' and (jsonb_typeof(p_part -> 'mime') <> 'string' or (p_part ->> 'mime') !~ '^(image|audio|video|text)/[A-Za-z0-9.+-]+$') then
    return jsonb_build_object('code', 'bad_value', 'at', p_at || '.mime');
  end if;
  return null;
end $$;

-- The first thing wrong with a manifest row (a parsed line plus its `line` number), as {code, at}, or null.
create or replace function private.manifest_row_problem(p_row jsonb) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  v_key text;
  v_value jsonb;
  v_element jsonb;
  v_slot text;
  v_problem jsonb;
  i integer;
begin
  if jsonb_typeof(p_row) is distinct from 'object' then
    return jsonb_build_object('code', 'not_an_object');
  end if;
  for v_key in select jsonb_object_keys(p_row) loop
    if v_key not in ('line', 'id', 'case', 'variant', 'output', 'inputs', 'fields') then
      return jsonb_build_object('code', 'unknown_key', 'at', v_key);
    end if;
  end loop;

  if not p_row ? 'id' then
    return jsonb_build_object('code', 'missing', 'at', 'id');
  end if;
  if jsonb_typeof(p_row -> 'id') <> 'string' then
    return jsonb_build_object('code', 'wrong_type', 'at', 'id');
  end if;
  if length(p_row ->> 'id') > 200 then
    return jsonb_build_object('code', 'too_long', 'at', 'id');
  end if;
  if btrim(p_row ->> 'id') = '' then
    return jsonb_build_object('code', 'bad_value', 'at', 'id');
  end if;
  foreach v_key in array array['case', 'variant'] loop
    if p_row ? v_key then
      if jsonb_typeof(p_row -> v_key) <> 'string' then
        return jsonb_build_object('code', 'wrong_type', 'at', v_key);
      end if;
      if length(p_row ->> v_key) > (case when v_key = 'case' then 200 else 100 end) then
        return jsonb_build_object('code', 'too_long', 'at', v_key);
      end if;
      if btrim(p_row ->> v_key) = '' then
        return jsonb_build_object('code', 'bad_value', 'at', v_key);
      end if;
    end if;
  end loop;

  foreach v_slot in array array['output', 'inputs'] loop
    if p_row ? v_slot then
      if jsonb_typeof(p_row -> v_slot) <> 'array' then
        return jsonb_build_object('code', 'wrong_type', 'at', v_slot);
      end if;
      if jsonb_array_length(p_row -> v_slot) > 32 then
        return jsonb_build_object('code', 'bad_value', 'at', v_slot);
      end if;
      i := 0;
      for v_element in select e from jsonb_array_elements(p_row -> v_slot) e loop
        v_problem := private.manifest_part_problem(v_element, v_slot || '.' || i, v_slot = 'inputs');
        if v_problem is not null then
          return v_problem;
        end if;
        i := i + 1;
      end loop;
    end if;
  end loop;

  if p_row ? 'fields' then
    if jsonb_typeof(p_row -> 'fields') <> 'object' then
      return jsonb_build_object('code', 'wrong_type', 'at', 'fields');
    end if;
    if (select count(*) from jsonb_object_keys(p_row -> 'fields')) > 100 then
      return jsonb_build_object('code', 'bad_value', 'at', 'fields');
    end if;
    for v_key, v_value in select * from jsonb_each(p_row -> 'fields') loop
      if v_key !~ '^[A-Za-z_][A-Za-z0-9_.-]{0,63}$' then
        return jsonb_build_object('code', 'bad_value', 'at', 'fields.' || v_key);
      end if;
      if jsonb_typeof(v_value) = 'object' then
        return jsonb_build_object('code', 'bad_value', 'at', 'fields.' || v_key);
      end if;
      if jsonb_typeof(v_value) = 'string' and length(v_value #>> '{}') > 2000 then
        return jsonb_build_object('code', 'too_long', 'at', 'fields.' || v_key);
      end if;
      if jsonb_typeof(v_value) = 'array' then
        if jsonb_array_length(v_value) > 100 then
          return jsonb_build_object('code', 'bad_value', 'at', 'fields.' || v_key);
        end if;
        for v_element in select e from jsonb_array_elements(v_value) e loop
          if jsonb_typeof(v_element) in ('object', 'array') or (jsonb_typeof(v_element) = 'string' and length(v_element #>> '{}') > 2000) then
            return jsonb_build_object('code', 'bad_value', 'at', 'fields.' || v_key);
          end if;
        end loop;
      end if;
    end loop;
  end if;
  return null;
end $$;

create or replace function private.import_problem_codes() returns text[]
language sql immutable set search_path = ''
as $$ select array['encoding', 'json', 'not_an_object', 'line_too_long', 'unknown_key', 'missing', 'wrong_type', 'bad_path',
  'too_long', 'bad_value', 'duplicate_id', 'type_mismatch'] $$;

-- ── what the console calls: datasets ─────────────────────────────────────────────────────────────────────────────────

create or replace function public.console_datasets(p_org uuid)
returns table (id uuid, connection_id uuid, connection_name text, slug text, name text, item_count bigint, last_import jsonb, created_at timestamptz)
language plpgsql stable set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.is_member(p_org) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select d.id, d.connection_id, c.name, d.slug, d.name,
      (select count(*) from public.items i where i.dataset_id = d.id),
      (select jsonb_build_object('label', m.label, 'status', m.status, 'counts', m.counts, 'started_at', m.started_at)
       from public.imports m where m.dataset_id = d.id order by m.started_at desc limit 1),
      d.created_at
    from public.datasets d join public.connections c on c.id = d.connection_id
    where d.org_id = p_org
    order by lower(d.name), d.id;
end $$;

create or replace function public.console_dataset(p_id uuid)
returns table (id uuid, org_id uuid, connection_id uuid, connection_name text, connection_prefix text, slug text, name text, item_count bigint, created_at timestamptz)
language sql stable set search_path = ''
as $$
  select d.id, d.org_id, d.connection_id, c.name, c.prefix, d.slug, d.name,
    (select count(*) from public.items i where i.dataset_id = d.id), d.created_at
  from public.datasets d join public.connections c on c.id = d.connection_id
  where d.id = p_id
$$;

-- Create a dataset on a connection of the same organization. Editors and up. The slug comes from the name and is made
-- unique with a number when it is taken.
create or replace function public.console_dataset_create(p_org uuid, p_connection uuid, p_name text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_base text := private.slugify(p_name);
  v_slug text := private.slugify(p_name);
  v_id uuid;
  n integer := 1;
begin
  if not private.has_role(p_org, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.connections c where c.id = p_connection and c.org_id = p_org) then
    raise exception 'no such connection' using errcode = 'P0002';
  end if;
  while exists (select 1 from public.datasets d where d.org_id = p_org and d.slug = v_slug) loop
    n := n + 1;
    v_slug := left(v_base, 60) || '-' || n;
  end loop;
  insert into public.datasets (org_id, connection_id, slug, name, created_by)
  values (p_org, p_connection, v_slug, v_name, auth.uid())
  returning id into v_id;
  perform private.audit(p_org, 'dataset.created', v_id::text, jsonb_build_object('name', v_name));
  return v_id;
end $$;

-- ── what the console calls: imports ──────────────────────────────────────────────────────────────────────────────────

-- Open an import. Editors and up. An import that has been silent for 15 minutes (the browser was closed) counts as
-- failed and no longer blocks a new one.
create or replace function public.console_import_begin(p_dataset uuid, p_label text, p_source text, p_source_ref text, p_source_size bigint) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
  v_id uuid;
begin
  select d.org_id into v_org from public.datasets d where d.id = p_dataset;
  if v_org is null or not private.has_role(v_org, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.imports set status = 'failed', finished_at = now()
  where dataset_id = p_dataset and status = 'running' and updated_at < now() - interval '15 minutes';
  if exists (select 1 from public.imports m where m.dataset_id = p_dataset and m.status = 'running') then
    raise exception 'an import is running' using errcode = '55006';
  end if;
  insert into public.imports (org_id, dataset_id, label, source, source_ref, source_size, created_by)
  values (v_org, p_dataset, btrim(coalesce(p_label, '')), p_source, p_source_ref, p_source_size, auth.uid())
  returning id into v_id;
  perform private.audit(v_org, 'import.started', v_id::text, jsonb_build_object('dataset', p_dataset, 'source', p_source));
  return v_id;
end $$;

create or replace function public.console_import(p_id uuid)
returns table (id uuid, org_id uuid, dataset_id uuid, label text, source text, source_ref text, source_size bigint, status text, cursor jsonb, counts jsonb, started_at timestamptz, finished_at timestamptz)
language sql stable set search_path = ''
as $$
  select m.id, m.org_id, m.dataset_id, m.label, m.source, m.source_ref, m.source_size, m.status, m.cursor, m.counts, m.started_at, m.finished_at
  from public.imports m where m.id = p_id
$$;

create or replace function public.console_imports(p_dataset uuid)
returns table (id uuid, label text, source text, source_ref text, status text, counts jsonb, started_at timestamptz, finished_at timestamptz)
language sql stable set search_path = ''
as $$
  select m.id, m.label, m.source, m.source_ref, m.status, m.counts, m.started_at, m.finished_at
  from public.imports m where m.dataset_id = p_dataset
  order by m.started_at desc limit 50
$$;

create or replace function public.console_import_problems(p_import uuid)
returns table (line integer, code text, at text)
language sql stable set search_path = ''
as $$ select p.line, p.code, p.at from public.import_problems p where p.import_id = p_import order by p.line, p.id limit 1000 $$;

-- One batch of an import: at most 1,000 parsed rows, the problems the importer found in lines it could not parse, and
-- where it got to. Editors and up, while the import runs. Each row is checked again; a new external id adds an item, a
-- known one replaces the item's parts and fields; the same id twice in one import is a problem on the later line.
-- Returns the import's counts so far.
create or replace function public.console_import_items(p_import uuid, p_rows jsonb, p_problems jsonb, p_cursor jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  m public.imports;
  v_prefix text;
  v_row jsonb;
  v_problem jsonb;
  v_line integer;
  v_item uuid;
  v_previous uuid;
  v_inserted boolean;
  v_part jsonb;
  v_slot text;
  v_key text;
  v_value jsonb;
  v_mismatch boolean;
  v_kept integer;
  i integer;
  c_imported integer := 0;
  c_updated integer := 0;
  c_rejected integer := 0;
  c_mismatched integer := 0;
begin
  select * into m from public.imports where id = p_import for update;
  if m.id is null or not private.has_role(m.org_id, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if m.status <> 'running' then
    raise exception 'the import is not running' using errcode = '55006';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 1000
     or jsonb_typeof(p_problems) is distinct from 'array' or jsonb_array_length(p_problems) > 1000
     or jsonb_typeof(p_cursor -> 'bytes') is distinct from 'number' or jsonb_typeof(p_cursor -> 'lines') is distinct from 'number'
     or (p_cursor ->> 'bytes')::bigint < (m.cursor ->> 'bytes')::bigint or (p_cursor ->> 'bytes')::bigint > m.source_size then
    raise exception 'a batch has rows, problems and a cursor that moves forward' using errcode = '22023';
  end if;

  select c.prefix into v_prefix from public.datasets d join public.connections c on c.id = d.connection_id where d.id = m.dataset_id;
  select count(*) into v_kept from public.import_problems where import_id = p_import;

  -- Lines the importer could not parse.
  for v_problem in select e from jsonb_array_elements(p_problems) e loop
    if not coalesce((v_problem ->> 'code') = any (private.import_problem_codes()), false)
       or jsonb_typeof(v_problem -> 'line') is distinct from 'number' or (v_problem ->> 'line')::integer < 1 then
      raise exception 'a problem has a line and a known code' using errcode = '22023';
    end if;
    c_rejected := c_rejected + 1;
    if v_kept < 1000 then
      insert into public.import_problems (import_id, org_id, line, code, at)
      values (p_import, m.org_id, (v_problem ->> 'line')::integer, v_problem ->> 'code', left(v_problem ->> 'at', 200));
      v_kept := v_kept + 1;
    end if;
  end loop;

  for v_row in select e from jsonb_array_elements(p_rows) e loop
    v_line := case when jsonb_typeof(v_row -> 'line') = 'number' then greatest(1, (v_row ->> 'line')::integer) else 1 end;
    v_problem := private.manifest_row_problem(v_row);
    -- The folder and the path together must still be a key the bucket can hold.
    if v_problem is null then
      for v_slot in select unnest(array['output', 'inputs']) loop
        i := 0;
        for v_part in select e from jsonb_array_elements(coalesce(v_row -> v_slot, '[]')) e loop
          if v_part ? 'path' and length(v_prefix || '/' || (v_part ->> 'path')) > 1024 then
            v_problem := jsonb_build_object('code', 'bad_path', 'at', v_slot || '.' || i || '.path');
          end if;
          i := i + 1;
        end loop;
      end loop;
    end if;
    if v_problem is null then
      select it.import_id into v_previous from public.items it where it.dataset_id = m.dataset_id and it.external_id = v_row ->> 'id';
      if found and v_previous = p_import then
        v_problem := jsonb_build_object('code', 'duplicate_id');
      end if;
    end if;
    if v_problem is not null then
      c_rejected := c_rejected + 1;
      if v_kept < 1000 then
        insert into public.import_problems (import_id, org_id, line, code, at) values (p_import, m.org_id, v_line, v_problem ->> 'code', v_problem ->> 'at');
        v_kept := v_kept + 1;
      end if;
      continue;
    end if;

    insert into public.items as it (org_id, dataset_id, import_id, external_id, case_key, variant, fields)
    values (m.org_id, m.dataset_id, p_import, v_row ->> 'id', v_row ->> 'case', v_row ->> 'variant', coalesce(v_row -> 'fields', '{}'))
    on conflict (dataset_id, external_id) do update
      set import_id = excluded.import_id, case_key = excluded.case_key, variant = excluded.variant, fields = excluded.fields, updated_at = now()
    returning it.id, (it.xmax = 0) into v_item, v_inserted;
    if v_inserted then
      c_imported := c_imported + 1;
    else
      c_updated := c_updated + 1;
      delete from public.item_parts where item_id = v_item;
    end if;

    for v_slot in select unnest(array['output', 'inputs']) loop
      i := 0;
      for v_part in select e from jsonb_array_elements(coalesce(v_row -> v_slot, '[]')) e loop
        insert into public.item_parts (item_id, org_id, slot, position, role, modality, storage_key, text_content, text_format, mime)
        values (
          v_item, m.org_id, case when v_slot = 'output' then 'output' else 'input' end, i,
          case when v_slot = 'inputs' then v_part ->> 'role' end, v_part ->> 'type',
          case when v_part ? 'path' then v_prefix || '/' || (v_part ->> 'path') end,
          v_part ->> 'text', v_part ->> 'format', v_part ->> 'mime'
        );
        i := i + 1;
      end loop;
    end loop;

    -- A value that does not fit its field's known type is kept and reported.
    v_mismatch := false;
    for v_key, v_value in select * from jsonb_each(coalesce(v_row -> 'fields', '{}')) loop
      if exists (select 1 from public.dataset_fields f where f.dataset_id = m.dataset_id and f.key = v_key and not private.field_value_fits(f.type, v_value)) then
        v_mismatch := true;
        if v_kept < 1000 then
          insert into public.import_problems (import_id, org_id, line, code, at) values (p_import, m.org_id, v_line, 'type_mismatch', 'fields.' || v_key);
          v_kept := v_kept + 1;
        end if;
      end if;
    end loop;
    if v_mismatch then
      c_mismatched := c_mismatched + 1;
    end if;
  end loop;

  update public.imports set
    cursor = jsonb_build_object('bytes', (p_cursor ->> 'bytes')::bigint, 'lines', (p_cursor ->> 'lines')::bigint, 'skipping', coalesce((p_cursor ->> 'skipping')::boolean, false)),
    counts = counts || jsonb_build_object(
      'lines', greatest((counts ->> 'lines')::bigint, (p_cursor ->> 'lines')::bigint),
      'imported', (counts ->> 'imported')::bigint + c_imported,
      'updated', (counts ->> 'updated')::bigint + c_updated,
      'rejected', (counts ->> 'rejected')::bigint + c_rejected,
      'mismatched', (counts ->> 'mismatched')::bigint + c_mismatched
    ),
    updated_at = now()
  where id = p_import
  returning counts into v_problem;
  return v_problem;
end $$;

-- Close an import that read the whole manifest: infer the type of every field seen for the first time, refresh the
-- distinct counts, and count file paths that carry a variant label (a blind study would show it in the link).
create or replace function public.console_import_finish(p_import uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  m public.imports;
  v_blind bigint;
  v_counts jsonb;
begin
  select * into m from public.imports where id = p_import for update;
  if m.id is null or not private.has_role(m.org_id, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if m.status <> 'running' then
    raise exception 'the import is not running' using errcode = '55006';
  end if;

  insert into public.dataset_fields (dataset_id, org_id, key, type)
  select m.dataset_id, m.org_id, s.key,
    private.infer_field_type(s.present, s.strings, s.numbers, s.booleans, s.lists, s.dates, s.distinct_values, s.max_length)
  from (
    select e.key,
      count(*) filter (where jsonb_typeof(e.value) <> 'null') as present,
      count(*) filter (where jsonb_typeof(e.value) = 'string') as strings,
      count(*) filter (where jsonb_typeof(e.value) = 'number') as numbers,
      count(*) filter (where jsonb_typeof(e.value) = 'boolean') as booleans,
      count(*) filter (where jsonb_typeof(e.value) = 'array') as lists,
      count(*) filter (where jsonb_typeof(e.value) = 'string' and private.is_date_text(e.value #>> '{}')) as dates,
      count(distinct e.value) filter (where jsonb_typeof(e.value) <> 'null') as distinct_values,
      max(length(e.value #>> '{}')) filter (where jsonb_typeof(e.value) = 'string') as max_length
    from public.items i, jsonb_each(i.fields) e
    where i.import_id = p_import
    group by e.key
  ) s
  on conflict (dataset_id, key) do nothing;

  update public.dataset_fields f set
    distinct_count = s.n, is_dimension = s.n between 1 and 50, updated_at = now()
  from (
    select e.key, count(distinct e.value) filter (where jsonb_typeof(e.value) <> 'null') as n
    from public.items i, jsonb_each(i.fields) e where i.dataset_id = m.dataset_id group by e.key
  ) s
  where f.dataset_id = m.dataset_id and f.key = s.key;

  select count(*) into v_blind
  from public.item_parts p join public.items i on i.id = p.item_id
  where i.import_id = p_import and p.storage_key is not null
    and exists (
      select 1 from (select distinct v.variant from public.items v where v.dataset_id = m.dataset_id and length(v.variant) >= 3) labels
      where strpos(lower(p.storage_key), lower(labels.variant)) > 0
    );

  update public.imports set status = 'done', finished_at = now(), updated_at = now(),
    counts = counts || jsonb_build_object('blind', v_blind)
  where id = p_import
  returning counts into v_counts;
  perform private.audit(m.org_id, 'import.finished', p_import::text, v_counts);
  return v_counts;
end $$;

-- Give up on an import (the manifest could not be read). Editors and up. What was written stays.
create or replace function public.console_import_fail(p_import uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
begin
  select m.org_id into v_org from public.imports m where m.id = p_import;
  if v_org is null or not private.has_role(v_org, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.imports set status = 'failed', finished_at = now(), updated_at = now() where id = p_import and status = 'running';
end $$;

-- ── what the console calls: fields and items ─────────────────────────────────────────────────────────────────────────

create or replace function public.console_fields(p_dataset uuid)
returns table (key text, type text, visibility text, confirmed boolean, label text, distinct_count integer, is_dimension boolean)
language sql stable set search_path = ''
as $$
  select f.key, f.type, f.visibility, f.confirmed, f.label, f.distinct_count, f.is_dimension
  from public.dataset_fields f where f.dataset_id = p_dataset order by f.key
$$;

-- Confirm or correct fields: [{key, type, visibility, label}]. Editors and up. Every key must exist.
create or replace function public.console_fields_confirm(p_dataset uuid, p_fields jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
  v_field jsonb;
begin
  select d.org_id into v_org from public.datasets d where d.id = p_dataset;
  if v_org is null or not private.has_role(v_org, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if jsonb_typeof(p_fields) is distinct from 'array' or jsonb_array_length(p_fields) > 200 then
    raise exception 'a list of fields' using errcode = '22023';
  end if;
  for v_field in select e from jsonb_array_elements(p_fields) e loop
    update public.dataset_fields set
      type = v_field ->> 'type',
      visibility = v_field ->> 'visibility',
      label = nullif(btrim(coalesce(v_field ->> 'label', '')), ''),
      confirmed = true,
      updated_at = now()
    where dataset_id = p_dataset and key = v_field ->> 'key';
    if not found then
      raise exception 'no such field' using errcode = 'P0002';
    end if;
  end loop;
  perform private.audit(v_org, 'fields.confirmed', p_dataset::text, jsonb_build_object('count', jsonb_array_length(p_fields)));
end $$;

-- Items of a dataset with their parts, in external id order, after `p_after`, for the console preview. Any member.
create or replace function public.console_items(p_dataset uuid, p_after text, p_limit integer) returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(row order by row ->> 'id'), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'id', i.external_id, 'case', i.case_key, 'variant', i.variant, 'fields', i.fields,
      'parts', coalesce((
        select jsonb_agg(jsonb_build_object('slot', p.slot, 'position', p.position, 'role', p.role, 'modality', p.modality,
          'storage_key', p.storage_key, 'text', p.text_content, 'format', p.text_format, 'mime', p.mime) order by p.slot desc, p.position)
        from public.item_parts p where p.item_id = i.id
      ), '[]'::jsonb)
    ) as row
    from public.items i
    where i.dataset_id = p_dataset and (p_after is null or i.external_id > p_after)
    order by i.external_id
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
  ) page
$$;

-- ── a connection in use keeps its place ──────────────────────────────────────────────────────────────────────────────

-- As in 0003, and: a connection used by a dataset keeps its bucket, region and folder, since the dataset's file keys
-- were written under them.
create or replace function public.console_connection_save(
  p_org uuid, p_id uuid, p_name text, p_bucket text, p_region text, p_prefix text, p_role_arn text
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_name text := btrim(coalesce(p_name, ''));
  v_bucket text := lower(btrim(coalesce(p_bucket, '')));
  v_region text := btrim(coalesce(p_region, ''));
  v_prefix text := regexp_replace(btrim(coalesce(p_prefix, '')), '/+$', '');
  v_role text := nullif(btrim(coalesce(p_role_arn, '')), '');
begin
  if not private.has_role(p_org, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  if p_id is null then
    insert into public.connections (org_id, name, bucket, region, prefix, role_arn, created_by)
    values (p_org, v_name, v_bucket, v_region, v_prefix, v_role, auth.uid())
    returning id into v_id;
    perform private.audit(p_org, 'connection.created', v_id::text, jsonb_build_object('name', v_name));
    return v_id;
  end if;

  if exists (
    select 1 from public.connections c join public.datasets d on d.connection_id = c.id
    where c.id = p_id and c.org_id = p_org and (c.bucket, c.region, c.prefix) is distinct from (v_bucket, v_region, v_prefix)
  ) then
    raise exception 'a dataset uses this connection' using errcode = '55006';
  end if;

  update public.connections c set
    name = v_name, bucket = v_bucket, region = v_region, prefix = v_prefix, role_arn = v_role, updated_at = now(),
    last_check = case when (c.bucket, c.region, c.prefix) is distinct from (v_bucket, v_region, v_prefix) then null else c.last_check end,
    checked_at = case when (c.bucket, c.region, c.prefix) is distinct from (v_bucket, v_region, v_prefix) then null else c.checked_at end
  where c.id = p_id and c.org_id = p_org
  returning c.id into v_id;
  if v_id is null then
    raise exception 'no such connection' using errcode = 'P0002';
  end if;
  perform private.audit(p_org, 'connection.updated', v_id::text, jsonb_build_object('name', v_name));
  return v_id;
end $$;

-- ── grants ───────────────────────────────────────────────────────────────────────────────────────────────────────────

revoke all on public.datasets, public.imports, public.import_problems, public.dataset_fields, public.items, public.item_parts
  from public, anon, authenticated;
grant select on public.datasets, public.imports, public.import_problems, public.dataset_fields, public.items, public.item_parts
  to authenticated;
revoke all on sequence public.import_problems_id_seq from public, anon, authenticated;

revoke execute on function
  public.console_datasets(uuid), public.console_dataset(uuid), public.console_dataset_create(uuid, uuid, text),
  public.console_import_begin(uuid, text, text, text, bigint), public.console_import(uuid), public.console_imports(uuid),
  public.console_import_problems(uuid), public.console_import_items(uuid, jsonb, jsonb, jsonb),
  public.console_import_finish(uuid), public.console_import_fail(uuid),
  public.console_fields(uuid), public.console_fields_confirm(uuid, jsonb), public.console_items(uuid, text, integer),
  private.slugify(text), private.is_date_text(text), private.field_value_fits(text, jsonb),
  private.infer_field_type(bigint, bigint, bigint, bigint, bigint, bigint, bigint, integer),
  private.manifest_part_problem(jsonb, text, boolean), private.manifest_row_problem(jsonb), private.import_problem_codes()
from public, anon, authenticated;

grant execute on function
  public.console_datasets(uuid), public.console_dataset(uuid), public.console_dataset_create(uuid, uuid, text),
  public.console_import_begin(uuid, text, text, text, bigint), public.console_import(uuid), public.console_imports(uuid),
  public.console_import_problems(uuid), public.console_import_items(uuid, jsonb, jsonb, jsonb),
  public.console_import_finish(uuid), public.console_import_fail(uuid),
  public.console_fields(uuid), public.console_fields_confirm(uuid, jsonb), public.console_items(uuid, text, integer)
to authenticated;
