-- 0009 Reports and share links (docs/architecture/security.md, "Share links"; docs/architecture/data-model.md,
-- "Phase 1a: reports and sharing"). Ported from eval-share's 0001, with an organization on every row.
--
--  - A report is stored sealed (gzip then AES-256-GCM, packages/core/src/node/vault.ts, bound to "<org>/<slug>"); the
--    key is not in the database. The web server seals; the share server opens.
--  - A link is stored as the sha256 of its secret only, so reading this table yields no working link. The secret is
--    made by the web server and shown once.
--  - A visitor reaches a report only through share_open and its media only through share_media_ok, with a link that is
--    neither revoked nor expired; an unknown, malformed, revoked and expired link get the same nothing.
--  - Members read reports and links through console_reports; editors publish, remove, create and revoke.

-- ── tables ───────────────────────────────────────────────────────────────────────────────────────────────────────────

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  -- The study a report is about, when it is about one; a removed study leaves the report.
  study_id uuid references public.studies (id) on delete set null,
  kind text not null default 'html' check (kind in ('html', 'snapshot')),
  -- Stored in plain text and part of the seal: neutral, lowercase.
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9-]{2,39}$'),
  title text not null check (title = btrim(title) and length(title) between 1 and 120),
  sealed text not null check (length(sealed) between 1 and 16000000),
  -- Its inline scripts, as content security policy sources.
  script_hashes text[] not null default '{}',
  -- The document's size before sealing, for the console.
  size_bytes integer not null check (size_bytes between 1 and 25000000),
  published_by uuid references auth.users (id) on delete set null,
  published_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (org_id, slug),
  unique (id, org_id)
);

-- The objects of a bucket a report shows: a link signs these and nothing else.
create table if not exists public.report_media (
  report_id uuid not null,
  org_id uuid not null,
  storage_key text not null check (private.is_storage_key(storage_key)),
  connection_id uuid not null,
  primary key (report_id, storage_key),
  foreign key (report_id, org_id) references public.reports (id, org_id) on delete cascade,
  -- A connection a report still shows media from is not removed (23503); checked at commit, so removing the whole
  -- organization, which takes both, is not stopped half-way.
  foreign key (connection_id, org_id) references public.connections (id, org_id) on delete no action deferrable initially deferred
);
create index if not exists report_media_connection_idx on public.report_media (connection_id);

create table if not exists public.share_links (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  report_id uuid not null,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  -- Who it was sent to, as the editor wrote it.
  recipient text not null check (recipient = btrim(recipient) and length(recipient) between 1 and 120),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  -- Page loads; link previews do not count.
  opens integer not null default 0 check (opens >= 0),
  first_opened_at timestamptz,
  last_opened_at timestamptz,
  foreign key (report_id, org_id) references public.reports (id, org_id) on delete cascade
);
create index if not exists share_links_report_idx on public.share_links (report_id, created_at desc);

alter table public.reports enable row level security;
alter table public.report_media enable row level security;
alter table public.share_links enable row level security;

drop policy if exists reports_read on public.reports;
create policy reports_read on public.reports for select to authenticated using (private.is_member(org_id));
drop policy if exists report_media_read on public.report_media;
create policy report_media_read on public.report_media for select to authenticated using (private.is_member(org_id));
drop policy if exists share_links_read on public.share_links;
create policy share_links_read on public.share_links for select to authenticated using (private.is_member(org_id));

-- ── helpers ──────────────────────────────────────────────────────────────────────────────────────────────────────────

-- The live link a secret opens, or null: the shape is checked before anything is hashed, so a malformed secret and an
-- unknown one take the same path.
create or replace function private.live_link(p_token text) returns public.share_links
language sql stable security definer set search_path = ''
as $$
  select l.* from public.share_links l
  where p_token ~ '^[A-Za-z0-9_-]{43}$'
    and l.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
    and l.revoked_at is null
    and l.expires_at > now()
$$;

-- ── what a link can do ───────────────────────────────────────────────────────────────────────────────────────────────

-- The report a live link opens, counting the opening: its organization and slug (the seal's binding), the sealed
-- document, its inline scripts' hashes and the buckets its media come from (for the page's policy). Null otherwise.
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
    'org', r.org_id, 'slug', r.slug, 'sealed', r.sealed, 'script_hashes', to_jsonb(r.script_hashes),
    'buckets', coalesce((
      select jsonb_agg(jsonb_build_object('bucket', b.bucket, 'region', b.region) order by b.bucket, b.region)
      from (select distinct c.bucket, c.region from public.report_media m join public.connections c on c.id = m.connection_id
            where m.report_id = r.id) b
    ), '[]'::jsonb));
end $$;

-- Whether a live link's report shows this object, and if so the connection to sign it through. Null otherwise.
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
  return jsonb_build_object('id', c.id, 'bucket', c.bucket, 'region', c.region, 'prefix', c.prefix, 'role_arn', c.role_arn, 'external_id', c.external_id);
end $$;

-- ── the console ──────────────────────────────────────────────────────────────────────────────────────────────────────

-- Put a report up, or replace the one with the same slug (its links keep working), with the objects it shows under one
-- connection. Editors and up. The web server sealed it and found its scripts and keys; this checks their shape again.
create or replace function public.console_report_publish(
  p_org uuid, p_slug text, p_title text, p_sealed text, p_script_hashes text[], p_size integer,
  p_connection uuid, p_keys text[], p_study uuid default null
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
    or cardinality(v_keys) > 20000 then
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
  values (p_org, p_study, 'html', p_slug, p_title, p_sealed, coalesce(p_script_hashes, '{}'), p_size, auth.uid(), now())
  on conflict (org_id, slug) do update set
    study_id = excluded.study_id, kind = excluded.kind, title = excluded.title, sealed = excluded.sealed,
    script_hashes = excluded.script_hashes, size_bytes = excluded.size_bytes, published_by = excluded.published_by,
    published_at = now()
  returning r.id into v_report;
  delete from public.report_media where report_id = v_report;
  insert into public.report_media (report_id, org_id, storage_key, connection_id)
  select distinct v_report, p_org, k, c.id from unnest(v_keys) k;
  perform private.audit(p_org, 'report.published', v_report::text, jsonb_build_object('slug', p_slug, 'media', cardinality(v_keys)));
  return v_report;
end $$;

-- Take a report down, with its links. Editors and up.
create or replace function public.console_report_remove(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
begin
  select r.org_id into v_org from public.reports r where r.id = p_id;
  if v_org is null or not private.has_role(v_org, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  delete from public.reports where id = p_id;
  perform private.audit(v_org, 'report.removed', p_id::text, '{}'::jsonb);
end $$;

-- Drop first: 0029 renames p_token_hash to p_token; PostgreSQL does not allow renaming parameters via CREATE OR REPLACE,
-- so we drop here to keep this migration idempotent when run on a database that already has the 0029 version.
drop function if exists public.console_link_create(uuid, text, text, integer);

-- A new link to a report for one recipient, for 1 to 90 days. The caller sends the hash of a secret it made and shows
-- once. Editors and up.
create or replace function public.console_link_create(p_report uuid, p_token_hash text, p_recipient text, p_days integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
  l public.share_links;
begin
  select r.org_id into v_org from public.reports r where r.id = p_report;
  if v_org is null or not private.has_role(v_org, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$'
    or p_recipient is null or p_recipient <> btrim(p_recipient) or length(p_recipient) not between 1 and 120
    or p_days is null or p_days not between 1 and 90 then
    raise exception 'not a link' using errcode = '22023';
  end if;
  insert into public.share_links (org_id, report_id, token_hash, recipient, expires_at, created_by)
  values (v_org, p_report, p_token_hash, p_recipient, now() + make_interval(days => p_days), auth.uid())
  returning * into l;
  perform private.audit(v_org, 'link.created', l.id::text, jsonb_build_object('report', p_report, 'days', p_days));
  return jsonb_build_object('id', l.id, 'expires_at', l.expires_at);
end $$;

-- Stop a link now. Revoking a revoked link changes nothing. Editors and up.
create or replace function public.console_link_revoke(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
begin
  select l.org_id into v_org from public.share_links l where l.id = p_id;
  if v_org is null or not private.has_role(v_org, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.share_links set revoked_at = now() where id = p_id and revoked_at is null;
  if found then
    perform private.audit(v_org, 'link.revoked', p_id::text, '{}'::jsonb);
  end if;
end $$;

-- An organization's reports, newest first, each with its media count and its links (who has one, until when, how
-- often and when it was opened, who made it). Never the document or a link's hash. Any member.
create or replace function public.console_reports(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.is_member(p_org) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'slug', r.slug, 'title', r.title, 'kind', r.kind, 'study', r.study_id, 'size_bytes', r.size_bytes,
      'scripts', cardinality(r.script_hashes),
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

revoke all on public.reports, public.report_media, public.share_links from public, anon, authenticated;
-- Members read what the console shows; never the sealed document, never a link's hash.
grant select (id, org_id, study_id, kind, slug, title, script_hashes, size_bytes, published_by, published_at, created_at)
  on public.reports to authenticated;
grant select on public.report_media to authenticated;
grant select (id, org_id, report_id, recipient, expires_at, revoked_at, created_by, created_at, opens, first_opened_at, last_opened_at)
  on public.share_links to authenticated;

revoke execute on function
  private.live_link(text),
  public.share_open(text), public.share_media_ok(text, text),
  public.console_report_publish(uuid, text, text, text, text[], integer, uuid, text[], uuid),
  public.console_report_remove(uuid), public.console_link_create(uuid, text, text, integer),
  public.console_link_revoke(uuid), public.console_reports(uuid)
from public, anon, authenticated;
-- A visitor holds a link, not a session: the share server calls these with the anonymous key.
grant execute on function public.share_open(text), public.share_media_ok(text, text) to anon, authenticated;
grant execute on function
  public.console_report_publish(uuid, text, text, text, text[], integer, uuid, text[], uuid),
  public.console_report_remove(uuid), public.console_link_create(uuid, text, text, integer),
  public.console_link_revoke(uuid), public.console_reports(uuid)
to authenticated;
