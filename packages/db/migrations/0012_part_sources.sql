-- 0012 Files from several buckets in one dataset (D-040; task P1A-16). A dataset still has its own connection, and a
-- manifest path relative to it still lands there; a path may also be a full address (`s3://bucket/key`, later
-- `gs://bucket/key`) that another connection of the organization covers. Every file part now keeps its connection, so
-- one A/B task can show a variant from one bucket beside a variant from another, even when both have the same key.
--
-- Media follows the part: the console asks under the part's connection, the desk names it as `source`
-- (`desk_media_grant(task, key, source)`). The study check warns when variants come from different connections: a
-- reviewer could tell the sides apart by the address of a link. The functions below are 0004's, 0006's, 0007's and
-- 0008's with the part's connection added; what changed is marked.

-- ── every file part knows its connection ─────────────────────────────────────────────────────────────────────────────

alter table public.item_parts add column if not exists connection_id uuid;
update public.item_parts p set connection_id = d.connection_id
from public.items i join public.datasets d on d.id = i.dataset_id
where i.id = p.item_id and p.storage_key is not null and p.connection_id is null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'item_parts_connection_fk') then
    -- A connection a file is in is not removed; checked at commit, so removing the organization is not stopped half-way.
    alter table public.item_parts add constraint item_parts_connection_fk
      foreign key (connection_id, org_id) references public.connections (id, org_id) on delete no action deferrable initially deferred;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'item_parts_source_check') then
    alter table public.item_parts add constraint item_parts_source_check check ((storage_key is null) = (connection_id is null));
  end if;
end $$;
create index if not exists item_parts_connection_idx on public.item_parts (connection_id) where connection_id is not null;

-- A line may now be refused for `no_source` too.
alter table public.import_problems drop constraint if exists import_problems_code_check;
alter table public.import_problems add constraint import_problems_code_check check (code in ('encoding', 'json', 'not_an_object',
  'line_too_long', 'unknown_key', 'missing', 'wrong_type', 'bad_path', 'too_long', 'bad_value', 'duplicate_id', 'type_mismatch',
  'no_source'));

-- ── where a manifest path points ─────────────────────────────────────────────────────────────────────────────────────

-- A full address, as core's `parseStoragePath` reads it: {provider, bucket, key}, or null.
create or replace function private.storage_address(p_path text) returns jsonb
language sql immutable set search_path = ''
as $$
  select case when x.m is not null and x.m[2] ~ '^[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]$' and position('..' in x.m[2]) = 0
      and private.is_storage_key(x.m[3])
    then jsonb_build_object('provider', case x.m[1] when 'gs' then 'gcs' else 's3' end, 'bucket', x.m[2], 'key', x.m[3]) end
  from (select regexp_match(p_path, '^(s3|gs)://([^/]*)/(.*)$') as m) x
$$;

-- The connection and full key a manifest path names: relative to the dataset's connection, or an address the
-- organization's connection of that provider and bucket covers (the deepest folder wins). Null when none does.
create or replace function private.part_source(p_org uuid, p_connection uuid, p_path text) returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  v_address jsonb := private.storage_address(p_path);
  c public.connections;
begin
  if v_address is null then
    select * into c from public.connections where id = p_connection and org_id = p_org;
    if c.id is null or not private.is_storage_key(p_path) or length(c.prefix || '/' || p_path) > 1024 then
      return null;
    end if;
    return jsonb_build_object('connection', c.id, 'key', c.prefix || '/' || p_path);
  end if;
  select * into c from public.connections x
  where x.org_id = p_org and x.provider = v_address ->> 'provider' and x.bucket = v_address ->> 'bucket'
    and private.is_under_prefix(v_address ->> 'key', x.prefix)
  order by length(x.prefix) desc, x.id
  limit 1;
  if c.id is null then
    return null;
  end if;
  return jsonb_build_object('connection', c.id, 'key', v_address ->> 'key');
end $$;

-- 0004's, and a full address is a path too.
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
    if not private.is_storage_key(p_part ->> 'path') and private.storage_address(p_part ->> 'path') is null then
      return jsonb_build_object('code', 'bad_path', 'at', p_at || '.path');
    end if;
  end if;
  if p_part ? 'mime' and (jsonb_typeof(p_part -> 'mime') <> 'string' or (p_part ->> 'mime') !~ '^(image|audio|video|text)/[A-Za-z0-9.+-]+$') then
    return jsonb_build_object('code', 'bad_value', 'at', p_at || '.mime');
  end if;
  return null;
end $$;

-- 0004's, and `no_source`: an address no connection of the organization covers.
create or replace function private.import_problem_codes() returns text[]
language sql immutable set search_path = ''
as $$ select array['encoding', 'json', 'not_an_object', 'line_too_long', 'unknown_key', 'missing', 'wrong_type', 'bad_path',
  'too_long', 'bad_value', 'duplicate_id', 'type_mismatch', 'no_source'] $$;

-- 0004's, and each file's connection is resolved from its path (relative, or a full address).
create or replace function public.console_import_items(p_import uuid, p_rows jsonb, p_problems jsonb, p_cursor jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  m public.imports;
  v_connection uuid;
  v_source jsonb;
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

  select d.connection_id into v_connection from public.datasets d where d.id = m.dataset_id;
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
    -- Every file lies in one of the organization's connections: a path relative to the dataset's own, its folder and
    -- the path still a key the bucket can hold, or a full address another connection covers (D-040).
    if v_problem is null then
      for v_slot in select unnest(array['output', 'inputs']) loop
        i := 0;
        for v_part in select e from jsonb_array_elements(coalesce(v_row -> v_slot, '[]')) e loop
          if v_problem is null and v_part ? 'path' and private.part_source(m.org_id, v_connection, v_part ->> 'path') is null then
            v_problem := jsonb_build_object('code', case when private.storage_address(v_part ->> 'path') is null then 'bad_path' else 'no_source' end,
              'at', v_slot || '.' || i || '.path');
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
        v_source := case when v_part ? 'path' then private.part_source(m.org_id, v_connection, v_part ->> 'path') end;
        insert into public.item_parts (item_id, org_id, slot, position, role, modality, storage_key, connection_id, text_content, text_format, mime)
        values (
          v_item, m.org_id, case when v_slot = 'output' then 'output' else 'input' end, i,
          case when v_slot = 'inputs' then v_part ->> 'role' end, v_part ->> 'type',
          v_source ->> 'key', (v_source ->> 'connection')::uuid,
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

-- 0004's, and each part names its connection (`source`).
create or replace function public.console_items(p_dataset uuid, p_after text, p_limit integer) returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(row order by row ->> 'id'), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'id', i.external_id, 'case', i.case_key, 'variant', i.variant, 'fields', i.fields,
      'parts', coalesce((
        select jsonb_agg(jsonb_build_object('slot', p.slot, 'position', p.position, 'role', p.role, 'modality', p.modality,
          'storage_key', p.storage_key, 'source', p.connection_id, 'text', p.text_content, 'format', p.text_format, 'mime', p.mime) order by p.slot desc, p.position)
        from public.item_parts p where p.item_id = i.id
      ), '[]'::jsonb)
    ) as row
    from public.items i
    where i.dataset_id = p_dataset and (p_after is null or i.external_id > p_after)
    order by i.external_id
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
  ) page
$$;

-- 0004's, and a connection any file is in keeps its bucket, region and folder, not only a dataset's own.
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
    select 1 from public.connections c
    where c.id = p_id and c.org_id = p_org and (c.bucket, c.region, c.prefix) is distinct from (v_bucket, v_region, v_prefix)
      and (exists (select 1 from public.datasets d where d.connection_id = c.id)
        or exists (select 1 from public.item_parts p where p.connection_id = c.id))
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

-- ── what the desk and the console are given ──────────────────────────────────────────────────────────────────────────

-- 0007's, and each part names its connection (`source`): an opaque id, which tells nothing a link's address does not.
create or replace function private.desk_parts(p_item uuid, p_slot text, p_inputs jsonb) returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'modality', p.modality, 'key', p.storage_key, 'source', p.connection_id, 'text', p.text_content, 'format', p.text_format, 'mime', p.mime, 'role', p.role))
    order by p.position), '[]')
  from public.item_parts p
  where p.item_id = p_item and p.slot = p_slot
    and (p_slot = 'output' or p_inputs = '"all"' or (jsonb_typeof(p_inputs) = 'array' and p_inputs ? p.role))
$$;

-- 0007's, and the reference names its connection.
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

-- 0007's, and the reference names its connection.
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
        'modality', p.modality, 'key', p.storage_key, 'source', p.connection_id, 'text', p.text_content, 'format', p.text_format, 'mime', p.mime, 'role', p.role))
      from public.item_parts p
      where p.item_id = p_item_a and p.slot = 'input' and p.role = p_form -> 'reference' ->> 'role'
      order by p.position limit 1))
$$;

-- ── media follows the part ───────────────────────────────────────────────────────────────────────────────────────────

-- 0007's, and the file's connection is the part's: the key a part of the task the desk shows, in `source` when given.
-- Two parts with the same key in two connections need `source`; without it neither is granted.
drop function if exists public.desk_media_grant(uuid, text);
create or replace function public.desk_media_grant(p_task uuid, p_key text, p_source uuid default null) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  t public.tasks%rowtype;
  s public.studies%rowtype;
  v_form jsonb;
  c public.connections%rowtype;
  v_sources uuid[];
begin
  select * into t from public.tasks where id = p_task;
  s := private.desk_study(t.study_id);
  if t.id is null or s.id is null or s.status not in ('published', 'paused')
    or not exists (select 1 from public.assignments a where a.task_id = t.id and a.user_id = auth.uid()) then
    return null;
  end if;
  select f.definition into v_form from public.forms f where f.id = s.form_id;
  v_sources := array(
    select distinct p.connection_id from public.task_items ti join public.item_parts p on p.item_id = ti.item_id
    where ti.task_id = t.id and p.storage_key = p_key and (p_source is null or p.connection_id = p_source)
      and (p.slot = 'output'
        or (ti.slot = 0 and p.slot = 'input' and (v_form -> 'show' -> 'inputs' = '"all"'
          or (jsonb_typeof(v_form -> 'show' -> 'inputs') = 'array' and v_form -> 'show' -> 'inputs' ? p.role)
          or p.role = v_form -> 'reference' ->> 'role'))));
  if cardinality(v_sources) = 1 then
    select x.* into c from public.connections x where x.id = v_sources[1];
  else
    select x.* into c from public.connections x join public.datasets d on d.connection_id = x.id where d.id = s.dataset_id;
  end if;
  return jsonb_build_object(
    'connection', jsonb_build_object('id', c.id, 'bucket', c.bucket, 'region', c.region, 'prefix', c.prefix, 'role_arn', c.role_arn, 'external_id', c.external_id),
    'keys', case when cardinality(v_sources) = 1 then jsonb_build_array(p_key) else '[]'::jsonb end);
end $$;

-- ── the checks and the results ────────────────────────────────────────────────────────────────────────────────────────

-- 0006's, and the warning `mixed_sources`: the compared variants' files lie in different connections.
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
      'no_reference', count(*) filter (where p.reason = 'no_reference')),
    array_remove(coalesce(array_agg(p.item_a) filter (where p.reason is null), '{}') || coalesce(array_agg(p.item_b) filter (where p.reason is null), '{}'), null)
  into v_tasks, v_report, v_planned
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

-- 0008's, and the answers' items name their output's connection.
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

revoke execute on function private.storage_address(text), private.part_source(uuid, uuid, text),
  public.desk_media_grant(uuid, text, uuid)
from public, anon, authenticated;
grant execute on function public.desk_media_grant(uuid, text, uuid) to authenticated;
