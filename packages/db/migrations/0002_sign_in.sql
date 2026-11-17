-- Hakemli 0002: sign-in. Who may get an account, and the one read the members screen still lacked.
--
-- A person signs in with a one-time code, and Supabase Auth creates the account on the first sign-in. Without a gate
-- anyone could create one: it would hold nothing, but it would be a signed-in session to probe the API with. This
-- trigger refuses a new row in auth.users unless private.email_may_join (0001) expects the address: it holds an open
-- invitation, or its domain belongs to an organization.
--
-- Why a trigger and not an Auth hook: it holds whichever path creates the row, it does not depend on the version or the
-- plan of the Auth service, and the test database can run it. Auth answers a refused sign-up with a server error; the
-- sign-in page shows the same neutral sentence for every outcome, so an address cannot be probed either way.
--
-- Rules followed (docs/engineering/database.md): idempotent; definer function with an empty search_path; no client
-- role can call it.

create or replace function private.signup_gate() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not coalesce(private.email_may_join(new.email::text), false) then
    raise exception 'an account is opened by invitation' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists hakemli_signup_gate on auth.users;
create trigger hakemli_signup_gate before insert on auth.users
  for each row execute function private.signup_gate();

revoke execute on function private.signup_gate() from public, anon, authenticated;

-- ── open invitations, for the members screen ─────────────────────────────────────────────────────────────────────────

-- Invitations of an organization that nobody has used yet, newest first, expired ones included so they can be renewed.
-- Admins and owners only, which is also what the read policy on org_invites says; the explicit check turns an empty
-- answer into a clear refusal.
create or replace function public.console_invites(p_org uuid)
returns table (email text, role text, invited_at timestamptz, expires_at timestamptz)
language plpgsql stable set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.has_role(p_org, 'admin') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select i.email, i.role, i.created_at, i.expires_at
    from public.org_invites i
    where i.org_id = p_org and i.accepted_at is null
    order by i.created_at desc, i.email;
end $$;

revoke execute on function public.console_invites(uuid) from public, anon, authenticated;
grant execute on function public.console_invites(uuid) to authenticated;

