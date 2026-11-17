-- Hakemli 0003: connections. A bucket an organization lets us read, and the one question the media route asks:
-- may this person read these keys?
--
-- What a connection stores is enough to reach the bucket and nothing more: no key, no secret. In production the reach
-- is a role in the customer's account that only our broker may assume, and only with this connection's external id
-- (docs/architecture/bucket-access.md). The external id is made here, never chosen by a member: a value a customer
-- could pick is a value one customer could copy from another.
--
-- Rules followed (docs/engineering/database.md): idempotent; RLS on; clients read, functions write; definer functions
-- check authorization first and have an empty search_path; explicit grants.

-- ── what a storage key and a connection look like ────────────────────────────────────────────────────────────────────

-- A relative key of an object, as packages/core/src/storageKey.ts accepts it. Both check: core before a request is
-- made, the database before anything is stored or granted.
create or replace function private.is_storage_key(p_key text) returns boolean
language sql immutable set search_path = ''
as $$
  select p_key is not null
     and length(p_key) between 1 and 1024
     and left(p_key, 1) <> '/'
     and right(p_key, 1) <> '/'
     and position('//' in p_key) = 0
     and position(chr(92) in p_key) = 0
     and position('?' in p_key) = 0
     and position('#' in p_key) = 0
     and p_key !~ '[[:cntrl:]]'
     and p_key !~ '^[A-Za-z][A-Za-z0-9+.-]*:'
     and p_key !~* '%(2e|2f|5c)'
     and p_key !~ '(^|/)\.{1,2}(/|$)'
$$;

-- The key lies under the prefix, at a segment boundary, and is not the prefix itself.
create or replace function private.is_under_prefix(p_key text, p_prefix text) returns boolean
language sql immutable set search_path = ''
as $$ select p_prefix is not null and p_prefix <> '' and starts_with(p_key, p_prefix || '/') and length(p_key) > length(p_prefix) + 1 $$;

create table if not exists public.connections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (name = btrim(name) and length(name) between 1 and 80),
  provider text not null default 's3' check (provider = 's3'),
  -- S3 naming rules, as packages/connectors/src/connection.ts checks them.
  bucket text not null check (
    bucket ~ '^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$'
    and bucket !~ '\.\.'
    and bucket !~ '^[0-9]{1,3}(\.[0-9]{1,3}){3}$'
    and bucket !~ '^(xn--|sthree-|amzn-s3-demo-)'
    and bucket !~ '(-s3alias|--ol-s3|--x-s3)$'
  ),
  region text not null check (region ~ '^(us|eu|ap|sa|ca|me|af|il|mx)-[a-z]+-[0-9]{1,2}$'),
  -- Required: a whole-bucket connection is not offered.
  prefix text not null check (private.is_storage_key(prefix)),
  -- The customer's role. Its name starts with hakemli-, so our broker may assume only roles of that name.
  role_arn text check (role_arn is null or role_arn ~ '^arn:aws:iam::[0-9]{12}:role/hakemli-[A-Za-z0-9+=,.@_-]{1,56}$'),
  external_id text not null unique default 'hk_' || replace(gen_random_uuid()::text, '-', '')
    check (external_id ~ '^[A-Za-z0-9_+=,.@:/-]{16,128}$'),
  -- The last connection check as the member's browser reported it: shown to people, trusted for nothing.
  last_check jsonb,
  checked_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, name)
);
create index if not exists connections_org_idx on public.connections (org_id);

alter table public.connections enable row level security;

drop policy if exists connections_read on public.connections;
create policy connections_read on public.connections for select to authenticated using (private.is_member(org_id));

-- ── what the console calls ───────────────────────────────────────────────────────────────────────────────────────────

-- The connections of an organization, for any member, by name. Dropped first: 0013 adds a column to what it returns.
drop function if exists public.console_connections(uuid);
create or replace function public.console_connections(p_org uuid)
returns table (id uuid, name text, bucket text, region text, prefix text, role_arn text, external_id text, last_check jsonb, checked_at timestamptz, created_at timestamptz)
language plpgsql stable set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.is_member(p_org) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select c.id, c.name, c.bucket, c.region, c.prefix, c.role_arn, c.external_id, c.last_check, c.checked_at, c.created_at
    from public.connections c where c.org_id = p_org order by lower(c.name), c.id;
end $$;

-- One connection with its organization, or nothing when the caller is not a member of that organization. Dropped first,
-- like the list.
drop function if exists public.console_connection(uuid);
create or replace function public.console_connection(p_id uuid)
returns table (id uuid, org_id uuid, name text, bucket text, region text, prefix text, role_arn text, external_id text, last_check jsonb, checked_at timestamptz, created_at timestamptz)
language sql stable set search_path = ''
as $$
  select c.id, c.org_id, c.name, c.bucket, c.region, c.prefix, c.role_arn, c.external_id, c.last_check, c.checked_at, c.created_at
  from public.connections c where c.id = p_id
$$;

-- Create a connection (p_id null) or change one. Editors and up. A changed bucket, region or prefix forgets the last
-- check, which was about another place. The external id is never changed: the customer's trust policy names it.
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

-- Record a connection check. Editors and up. Only the known fields of the result are kept, and each must be one of the
-- names the connector uses; free text such as the sample key or the reason sentence is dropped.
create or replace function public.console_connection_checked(p_id uuid, p_result jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
  v_checks constant text[] := array['credentials', 'list', 'get_object', 'signed_link', 'cors', 'content_type', 'range'];
  v_codes constant text[] := array['trust_or_external_id', 'credentials_unavailable', 'wrong_region', 'list_denied', 'prefix_empty',
    'get_denied', 'link_blocked', 'cors_missing', 'content_type_wrong', 'range_unsupported', 'upstream_failed', 'not_configured'];
  v_ok boolean;
  v_passed text[];
  v_skipped text[];
begin
  select c.org_id into v_org from public.connections c where c.id = p_id;
  if v_org is null or not private.has_role(v_org, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  if jsonb_typeof(p_result -> 'ok') is distinct from 'boolean' then
    raise exception 'a check result has ok' using errcode = '22023';
  end if;
  v_ok := (p_result ->> 'ok')::boolean;
  select coalesce(array_agg(x), '{}') into v_passed from jsonb_array_elements_text(coalesce(p_result -> 'passed', '[]')) x;
  select coalesce(array_agg(x), '{}') into v_skipped from jsonb_array_elements_text(coalesce(p_result -> 'skipped', '[]')) x;
  if not (v_passed <@ v_checks and v_skipped <@ v_checks) then
    raise exception 'unknown check' using errcode = '22023';
  end if;
  if not v_ok and (not coalesce(p_result ->> 'failed' = any (v_checks), false) or not coalesce(p_result ->> 'code' = any (v_codes), false)) then
    raise exception 'a failed check names the check and the reason' using errcode = '22023';
  end if;

  update public.connections set
    last_check = jsonb_strip_nulls(jsonb_build_object(
      'ok', v_ok,
      'failed', case when v_ok then null else p_result ->> 'failed' end,
      'code', case when v_ok then null else p_result ->> 'code' end,
      'passed', to_jsonb(v_passed),
      'skipped', to_jsonb(v_skipped)
    )),
    checked_at = now()
  where id = p_id;
end $$;

-- Remove a connection. Editors and up. (Datasets will keep their connection: a later migration refuses this while one
-- refers to it.)
create or replace function public.console_connection_remove(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
  v_name text;
begin
  select c.org_id, c.name into v_org, v_name from public.connections c where c.id = p_id;
  if v_org is null or not private.has_role(v_org, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  delete from public.connections where id = p_id;
  perform private.audit(v_org, 'connection.removed', p_id::text, jsonb_build_object('name', v_name));
end $$;

-- May the caller read these keys of this connection? The media route asks before it signs anything. The answer is the
-- connection (enough to sign) and the keys that pass, or null when the caller cannot see the connection at all.
-- A member may read any key under their organization's connection prefix; a key elsewhere is left out.
-- Invoker: row-level security on connections does the membership part.
create or replace function public.console_media_grant(p_connection uuid, p_keys text[]) returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  c public.connections;
begin
  if auth.uid() is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_keys is null or cardinality(p_keys) = 0 or cardinality(p_keys) > 100 then
    raise exception 'one to a hundred keys' using errcode = '22023';
  end if;
  select * into c from public.connections where id = p_connection;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'connection', jsonb_build_object('id', c.id, 'bucket', c.bucket, 'region', c.region, 'prefix', c.prefix, 'role_arn', c.role_arn, 'external_id', c.external_id),
    'keys', coalesce((
      select jsonb_agg(k order by k) from (select distinct k from unnest(p_keys) k) keys
      where private.is_storage_key(k) and private.is_under_prefix(k, c.prefix)
    ), '[]'::jsonb)
  );
end $$;

-- ── grants ───────────────────────────────────────────────────────────────────────────────────────────────────────────

revoke all on public.connections from public, anon, authenticated;
grant select on public.connections to authenticated;

revoke execute on function
  public.console_connections(uuid), public.console_connection(uuid),
  public.console_connection_save(uuid, uuid, text, text, text, text, text),
  public.console_connection_checked(uuid, jsonb), public.console_connection_remove(uuid),
  public.console_media_grant(uuid, text[]),
  private.is_storage_key(text), private.is_under_prefix(text, text)
from public, anon, authenticated;

grant execute on function
  public.console_connections(uuid), public.console_connection(uuid),
  public.console_connection_save(uuid, uuid, text, text, text, text, text),
  public.console_connection_checked(uuid, jsonb), public.console_connection_remove(uuid),
  public.console_media_grant(uuid, text[]),
  -- Called by the table's check constraint and by the grant function, which run as the caller.
  private.is_storage_key(text), private.is_under_prefix(text, text)
to authenticated;
