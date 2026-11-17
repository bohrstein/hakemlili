-- Hakemli 0005: slices. A slice is a subset of one dataset: a definition while it is a draft, a frozen list of items
-- after (docs/product/studies.md, "Slice").
--
-- `private.slice_select` is the database's selection; packages/core/src/slices/select.ts is the reference, and a test
-- runs both over the same items and compares them id by id. Order: without a sample by external id; with one by
-- md5(seed || ':' || coalesce(case_key, external_id)), then external id, all compared with COLLATE "C".
--
-- Rules followed (docs/engineering/database.md): idempotent; every tenant table has org_id and RLS; clients read,
-- functions write; definer functions check authorization first and have an empty search_path; explicit grants.

-- ── tables ───────────────────────────────────────────────────────────────────────────────────────────────────────────

create table if not exists public.slices (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  dataset_id uuid not null,
  name text not null check (name = btrim(name) and length(name) between 1 and 80),
  definition jsonb not null default '{}' check (jsonb_typeof(definition) = 'object'),
  -- Both set when frozen, both empty while a draft.
  item_count integer check (item_count is null or item_count >= 1),
  frozen_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, org_id),
  unique (dataset_id, name),
  check ((frozen_at is null) = (item_count is null)),
  foreign key (dataset_id, org_id) references public.datasets (id, org_id) on delete cascade
);
create index if not exists slices_dataset_idx on public.slices (dataset_id, created_at desc);

create table if not exists public.slice_items (
  slice_id uuid not null,
  item_id uuid not null,
  org_id uuid not null,
  -- The item's place in the slice: its rank in a sample, else the external id order.
  position integer not null check (position >= 1),
  primary key (slice_id, item_id),
  unique (slice_id, position),
  foreign key (slice_id, org_id) references public.slices (id, org_id) on delete cascade,
  -- An item in a frozen slice is never removed from under it. The check waits for the commit: removing a dataset or an
  -- organization deletes its items before its slices (each cascade is its own statement), and by the commit the slices
  -- and their lists are gone too. Deleting one item still fails, at the commit.
  foreign key (item_id, org_id) references public.items (id, org_id) on delete no action deferrable initially deferred
);
create index if not exists slice_items_item_idx on public.slice_items (item_id);

alter table public.slices enable row level security;
alter table public.slice_items enable row level security;

drop policy if exists slices_read on public.slices;
create policy slices_read on public.slices for select to authenticated using (private.is_member(org_id));
drop policy if exists slice_items_read on public.slice_items;
create policy slice_items_read on public.slice_items for select to authenticated using (private.is_member(org_id));

-- ── helpers ──────────────────────────────────────────────────────────────────────────────────────────────────────────

-- Is this a JSON array of distinct strings of 1..max_length characters, at most max_count of them?
create or replace function private.is_text_list(p_value jsonb, p_max_count integer, p_max_length integer) returns boolean
language sql immutable set search_path = ''
as $$
  select jsonb_typeof(p_value) = 'array'
     and jsonb_array_length(p_value) between 1 and p_max_count
     and not exists (
       select 1 from jsonb_array_elements(p_value) e
       where jsonb_typeof(e) <> 'string' or length(e #>> '{}') not between 1 and p_max_length)
     and (select count(distinct e) from jsonb_array_elements(p_value) e) = jsonb_array_length(p_value)
$$;

-- Is this a value `where` may compare with: text of at most 2,000 characters, a number, true or false, or null?
create or replace function private.is_slice_scalar(p_value jsonb) returns boolean
language sql immutable set search_path = ''
as $$
  select jsonb_typeof(p_value) in ('number', 'boolean', 'null')
      or (jsonb_typeof(p_value) = 'string' and length(p_value #>> '{}') <= 2000)
$$;

-- The first thing wrong with a slice definition, or null. packages/core/src/slices/schema.ts checks the same first.
create or replace function private.slice_definition_problem(p_definition jsonb) returns text
language plpgsql immutable set search_path = ''
as $$
declare
  v_key text;
  v_value jsonb;
  v_sample jsonb;
begin
  if jsonb_typeof(p_definition) is distinct from 'object' then
    return 'not an object';
  end if;
  if exists (select 1 from jsonb_object_keys(p_definition) k where k not in ('where', 'imports', 'variants', 'sample', 'ids')) then
    return 'unknown key';
  end if;
  if p_definition ? 'where' then
    if jsonb_typeof(p_definition -> 'where') <> 'object' or (select count(*) from jsonb_object_keys(p_definition -> 'where')) > 20 then
      return 'where';
    end if;
    for v_key, v_value in select * from jsonb_each(p_definition -> 'where') loop
      if v_key !~ '^[A-Za-z_][A-Za-z0-9_.-]{0,63}$' then
        return 'where key';
      end if;
      if jsonb_typeof(v_value) = 'array' then
        if jsonb_array_length(v_value) not between 1 and 100
           or exists (select 1 from jsonb_array_elements(v_value) e where not private.is_slice_scalar(e))
           or (select count(distinct e) from jsonb_array_elements(v_value) e) <> jsonb_array_length(v_value) then
          return 'where value';
        end if;
      elsif not private.is_slice_scalar(v_value) then
        return 'where value';
      end if;
    end loop;
  end if;
  if p_definition ? 'imports' and not private.is_text_list(p_definition -> 'imports', 50, 80) then
    return 'imports';
  end if;
  if p_definition ? 'variants' and not private.is_text_list(p_definition -> 'variants', 50, 100) then
    return 'variants';
  end if;
  if p_definition ? 'ids' and not private.is_text_list(p_definition -> 'ids', 10000, 200) then
    return 'ids';
  end if;
  if p_definition ? 'sample' then
    v_sample := p_definition -> 'sample';
    if jsonb_typeof(v_sample) <> 'object'
       or exists (select 1 from jsonb_object_keys(v_sample) k where k not in ('size', 'seed', 'perVariant'))
       or jsonb_typeof(v_sample -> 'size') is distinct from 'number'
       or (v_sample ->> 'size') !~ '^[0-9]+$'
       or (v_sample ->> 'size')::numeric not between 1 and 100000
       or jsonb_typeof(v_sample -> 'seed') is distinct from 'string'
       or length(v_sample ->> 'seed') not between 1 and 100
       or (v_sample ? 'perVariant' and jsonb_typeof(v_sample -> 'perVariant') <> 'boolean') then
      return 'sample';
    end if;
  end if;
  return null;
end $$;

-- Does one field of an item match the values asked for? A list field matches when it holds one of them; null matches
-- a missing field. JSON equality: the number 8 is not the text "8".
create or replace function private.slice_field_matches(p_fields jsonb, p_key text, p_wanted jsonb) returns boolean
language sql immutable set search_path = ''
as $$
  select case
    when not (p_fields ? p_key) or jsonb_typeof(p_fields -> p_key) = 'null' then w.v @> '[null]'::jsonb
    when jsonb_typeof(p_fields -> p_key) = 'array' then exists (select 1 from jsonb_array_elements(p_fields -> p_key) e where w.v @> jsonb_build_array(e))
    else w.v @> jsonb_build_array(p_fields -> p_key)
  end
  from (select case when jsonb_typeof(p_wanted) = 'array' then p_wanted else jsonb_build_array(p_wanted) end as v) w
$$;

-- The items a definition selects, in the slice's order. Called by the definer functions below after their checks.
create or replace function private.slice_select(p_dataset uuid, p_definition jsonb)
returns table (item_id uuid, external_id text, slice_position integer)
language sql stable set search_path = ''
as $$
  with matched as (
    select i.id, i.external_id, i.case_key, i.variant
    from public.items i
    left join public.imports m on m.id = i.import_id
    where i.dataset_id = p_dataset
      and case
        when p_definition ? 'ids' then i.external_id in (select jsonb_array_elements_text(p_definition -> 'ids'))
        else (not p_definition ? 'imports' or m.label in (select jsonb_array_elements_text(p_definition -> 'imports')))
         and (not p_definition ? 'variants' or i.variant in (select jsonb_array_elements_text(p_definition -> 'variants')))
         and not exists (
           select 1 from jsonb_each(coalesce(p_definition -> 'where', '{}')) w
           where not private.slice_field_matches(i.fields, w.key, w.value))
      end
  ),
  ranked as (
    select m.*,
      case when p_definition ? 'sample' and not p_definition ? 'ids'
        then md5((p_definition -> 'sample' ->> 'seed') || ':' || coalesce(m.case_key, m.external_id)) end as rank
    from matched m
  ),
  ordered as (
    select r.*,
      row_number() over (order by r.rank collate "C", r.external_id collate "C") as n,
      row_number() over (partition by r.variant order by r.rank collate "C", r.external_id collate "C") as nv
    from ranked r
  ),
  kept as (
    select o.* from ordered o
    where not p_definition ? 'sample' or p_definition ? 'ids'
       or (coalesce((p_definition -> 'sample' ->> 'perVariant')::boolean, false)
           and o.nv <= (p_definition -> 'sample' ->> 'size')::integer)
       or (not coalesce((p_definition -> 'sample' ->> 'perVariant')::boolean, false)
           and o.n <= (p_definition -> 'sample' ->> 'size')::integer)
  )
  select k.id, k.external_id, (row_number() over (order by k.n))::integer from kept k order by k.n
$$;

-- The dataset's organization, if the caller may see it.
create or replace function private.dataset_org(p_dataset uuid) returns uuid
language sql stable security definer set search_path = ''
as $$ select d.org_id from public.datasets d where d.id = p_dataset and private.is_member(d.org_id) $$;

-- ── what the console calls ───────────────────────────────────────────────────────────────────────────────────────────

-- The slices of a dataset, newest first. Any member (row-level security filters the rows).
create or replace function public.console_slices(p_dataset uuid)
returns table (id uuid, name text, definition jsonb, item_count integer, frozen_at timestamptz, created_at timestamptz)
language sql stable set search_path = ''
as $$
  select s.id, s.name, s.definition, s.item_count, s.frozen_at, s.created_at
  from public.slices s where s.dataset_id = p_dataset order by s.created_at desc, s.name
$$;

-- What a definition would select, now: how many, the first ten ids, and how many listed ids do not exist. Any member.
create or replace function public.console_slice_preview(p_dataset uuid, p_definition jsonb) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_org uuid := private.dataset_org(p_dataset);
  v_count integer;
  v_first jsonb;
  v_missing integer := 0;
begin
  if v_org is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if private.slice_definition_problem(coalesce(p_definition, '{}')) is not null then
    raise exception 'not a slice definition' using errcode = '22023';
  end if;
  select count(*)::integer, coalesce(jsonb_agg(s.external_id order by s.slice_position) filter (where s.slice_position <= 10), '[]')
  into v_count, v_first
  from private.slice_select(p_dataset, coalesce(p_definition, '{}')) s;
  if p_definition ? 'ids' then
    v_missing := jsonb_array_length(p_definition -> 'ids') - v_count;
  end if;
  return jsonb_build_object('count', v_count, 'first', v_first, 'missing', v_missing);
end $$;

-- Create a draft (p_id null) or change one. Editors and up. A frozen slice cannot change (55006).
create or replace function public.console_slice_save(p_dataset uuid, p_id uuid, p_name text, p_definition jsonb) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
  v_id uuid;
  v_name text := btrim(coalesce(p_name, ''));
begin
  select d.org_id into v_org from public.datasets d where d.id = p_dataset;
  if v_org is null or not private.has_role(v_org, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if private.slice_definition_problem(coalesce(p_definition, '{}')) is not null then
    raise exception 'not a slice definition' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.slices (org_id, dataset_id, name, definition, created_by)
    values (v_org, p_dataset, v_name, coalesce(p_definition, '{}'), auth.uid())
    returning id into v_id;
    perform private.audit(v_org, 'slice.created', v_id::text, jsonb_build_object('dataset', p_dataset, 'name', v_name));
    return v_id;
  end if;
  if exists (select 1 from public.slices s where s.id = p_id and s.dataset_id = p_dataset and s.frozen_at is not null) then
    raise exception 'the slice is frozen' using errcode = '55006';
  end if;
  update public.slices s set name = v_name, definition = coalesce(p_definition, '{}'), updated_at = now()
  where s.id = p_id and s.dataset_id = p_dataset
  returning s.id into v_id;
  if v_id is null then
    raise exception 'no such slice' using errcode = 'P0002';
  end if;
  return v_id;
end $$;

-- Freeze a draft: its selection becomes the list of items, for good. Editors and up. Returns the number of items.
create or replace function public.console_slice_freeze(p_id uuid) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  s public.slices%rowtype;
  v_count integer;
begin
  select * into s from public.slices where id = p_id;
  if s.id is null or not private.has_role(s.org_id, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if s.frozen_at is not null then
    raise exception 'the slice is frozen' using errcode = '55006';
  end if;
  insert into public.slice_items (slice_id, item_id, org_id, position)
  select s.id, x.item_id, s.org_id, x.slice_position from private.slice_select(s.dataset_id, s.definition) x;
  get diagnostics v_count = row_count;
  if v_count = 0 then
    raise exception 'the slice is empty' using errcode = '22023';
  end if;
  update public.slices set item_count = v_count, frozen_at = now(), updated_at = now() where id = s.id;
  perform private.audit(s.org_id, 'slice.frozen', s.id::text, jsonb_build_object('items', v_count));
  return v_count;
end $$;

-- Remove a slice, draft or frozen. Editors and up. (Studies will keep a slice they use: P1A-06.)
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
  delete from public.slices where id = p_id;
  perform private.audit(v_org, 'slice.removed', p_id::text, '{}'::jsonb);
end $$;

-- A page of a frozen slice's items, in its order: position and external id. Any member.
create or replace function public.console_slice_items(p_slice uuid, p_after integer, p_limit integer) returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('position', x.position, 'id', x.external_id) order by x.position), '[]'::jsonb)
  from (
    select si.position, i.external_id
    from public.slice_items si join public.items i on i.id = si.item_id
    where si.slice_id = p_slice and si.position > coalesce(p_after, 0)
    order by si.position
    limit least(greatest(coalesce(p_limit, 50), 1), 200)
  ) x
$$;

-- The values a field takes in a dataset, most common first, for building a filter (list fields by element). Any member.
create or replace function public.console_field_values(p_dataset uuid, p_key text)
returns table (value jsonb, items bigint)
language sql stable set search_path = ''
as $$
  select v.value, count(*) as items
  from public.items i
  cross join lateral (
    select e as value from jsonb_array_elements(case when jsonb_typeof(i.fields -> p_key) = 'array' then i.fields -> p_key else '[]'::jsonb end) e
    union all
    select i.fields -> p_key where jsonb_typeof(i.fields -> p_key) not in ('array', 'null')
  ) v
  where i.dataset_id = p_dataset and i.fields ? p_key
  group by v.value
  order by count(*) desc, v.value::text collate "C"
  limit 50
$$;

-- The variants of a dataset, with how many items each. Any member.
create or replace function public.console_dataset_variants(p_dataset uuid)
returns table (variant text, items bigint)
language sql stable set search_path = ''
as $$
  select i.variant, count(*) from public.items i
  where i.dataset_id = p_dataset and i.variant is not null
  group by i.variant order by i.variant collate "C"
$$;

-- ── grants ───────────────────────────────────────────────────────────────────────────────────────────────────────────

revoke all on public.slices, public.slice_items from public, anon, authenticated;
grant select on public.slices, public.slice_items to authenticated;

revoke execute on function
  public.console_slices(uuid), public.console_slice_preview(uuid, jsonb), public.console_slice_save(uuid, uuid, text, jsonb),
  public.console_slice_freeze(uuid), public.console_slice_remove(uuid), public.console_slice_items(uuid, integer, integer),
  public.console_field_values(uuid, text), public.console_dataset_variants(uuid),
  private.is_text_list(jsonb, integer, integer), private.is_slice_scalar(jsonb), private.slice_definition_problem(jsonb),
  private.slice_field_matches(jsonb, text, jsonb), private.slice_select(uuid, jsonb), private.dataset_org(uuid)
from public, anon, authenticated;
grant execute on function
  public.console_slices(uuid), public.console_slice_preview(uuid, jsonb), public.console_slice_save(uuid, uuid, text, jsonb),
  public.console_slice_freeze(uuid), public.console_slice_remove(uuid), public.console_slice_items(uuid, integer, integer),
  public.console_field_values(uuid, text), public.console_dataset_variants(uuid)
to authenticated;
