-- Hakemli 0020: reviewer accounts (P1B-01, D-046).
--
-- Until now an account was opened only for an address an organization expected (0002). A reviewer is a person with no
-- organization at all: they open an account themselves, at the reviewer door, and a visitor of a public test may answer
-- as an anonymous session without any address. Both are behind switches of ours, closed unless set, so the hosted
-- project stays closed until a data controller can be named in the notice (D-046, "Not live until").
--
-- What this file adds:
--   private.settings          our switches: reviewer_signup and public_tests, 'open' or 'closed' (closed when absent)
--   ops_setting_set           sets one; the service role only, never a deployed app
--   private.signup_gate       also admits the reviewer door and an anonymous session, each while its switch is open,
--                             and refuses to turn an anonymous session into an account while reviewer sign-up is closed
--   reviewer_whoami           the caller as the reviewer app sees them: confirmed address, anonymous or not, member of
--                             an organization or not
--
-- Rules followed (docs/engineering/database.md): idempotent; definer functions with an empty search_path, checking the
-- caller first; explicit revokes and grants at the end.

-- ── switches ─────────────────────────────────────────────────────────────────────────────────────────────────────────

-- In the private schema: the API does not expose it and no client role may use it. Not tenant data.
create table if not exists private.settings (
  key text primary key check (key in ('reviewer_signup', 'public_tests')),
  value text not null check (value in ('open', 'closed')),
  updated_at timestamptz not null default now()
);

-- Whether a switch is open. Absent means closed. Called by the gate and by definer functions, never by a client.
create or replace function private.setting_open(p_key text) returns boolean
language sql stable set search_path = ''
as $$
  select coalesce((select s.value = 'open' from private.settings s where s.key = p_key), false)
$$;

-- Ours: sets a switch. The service role or the SQL editor only (the local stack's `pnpm local:switches`).
create or replace function public.ops_setting_set(p_key text, p_value text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_key is null or p_key not in ('reviewer_signup', 'public_tests') or p_value is null or p_value not in ('open', 'closed') then
    raise exception 'a known switch and open or closed' using errcode = '22023';
  end if;
  insert into private.settings (key, value) values (p_key, p_value)
  on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

-- ── the sign-up gate, with two more doors ────────────────────────────────────────────────────────────────────────────

-- Before a new account (insert), and before an anonymous session becomes an account with an address (update):
--   * an address an organization expects (0002) always gets in: the console's door;
--   * an address that asks for the reviewer door (the sign-in form sends user metadata `door: reviewer`) gets in while
--     reviewer_signup is open;
--   * an anonymous session (no address) gets in while public_tests is open;
--   * an anonymous session that takes an address keeps it only through one of the first two doors.
-- Anyone can send the reviewer door, so while it is open sign-up is open: that is the decision (D-046). Membership of
-- an organization still comes only from an invitation or a domain (console_claim_memberships), whatever the door.
create or replace function private.signup_gate() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_door text := coalesce(new.raw_user_meta_data ->> 'door', '');
begin
  if tg_op = 'UPDATE' then
    -- Only the step from anonymous to an account is a door; every other change to an account is Auth's own business.
    if not (coalesce(old.is_anonymous, false) and not coalesce(new.is_anonymous, false)) then
      return new;
    end if;
  elsif coalesce(new.is_anonymous, false) then
    if private.setting_open('public_tests') then
      return new;
    end if;
    raise exception 'an account is opened by invitation' using errcode = '42501';
  end if;

  if coalesce(private.email_may_join(new.email::text), false) then
    return new;
  end if;
  -- An anonymous session taking an address is a reviewer signing up, whatever its metadata says.
  if new.email is not null and (v_door = 'reviewer' or tg_op = 'UPDATE') and private.setting_open('reviewer_signup') then
    return new;
  end if;
  raise exception 'an account is opened by invitation' using errcode = '42501';
end $$;

drop trigger if exists hakemli_signup_gate on auth.users;
create trigger hakemli_signup_gate before insert on auth.users
  for each row execute function private.signup_gate();

drop trigger if exists hakemli_signup_gate_upgrade on auth.users;
create trigger hakemli_signup_gate_upgrade before update of is_anonymous on auth.users
  for each row execute function private.signup_gate();

-- ── the reviewer app's whoami ────────────────────────────────────────────────────────────────────────────────────────

-- The caller as the reviewer app needs them. Null fields for nobody signed in would be ambiguous, so a visitor without
-- a session is refused. `anonymous` comes from the account row, not from the token: a session that took an address
-- stops being anonymous at once.
create or replace function public.reviewer_whoami() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_row record;
begin
  if v_user is null then
    raise exception 'signed out' using errcode = '42501';
  end if;
  select u.email, u.email_confirmed_at, coalesce(u.is_anonymous, false) as anonymous into v_row from auth.users u where u.id = v_user;
  if not found then
    raise exception 'signed out' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'user_id', v_user,
    'email', case when v_row.email_confirmed_at is not null then lower(v_row.email::text) end,
    'anonymous', v_row.anonymous,
    'member', exists (select 1 from public.org_members m where m.user_id = v_user)
  );
end $$;

-- ── grants ───────────────────────────────────────────────────────────────────────────────────────────────────────────

revoke all on private.settings from public, anon, authenticated;
revoke execute on function private.setting_open(text) from public, anon, authenticated;
revoke execute on function private.signup_gate() from public, anon, authenticated;
revoke execute on function public.ops_setting_set(text, text), public.reviewer_whoami() from public, anon, authenticated;
grant execute on function public.ops_setting_set(text, text) to service_role;
grant execute on function public.reviewer_whoami() to authenticated;
