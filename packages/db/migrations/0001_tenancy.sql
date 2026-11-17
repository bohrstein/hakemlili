-- Hakemli 0001: tenancy.
--
-- Organizations (tenants), their members and roles, invitations, e-mail domains, and an append-only audit log.
-- Rules this file follows (docs/engineering/database.md, docs/architecture/security.md):
--   * every table has row-level security; clients get `select` only, and only through policies;
--   * every write goes through a function that checks who is calling before it does anything;
--   * functions that must cross row-level security are `security definer` with an empty search_path;
--   * nothing is executable by `anon`; helpers live in schema `private`, which the API does not expose.
-- Running this file again changes nothing.

create schema if not exists private;

-- ── tables ───────────────────────────────────────────────────────────────────────────────────────────────────────────

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$'),
  name text not null check (length(btrim(name)) between 1 and 120),
  created_at timestamptz not null default now()
);

create table if not exists public.org_members (
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'editor', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index if not exists org_members_user on public.org_members (user_id);

-- An invitation is addressed to an e-mail. There is no secret link: signing in proves the address, and
-- console_claim_memberships() turns open invitations for that address into memberships.
create table if not exists public.org_invites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and length(email) <= 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  role text not null check (role in ('owner', 'admin', 'editor', 'viewer')),
  invited_by uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  accepted_at timestamptz,
  unique (org_id, email)
);
create index if not exists org_invites_email on public.org_invites (email);

-- Anyone who signs in with an address on one of these domains joins the organization as a viewer.
-- Set by us (ops_org_add_domain), not from the console: a domain is not proof of ownership.
create table if not exists public.org_domains (
  org_id uuid not null references public.organizations (id) on delete cascade,
  domain text not null check (domain = lower(domain) and domain ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$'),
  created_at timestamptz not null default now(),
  primary key (org_id, domain)
);
create index if not exists org_domains_domain on public.org_domains (domain);

-- Append-only. No foreign key to organizations on purpose: the record of what happened outlives the organization,
-- and a cascading delete or a "set null" would be exactly the edit this table forbids.
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  org_id uuid,
  actor_id uuid,
  action text not null,
  target text,
  detail jsonb not null default '{}',
  at timestamptz not null default now()
);
create index if not exists audit_log_org_at on public.audit_log (org_id, at desc);

alter table public.organizations enable row level security;
alter table public.org_members enable row level security;
alter table public.org_invites enable row level security;
alter table public.org_domains enable row level security;
alter table public.audit_log enable row level security;

-- ── helpers (schema private) ─────────────────────────────────────────────────────────────────────────────────────────

create or replace function private.role_rank(p_role text) returns integer
language sql immutable set search_path = ''
as $$ select case p_role when 'owner' then 4 when 'admin' then 3 when 'editor' then 2 when 'viewer' then 1 else 0 end $$;

-- Definer: the policies on org_members call these, and an invoker function would read org_members through those same
-- policies (infinite recursion).
create or replace function private.is_member(p_org uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.org_members m where m.org_id = p_org and m.user_id = (select auth.uid())) $$;

-- True when the caller's role in the organization is p_min_role or higher. An unknown role name is never satisfied.
create or replace function private.has_role(p_org uuid, p_min_role text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.role_rank(p_min_role) > 0 and exists (
    select 1 from public.org_members m
    where m.org_id = p_org and m.user_id = (select auth.uid()) and private.role_rank(m.role) >= private.role_rank(p_min_role)
  )
$$;

-- The caller's confirmed e-mail, lower case, from auth.users: the claim inside a token is not trusted for membership.
-- Null for an anonymous session and for an address that was never confirmed.
create or replace function private.verified_email() returns text
language sql stable security definer set search_path = ''
as $$ select lower(u.email) from auth.users u where u.id = (select auth.uid()) and u.email_confirmed_at is not null $$;

create or replace function private.email_domain(p_email text) returns text
language sql immutable set search_path = ''
as $$ select nullif(split_part(lower(btrim(p_email)), '@', 2), '') $$;

-- May this address get an account? Yes when it holds an open invitation or its domain belongs to an organization.
-- For the sign-up gate (task P0-06); not callable by clients.
create or replace function private.email_may_join(p_email text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.org_invites i where i.email = lower(btrim(p_email)) and i.accepted_at is null and i.expires_at > now())
      or exists (select 1 from public.org_domains d where d.domain = private.email_domain(p_email))
$$;

-- The only way a row enters audit_log.
create or replace function private.audit(p_org uuid, p_action text, p_target text default null, p_detail jsonb default '{}') returns void
language sql security definer set search_path = ''
as $$
  insert into public.audit_log (org_id, actor_id, action, target, detail)
  values (p_org, (select auth.uid()), p_action, p_target, coalesce(p_detail, '{}'::jsonb))
$$;

create or replace function private.audit_log_is_append_only() returns trigger
language plpgsql set search_path = ''
as $$ begin raise exception 'audit_log is append-only' using errcode = '42501'; end $$;

drop trigger if exists audit_log_append_only on public.audit_log;
create trigger audit_log_append_only before update or delete on public.audit_log
  for each row execute function private.audit_log_is_append_only();
drop trigger if exists audit_log_no_truncate on public.audit_log;
create trigger audit_log_no_truncate before truncate on public.audit_log
  for each statement execute function private.audit_log_is_append_only();

-- ── who may read ─────────────────────────────────────────────────────────────────────────────────────────────────────

drop policy if exists organizations_read on public.organizations;
create policy organizations_read on public.organizations for select to authenticated using (private.is_member(id));

drop policy if exists org_members_read on public.org_members;
create policy org_members_read on public.org_members for select to authenticated using (private.is_member(org_id));

drop policy if exists org_invites_read on public.org_invites;
create policy org_invites_read on public.org_invites for select to authenticated using (private.has_role(org_id, 'admin'));

drop policy if exists org_domains_read on public.org_domains;
create policy org_domains_read on public.org_domains for select to authenticated using (private.is_member(org_id));

drop policy if exists audit_log_read on public.audit_log;
create policy audit_log_read on public.audit_log for select to authenticated using (org_id is not null and private.has_role(org_id, 'admin'));

-- ── what the console calls ───────────────────────────────────────────────────────────────────────────────────────────

-- The caller: id, confirmed e-mail, and the organizations they belong to with their role in each.
create or replace function public.console_whoami() returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'user_id', (select auth.uid()),
    'email', private.verified_email(),
    'orgs', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'slug', o.slug, 'name', o.name, 'role', m.role) order by o.name, o.slug)
      from public.org_members m join public.organizations o on o.id = m.org_id
      where m.user_id = (select auth.uid())
    ), '[]'::jsonb)
  )
$$;

-- Called once after sign-in. Turns the caller's open invitations into memberships and joins them, as a viewer, to
-- organizations that own their e-mail domain. Returns how many organizations were joined. Safe to call again.
create or replace function public.console_claim_memberships() returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_email text := private.verified_email();
  v_joined integer := 0;
  r record;
begin
  if v_user is null or v_email is null then
    return 0;
  end if;

  for r in
    select i.id, i.org_id, i.role from public.org_invites i
    where i.email = v_email and i.accepted_at is null and i.expires_at > now()
    order by i.created_at
    for update
  loop
    insert into public.org_members (org_id, user_id, role) values (r.org_id, v_user, r.role)
    on conflict (org_id, user_id) do nothing;
    if found then
      v_joined := v_joined + 1;
      perform private.audit(r.org_id, 'member.joined', v_user::text, jsonb_build_object('via', 'invite', 'role', r.role));
    end if;
    update public.org_invites set accepted_at = now() where id = r.id;
  end loop;

  for r in
    select d.org_id from public.org_domains d
    where d.domain = private.email_domain(v_email)
      and not exists (select 1 from public.org_members m where m.org_id = d.org_id and m.user_id = v_user)
  loop
    insert into public.org_members (org_id, user_id, role) values (r.org_id, v_user, 'viewer')
    on conflict (org_id, user_id) do nothing;
    if found then
      v_joined := v_joined + 1;
      perform private.audit(r.org_id, 'member.joined', v_user::text, jsonb_build_object('via', 'domain', 'role', 'viewer'));
    end if;
  end loop;

  return v_joined;
end $$;

-- The members of an organization with their e-mail, for any member of it. (auth.users is not readable by clients.)
create or replace function public.console_members(p_org uuid)
returns table (user_id uuid, email text, role text, joined_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.is_member(p_org) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select m.user_id, lower(u.email)::text, m.role, m.created_at
    from public.org_members m join auth.users u on u.id = m.user_id
    where m.org_id = p_org
    order by private.role_rank(m.role) desc, lower(u.email);
end $$;

-- Invite an address as admin, editor or viewer. Admins and owners only. Inviting again renews the invitation.
create or replace function public.console_invite(p_org uuid, p_email text, p_role text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_email text := lower(btrim(p_email));
  v_id uuid;
begin
  if not private.has_role(p_org, 'admin') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_role is null or p_role not in ('admin', 'editor', 'viewer') then
    raise exception 'role must be admin, editor or viewer' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.org_members m join auth.users u on u.id = m.user_id
    where m.org_id = p_org and lower(u.email) = v_email
  ) then
    raise exception 'already a member' using errcode = '23505';
  end if;

  insert into public.org_invites as i (org_id, email, role, invited_by)
  values (p_org, v_email, p_role, auth.uid())
  on conflict (org_id, email) do update
    set role = excluded.role, invited_by = excluded.invited_by, created_at = now(),
        expires_at = now() + interval '14 days', accepted_at = null
    where i.role <> 'owner' or i.accepted_at is not null
  returning i.id into v_id;

  if v_id is null then -- an open owner invitation, set by us, is not the console's to change
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform private.audit(p_org, 'invite.created', v_email, jsonb_build_object('role', p_role));
  return v_id;
end $$;

-- Withdraw an open invitation. Admins and owners only. Returns whether there was one.
create or replace function public.console_invite_revoke(p_org uuid, p_email text) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_email text := lower(btrim(p_email));
  v_role text;
begin
  if not private.has_role(p_org, 'admin') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select i.role into v_role from public.org_invites i
  where i.org_id = p_org and i.email = v_email and i.accepted_at is null for update;
  if v_role is null then
    return false;
  end if;
  if v_role = 'owner' and not private.has_role(p_org, 'owner') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  delete from public.org_invites i where i.org_id = p_org and i.email = v_email and i.accepted_at is null;
  perform private.audit(p_org, 'invite.revoked', v_email);
  return true;
end $$;

-- Change a member's role. Admins and owners; only an owner can make or unmake an owner; the last owner stays.
create or replace function public.console_member_set_role(p_org uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_current text;
begin
  if not private.has_role(p_org, 'admin') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_role is null or p_role not in ('owner', 'admin', 'editor', 'viewer') then
    raise exception 'unknown role' using errcode = '22023';
  end if;

  -- Lock the owners first, so two changes at once cannot each believe another owner remains.
  perform 1 from public.org_members m where m.org_id = p_org and m.role = 'owner' order by m.user_id for update;
  select m.role into v_current from public.org_members m where m.org_id = p_org and m.user_id = p_user for update;
  if v_current is null then
    raise exception 'not a member' using errcode = 'P0002';
  end if;
  if v_current = p_role then
    return;
  end if;
  if (v_current = 'owner' or p_role = 'owner') and not private.has_role(p_org, 'owner') then
    raise exception 'only an owner can change an owner' using errcode = '42501';
  end if;
  if v_current = 'owner' and (select count(*) from public.org_members m where m.org_id = p_org and m.role = 'owner') <= 1 then
    raise exception 'an organization keeps at least one owner' using errcode = '23514';
  end if;

  update public.org_members m set role = p_role where m.org_id = p_org and m.user_id = p_user;
  perform private.audit(p_org, 'member.role_changed', p_user::text, jsonb_build_object('from', v_current, 'to', p_role));
end $$;

-- Remove a member, or leave (p_user is the caller). Admins and owners remove others; only an owner removes an owner;
-- the last owner stays.
create or replace function public.console_member_remove(p_org uuid, p_user uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_current text;
  v_self boolean := p_user = auth.uid();
begin
  if not private.is_member(p_org) or (not coalesce(v_self, false) and not private.has_role(p_org, 'admin')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  perform 1 from public.org_members m where m.org_id = p_org and m.role = 'owner' order by m.user_id for update;
  select m.role into v_current from public.org_members m where m.org_id = p_org and m.user_id = p_user for update;
  if v_current is null then
    raise exception 'not a member' using errcode = 'P0002';
  end if;
  if v_current = 'owner' and not private.has_role(p_org, 'owner') then
    raise exception 'only an owner can remove an owner' using errcode = '42501';
  end if;
  if v_current = 'owner' and (select count(*) from public.org_members m where m.org_id = p_org and m.role = 'owner') <= 1 then
    raise exception 'an organization keeps at least one owner' using errcode = '23514';
  end if;

  delete from public.org_members m where m.org_id = p_org and m.user_id = p_user;
  perform private.audit(p_org, 'member.removed', p_user::text, jsonb_build_object('role', v_current, 'self', coalesce(v_self, false)));
end $$;

-- ── what we call (SQL editor or service role; never a client) ────────────────────────────────────────────────────────

-- Create an organization and invite its first owner. The owner joins by signing in with that address.
create or replace function public.ops_org_create(p_slug text, p_name text, p_owner_email text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
begin
  insert into public.organizations (slug, name) values (p_slug, btrim(p_name)) returning id into v_org;
  insert into public.org_invites (org_id, email, role, expires_at)
  values (v_org, lower(btrim(p_owner_email)), 'owner', now() + interval '30 days');
  perform private.audit(v_org, 'org.created', p_slug, jsonb_build_object('owner', lower(btrim(p_owner_email))));
  return v_org;
end $$;

create or replace function public.ops_org_add_domain(p_org uuid, p_domain text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.org_domains (org_id, domain) values (p_org, lower(btrim(p_domain)))
  on conflict (org_id, domain) do nothing;
  if found then
    perform private.audit(p_org, 'org.domain_added', lower(btrim(p_domain)));
  end if;
end $$;

-- ── grants: start from nothing, then name what is allowed ────────────────────────────────────────────────────────────

revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated, service_role;

revoke all on public.organizations, public.org_members, public.org_invites, public.org_domains, public.audit_log
  from public, anon, authenticated;
grant select on public.organizations, public.org_members, public.org_invites, public.org_domains, public.audit_log
  to authenticated;
revoke all on sequence public.audit_log_id_seq from public, anon, authenticated;

revoke execute on function
  private.role_rank(text), private.is_member(uuid), private.has_role(uuid, text), private.verified_email(),
  private.email_domain(text), private.email_may_join(text), private.audit(uuid, text, text, jsonb),
  private.audit_log_is_append_only()
  from public, anon, authenticated;
-- Row-level security evaluates policies as the querying role, so that role must be able to run what they call.
grant execute on function private.is_member(uuid), private.has_role(uuid, text), private.verified_email() to authenticated;

revoke execute on function
  public.console_whoami(), public.console_claim_memberships(), public.console_members(uuid),
  public.console_invite(uuid, text, text), public.console_invite_revoke(uuid, text),
  public.console_member_set_role(uuid, uuid, text), public.console_member_remove(uuid, uuid),
  public.ops_org_create(text, text, text), public.ops_org_add_domain(uuid, text)
  from public, anon, authenticated;
grant execute on function
  public.console_whoami(), public.console_claim_memberships(), public.console_members(uuid),
  public.console_invite(uuid, text, text), public.console_invite_revoke(uuid, text),
  public.console_member_set_role(uuid, uuid, text), public.console_member_remove(uuid, uuid)
  to authenticated;
grant execute on function public.ops_org_create(text, text, text), public.ops_org_add_domain(uuid, text) to service_role;
