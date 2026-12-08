-- Share-link tokens are now stored as plaintext beside their hash so editors can retrieve and copy a link at any
-- time (D-052). The hash stays in place for `private.live_link` and backward compatibility with existing rows.
-- New rows carry both; old rows have only the hash and their link cannot be recovered.

alter table public.share_links
  add column if not exists token text
    constraint share_links_token_shape check (token is null or token ~ '^[A-Za-z0-9_-]{43}$');

-- ADD CONSTRAINT has no IF NOT EXISTS; use a DO block to stay idempotent.
do $$ begin
  alter table public.share_links add constraint share_links_token_unique unique (token);
exception when duplicate_table then null;
end $$;

-- Members may now read the token column (but still not the hash).
grant select (token) on public.share_links to authenticated;

-- ── console_link_create: takes the plaintext token, computes the hash in SQL ────────────────────────────────────────

-- Drop first: PostgreSQL does not allow renaming parameters in CREATE OR REPLACE FUNCTION.
-- The old signature had p_token_hash; the new one takes p_token and computes the hash in SQL.
drop function if exists public.console_link_create(uuid, text, text, integer);

-- A new link to a report for one recipient, for 1 to 90 days. The caller sends the plaintext token; the hash is
-- computed here and stored alongside it. Editors and up.
create or replace function public.console_link_create(p_report uuid, p_token text, p_recipient text, p_days integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_org  uuid;
  v_hash text;
  l      public.share_links;
begin
  select r.org_id into v_org from public.reports r where r.id = p_report;
  if v_org is null or not private.has_role(v_org, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$'
    or p_recipient is null or p_recipient <> btrim(p_recipient) or length(p_recipient) not between 1 and 120
    or p_days is null or p_days not between 1 and 90 then
    raise exception 'not a link' using errcode = '22023';
  end if;
  v_hash := encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  insert into public.share_links (org_id, report_id, token, token_hash, recipient, expires_at, created_by)
  values (v_org, p_report, p_token, v_hash, p_recipient, now() + make_interval(days => p_days), auth.uid())
  returning * into l;
  perform private.audit(v_org, 'link.created', l.id::text, jsonb_build_object('report', p_report, 'days', p_days));
  return jsonb_build_object('id', l.id, 'expires_at', l.expires_at);
end $$;

-- ── console_reports: include the token so the console can build a copy link ─────────────────────────────────────────

-- An organization's reports, newest first, each with its media count and its links. Never the document or a link's
-- hash. The token is included so editors can retrieve and resend a live link. Any member.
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
          'first_opened_at', l.first_opened_at, 'last_opened_at', l.last_opened_at,
          'token', l.token) order by l.created_at desc, l.id)
        from public.share_links l where l.report_id = r.id), '[]'::jsonb)
    ) order by r.published_at desc, r.id)
    from public.reports r where r.org_id = p_org), '[]'::jsonb);
end $$;
