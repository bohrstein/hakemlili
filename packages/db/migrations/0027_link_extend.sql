-- 0027 Extending a share link's expiry. An editor picks 1 to 90 days and the link's `expires_at` becomes `now() + days`,
-- so an expired link comes back to life with a fresh clock. A revoked link stays revoked; the token and the opens stay
-- as they are. The limit is the same 1 to 90 days 0009 uses for creating one.

create or replace function public.console_link_extend(p_id uuid, p_days integer) returns timestamptz
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
  v_new timestamptz;
begin
  select l.org_id into v_org from public.share_links l where l.id = p_id and l.revoked_at is null;
  if v_org is null then
    raise exception 'no such link' using errcode = 'P0002';
  end if;
  if not private.has_role(v_org, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_days is null or p_days not between 1 and 90 then
    raise exception 'not a number of days' using errcode = '22023';
  end if;
  v_new := now() + make_interval(days => p_days);
  update public.share_links set expires_at = v_new where id = p_id;
  perform private.audit(v_org, 'link.extended', p_id::text, jsonb_build_object('days', p_days, 'new_expires_at', v_new));
  return v_new;
end $$;

-- ── grants ───────────────────────────────────────────────────────────────────────────────────────────────────────────

revoke execute on function public.console_link_extend(uuid, integer) from public, anon, authenticated;
grant execute on function public.console_link_extend(uuid, integer) to authenticated;
