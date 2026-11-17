-- 0010 Frozen result snapshots (docs/product/insights.md, "Frozen snapshot"; task P1A-13). A snapshot is a report of
-- kind 'snapshot': the sealed document is the frozen counts of a study's results view (core's ResultsSnapshot), made
-- by the web server from console_insight and drawn by the share server. It belongs to its study, shows no bucket media
-- and runs no script. 0009's publish gains the kind; share_open says which kind it opens; the list names the study.

drop function if exists public.console_report_publish(uuid, text, text, text, text[], integer, uuid, text[], uuid);

-- 0009's publish, with the kind. A snapshot names a study of the organization, has no connection, no keys and no
-- scripts. The same slug replaces the report, whatever its kind was, and its links keep working.
create or replace function public.console_report_publish(
  p_org uuid, p_slug text, p_title text, p_sealed text, p_script_hashes text[], p_size integer,
  p_connection uuid, p_keys text[], p_study uuid default null, p_kind text default 'html'
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  c public.connections;
  v_report uuid;
  v_keys text[] := coalesce(p_keys, '{}');
begin
  if not private.has_role(p_org, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{2,39}$'
    or p_title is null or p_title <> btrim(p_title) or length(p_title) not between 1 and 120
    or p_sealed is null or length(p_sealed) not between 1 and 16000000
    or p_size is null or p_size not between 1 and 25000000
    or cardinality(coalesce(p_script_hashes, '{}')) > 500
    or exists (select 1 from unnest(coalesce(p_script_hashes, '{}')) h where h is null or h !~ '^sha256-[A-Za-z0-9+/]{43}=$')
    or cardinality(v_keys) > 20000
    or p_kind is null or p_kind not in ('html', 'snapshot')
    or (p_kind = 'snapshot' and (p_study is null or p_connection is not null or cardinality(v_keys) > 0 or cardinality(coalesce(p_script_hashes, '{}')) > 0)) then
    raise exception 'not a report' using errcode = '22023';
  end if;
  if p_connection is not null then
    select * into c from public.connections where id = p_connection and org_id = p_org;
    if c.id is null then
      raise exception 'no such connection' using errcode = 'P0002';
    end if;
  end if;
  if cardinality(v_keys) > 0 and (c.id is null or exists (
      select 1 from unnest(v_keys) k where not private.is_storage_key(k) or not private.is_under_prefix(k, c.prefix))) then
    raise exception 'a key outside the connection' using errcode = '22023';
  end if;
  if p_study is not null and not exists (select 1 from public.studies s where s.id = p_study and s.org_id = p_org) then
    raise exception 'no such study' using errcode = 'P0002';
  end if;

  insert into public.reports as r (org_id, study_id, kind, slug, title, sealed, script_hashes, size_bytes, published_by, published_at)
  values (p_org, p_study, p_kind, p_slug, p_title, p_sealed, coalesce(p_script_hashes, '{}'), p_size, auth.uid(), now())
  on conflict (org_id, slug) do update set
    study_id = excluded.study_id, kind = excluded.kind, title = excluded.title, sealed = excluded.sealed,
    script_hashes = excluded.script_hashes, size_bytes = excluded.size_bytes, published_by = excluded.published_by,
    published_at = now()
  returning r.id into v_report;
  delete from public.report_media where report_id = v_report;
  insert into public.report_media (report_id, org_id, storage_key, connection_id)
  select distinct v_report, p_org, k, c.id from unnest(v_keys) k;
  perform private.audit(p_org, 'report.published', v_report::text, jsonb_build_object('slug', p_slug, 'kind', p_kind, 'media', cardinality(v_keys)));
  return v_report;
end $$;

-- 0009's open, saying which kind of document it opens.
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
      select jsonb_agg(jsonb_build_object('bucket', b.bucket, 'region', b.region) order by b.bucket, b.region)
      from (select distinct c.bucket, c.region from public.report_media m join public.connections c on c.id = m.connection_id
            where m.report_id = r.id) b
    ), '[]'::jsonb));
end $$;

-- 0009's list, naming the study a report is about.
create or replace function public.console_reports(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.is_member(p_org) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'slug', r.slug, 'title', r.title, 'kind', r.kind, 'study', r.study_id,
      'study_name', (select s.name from public.studies s where s.id = r.study_id),
      'size_bytes', r.size_bytes, 'scripts', cardinality(r.script_hashes),
      'media', (select count(*) from public.report_media m where m.report_id = r.id),
      'connection', (select jsonb_build_object('id', c.id, 'name', c.name) from public.connections c
                     where c.id = (select m.connection_id from public.report_media m where m.report_id = r.id limit 1)),
      'published_at', r.published_at,
      'published_by', (select u.email from auth.users u where u.id = r.published_by),
      'links', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', l.id, 'recipient', l.recipient, 'created_at', l.created_at,
          'created_by', (select u.email from auth.users u where u.id = l.created_by),
          'expires_at', l.expires_at, 'revoked_at', l.revoked_at, 'opens', l.opens,
          'first_opened_at', l.first_opened_at, 'last_opened_at', l.last_opened_at) order by l.created_at desc, l.id)
        from public.share_links l where l.report_id = r.id), '[]'::jsonb)
    ) order by r.published_at desc, r.id)
    from public.reports r where r.org_id = p_org), '[]'::jsonb);
end $$;

-- ── grants ───────────────────────────────────────────────────────────────────────────────────────────────────────────

revoke execute on function
  public.console_report_publish(uuid, text, text, text, text[], integer, uuid, text[], uuid, text),
  public.share_open(text), public.console_reports(uuid)
from public, anon, authenticated;
grant execute on function public.share_open(text) to anon, authenticated;
grant execute on function
  public.console_report_publish(uuid, text, text, text, text[], integer, uuid, text[], uuid, text),
  public.console_reports(uuid)
to authenticated;
