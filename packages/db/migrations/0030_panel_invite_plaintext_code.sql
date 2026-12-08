-- Panel invite codes are now stored as plaintext beside their hash so admins can retrieve and copy an invite link at
-- any time (follows D-052's pattern for share-link tokens). The hash stays in place for `reviewer_panel_join`.
-- New rows carry both; old rows have only the hash and their link cannot be recovered (prefix fallback in the UI).

alter table public.panel_invites
  add column if not exists code text
    constraint panel_invites_code_shape check (code is null or code ~ '^[2-9A-HJ-NP-Z]{5}-[2-9A-HJ-NP-Z]{5}$');

-- ADD CONSTRAINT has no IF NOT EXISTS; use a DO block to stay idempotent.
do $$ begin
  alter table public.panel_invites add constraint panel_invites_code_unique unique (code);
exception when duplicate_table then null;
end $$;

-- Members may now read the code column (but still not the hash).
grant select (code) on public.panel_invites to authenticated;

-- ── console_panel_invite_create: also store the plaintext code ───────────────────────────────────────────────────────

-- Drop first so this migration stays safe to re-run if a future change renames a parameter (see 0029's rationale).
drop function if exists public.console_panel_invite_create(uuid, integer, integer);

-- A new code for a panel; both the plaintext code and its sha256 hash are now stored. Editors and up.
create or replace function public.console_panel_invite_create(p_panel uuid, p_max_uses integer, p_days integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_org   uuid;
  v_chars text := private.code_chars(10);
  v_code  text;
  v_id    uuid;
begin
  select p.org_id into v_org from public.panels p where p.id = p_panel;
  if v_org is null or not private.has_role(v_org, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if (p_max_uses is not null and p_max_uses not between 1 and 100000) or (p_days is not null and p_days not between 1 and 365) then
    raise exception 'a limit of uses or days in range' using errcode = '22023';
  end if;
  v_code := left(v_chars, 5) || '-' || right(v_chars, 5);
  insert into public.panel_invites (org_id, panel_id, hash, prefix, code, max_uses, expires_at, created_by)
  values (v_org, p_panel, private.invite_hash(v_code), left(v_code, 5), v_code, p_max_uses,
    case when p_days is not null then now() + make_interval(days => p_days) end, auth.uid())
  returning id into v_id;
  perform private.audit(v_org, 'panel.invite_created', v_id::text, jsonb_build_object('panel', p_panel, 'max_uses', p_max_uses, 'days', p_days));
  return jsonb_build_object('id', v_id, 'code', v_code);
end $$;

-- ── console_panel: include the code so the console can build a copy link ─────────────────────────────────────────────

-- A panel with its people (by code) and its invitations (with plaintext code). Any member of its organization.
create or replace function public.console_panel(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  p public.panels%rowtype;
begin
  select * into p from public.panels where id = p_id;
  if p.id is null or not private.is_member(p.org_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'panel', jsonb_build_object('id', p.id, 'org_id', p.org_id, 'slug', p.slug, 'name', p.name, 'join_mode', p.join_mode, 'created_at', p.created_at),
    'members', coalesce((select jsonb_agg(jsonb_build_object('code', m.code, 'state', m.state, 'joined_at', m.joined_at) order by m.joined_at, m.code)
      from public.panel_members m where m.panel_id = p.id), '[]'::jsonb),
    'invites', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'prefix', i.prefix, 'code', i.code, 'uses', i.uses, 'max_uses', i.max_uses,
        'expires_at', i.expires_at, 'revoked_at', i.revoked_at, 'created_at', i.created_at) order by i.created_at desc)
      from public.panel_invites i where i.panel_id = p.id), '[]'::jsonb));
end $$;
