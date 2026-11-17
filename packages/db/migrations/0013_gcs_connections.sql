-- 0013 Google Cloud Storage connections (D-041; task P1A-17). A connection is in S3 or in Google Cloud Storage, and
-- stays in its cloud. A Google Cloud Storage connection has a bucket by Google's naming rules, a folder, no region and
-- no role: the customer grants our one reader service account, and puts an empty marker file named after the
-- connection's external id in the folder (core's `ownershipMarkerKey`). The connector reads and signs nothing for the
-- connection until the marker is there, so naming a stranger's bucket reads nothing, as the external id does for AWS.
--
-- What changes here: the table's checks by cloud, `provider` in what the console, the desk and the share pages are
-- given about a connection, `p_provider` when one is saved, and the check's `ownership` step.

-- ── a connection's cloud ─────────────────────────────────────────────────────────────────────────────────────────────

alter table public.connections drop constraint if exists connections_provider_check;
alter table public.connections add constraint connections_provider_check check (provider in ('s3', 'gcs'));

alter table public.connections alter column region drop not null;
alter table public.connections drop constraint if exists connections_region_check;
alter table public.connections add constraint connections_region_check check (case provider
  when 's3' then region is not null and region ~ '^(us|eu|ap|sa|ca|me|af|il|mx)-[a-z]+-[0-9]{1,2}$'
  else region is null end);

-- S3's names as before; Google's as core's `isValidBucketName(name, 'gcs')`: underscores too, not `goog` first, no `google`.
alter table public.connections drop constraint if exists connections_bucket_check;
alter table public.connections add constraint connections_bucket_check check (case provider
  when 's3' then bucket ~ '^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$' and bucket !~ '\.\.' and bucket !~ '^[0-9]{1,3}(\.[0-9]{1,3}){3}$'
    and bucket !~ '^(xn--|sthree-|amzn-s3-demo-)' and bucket !~ '(-s3alias|--ol-s3|--x-s3)$'
  else bucket ~ '^[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]$' and bucket !~ '\.\.' and bucket !~ '^[0-9]{1,3}(\.[0-9]{1,3}){3}$'
    and bucket !~ '^goog' and bucket !~ 'g[o0][o0]gle' end);

-- A role is AWS's.
alter table public.connections drop constraint if exists connections_role_arn_check;
alter table public.connections add constraint connections_role_arn_check check (role_arn is null
  or (provider = 's3' and role_arn ~ '^arn:aws:iam::[0-9]{12}:role/hakemli-[A-Za-z0-9+=,.@_-]{1,56}$'));

-- ── what the console reads and writes ────────────────────────────────────────────────────────────────────────────────

-- 0003's, and each connection's cloud. (0003 drops them first too, so the files still run again in order.)
drop function if exists public.console_connections(uuid);
create function public.console_connections(p_org uuid)
returns table (id uuid, provider text, name text, bucket text, region text, prefix text, role_arn text, external_id text, last_check jsonb, checked_at timestamptz, created_at timestamptz)
language plpgsql stable set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.is_member(p_org) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select c.id, c.provider, c.name, c.bucket, c.region, c.prefix, c.role_arn, c.external_id, c.last_check, c.checked_at, c.created_at
    from public.connections c where c.org_id = p_org order by lower(c.name), c.id;
end $$;

drop function if exists public.console_connection(uuid);
create function public.console_connection(p_id uuid)
returns table (id uuid, org_id uuid, provider text, name text, bucket text, region text, prefix text, role_arn text, external_id text, last_check jsonb, checked_at timestamptz, created_at timestamptz)
language sql stable set search_path = ''
as $$
  select c.id, c.org_id, c.provider, c.name, c.bucket, c.region, c.prefix, c.role_arn, c.external_id, c.last_check, c.checked_at, c.created_at
  from public.connections c where c.id = p_id
$$;

-- 0012's, with the cloud: given when a connection is made (S3 when left out), never changed after.
drop function if exists public.console_connection_save(uuid, uuid, text, text, text, text, text);
create or replace function public.console_connection_save(
  p_org uuid, p_id uuid, p_name text, p_bucket text, p_region text, p_prefix text, p_role_arn text, p_provider text default 's3'
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_provider text := coalesce(nullif(btrim(p_provider), ''), 's3');
  v_name text := btrim(coalesce(p_name, ''));
  v_bucket text := lower(btrim(coalesce(p_bucket, '')));
  -- Google Cloud Storage has no region here: a link and the JSON API name the bucket alone.
  v_region text := case when coalesce(nullif(btrim(p_provider), ''), 's3') = 'gcs' then null else btrim(coalesce(p_region, '')) end;
  v_prefix text := regexp_replace(btrim(coalesce(p_prefix, '')), '/+$', '');
  v_role text := nullif(btrim(coalesce(p_role_arn, '')), '');
begin
  if not private.has_role(p_org, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  if p_id is null then
    insert into public.connections (org_id, provider, name, bucket, region, prefix, role_arn, created_by)
    values (p_org, v_provider, v_name, v_bucket, v_region, v_prefix, v_role, auth.uid())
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

  -- A connection stays in its cloud: another cloud is another connection.
  if exists (select 1 from public.connections c where c.id = p_id and c.org_id = p_org and c.provider <> v_provider) then
    raise exception 'a connection stays in its cloud' using errcode = '22023';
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

-- 0003's, and the `ownership` step of a Google Cloud Storage connection.
create or replace function public.console_connection_checked(p_id uuid, p_result jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
  v_checks constant text[] := array['credentials', 'ownership', 'list', 'get_object', 'signed_link', 'cors', 'content_type', 'range'];
  v_codes constant text[] := array['trust_or_external_id', 'credentials_unavailable', 'ownership_missing', 'wrong_region', 'list_denied', 'prefix_empty',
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

-- ── a connection to sign with names its cloud ────────────────────────────────────────────────────────────────────────

-- 0003's.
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
    'connection', jsonb_build_object('id', c.id, 'provider', c.provider, 'bucket', c.bucket, 'region', c.region, 'prefix', c.prefix, 'role_arn', c.role_arn, 'external_id', c.external_id),
    'keys', coalesce((
      select jsonb_agg(k order by k) from (select distinct k from unnest(p_keys) k) keys
      where private.is_storage_key(k) and private.is_under_prefix(k, c.prefix)
    ), '[]'::jsonb)
  );
end $$;

-- 0012's.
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
    'connection', jsonb_build_object('id', c.id, 'provider', c.provider, 'bucket', c.bucket, 'region', c.region, 'prefix', c.prefix, 'role_arn', c.role_arn, 'external_id', c.external_id),
    'keys', case when cardinality(v_sources) = 1 then jsonb_build_array(p_key) else '[]'::jsonb end);
end $$;

-- 0009's.
create or replace function public.share_media_ok(p_token text, p_key text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  l public.share_links;
  c public.connections;
begin
  l := private.live_link(p_token);
  if l.id is null or not private.is_storage_key(p_key) then
    return null;
  end if;
  select cn.* into c from public.report_media m join public.connections cn on cn.id = m.connection_id
  where m.report_id = l.report_id and m.storage_key = p_key;
  if c.id is null then
    return null;
  end if;
  return jsonb_build_object('id', c.id, 'provider', c.provider, 'bucket', c.bucket, 'region', c.region, 'prefix', c.prefix, 'role_arn', c.role_arn, 'external_id', c.external_id);
end $$;

-- 0010's: each bucket of a report with its cloud, for the share page's content security policy.
create or replace function public.share_open(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  l public.share_links;
  r public.reports;
begin
  l := private.live_link(p_token);
  if l.id is null then
    return null;
  end if;
  update public.share_links
  set opens = opens + 1, first_opened_at = coalesce(first_opened_at, now()), last_opened_at = now()
  where id = l.id;
  select * into r from public.reports where id = l.report_id;
  return jsonb_build_object(
    'org', r.org_id, 'slug', r.slug, 'kind', r.kind, 'sealed', r.sealed, 'script_hashes', to_jsonb(r.script_hashes),
    'buckets', coalesce((
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('provider', b.provider, 'bucket', b.bucket, 'region', b.region)) order by b.provider, b.bucket, b.region)
      from (select distinct c.provider, c.bucket, c.region from public.report_media m join public.connections c on c.id = m.connection_id
            where m.report_id = r.id) b
    ), '[]'::jsonb));
end $$;

-- ── grants ───────────────────────────────────────────────────────────────────────────────────────────────────────────

revoke execute on function public.console_connections(uuid), public.console_connection(uuid),
  public.console_connection_save(uuid, uuid, text, text, text, text, text, text)
from public, anon;
grant execute on function public.console_connections(uuid), public.console_connection(uuid),
  public.console_connection_save(uuid, uuid, text, text, text, text, text, text)
to authenticated;
