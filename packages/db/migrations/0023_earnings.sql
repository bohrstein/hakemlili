-- Hakemli 0023: what a panel study pays, and the earnings record (P1B-05, D-046, docs/product/money.md).
--
-- A panel study freezes, with its spec, a reward per task in whole kuruş (`reward`) and the estimate it came from
-- (`estimate`): core works them out from the form at 3 TL a minute (`withPanelTerms`), and here a panel study must
-- carry a reward and no other study may. Every answer to a panel study earns that reward once: a row in `earnings`,
-- `pending` for seven days, then `payable` (unless a quality flag holds it, `P1B-04`), later `paid` by a payout that is
-- not built yet (the user's choice: the record only), or `void`. Undoing an answer takes its earning with it. Answers
-- to an internal study, or through a public link, earn nothing.
--
-- `payable` is reached lazily: whoever reads earnings matures the ones whose day has come. Nothing runs on a clock.
--
-- Rules followed (docs/engineering/database.md): idempotent; money as bigint minor units with a currency on every
-- row; only functions and triggers write money rows; a reviewer reads their own rows, a company only totals.

create or replace function private.study_spec_problem(p_spec jsonb, p_layout text) returns text
language plpgsql immutable set search_path = ''
as $$
declare
  v_grouping jsonb := p_spec -> 'grouping';
  v_pairing jsonb := p_spec -> 'pairing';
begin
  if not private.has_keys(p_spec, array['name', 'language', 'dataset', 'slice', 'form', 'pairing', 'audience',
      'estimate', 'reward', 'responses_per_task', 'response_mode', 'grouping', 'seed'], array['name', 'dataset', 'slice', 'form']) then
    return 'spec';
  end if;
  if jsonb_typeof(p_spec -> 'name') <> 'string' or length(p_spec ->> 'name') not between 1 and 120
    or (p_spec ->> 'name') ~ E'^[ \t\n\r]|[ \t\n\r]$' then
    return 'name';
  end if;
  if p_spec ? 'language' and (p_spec -> 'language') not in ('"tr"', '"en"') then return 'language'; end if;
  if jsonb_typeof(p_spec -> 'dataset') <> 'string' or (p_spec ->> 'dataset') !~ '^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$' then
    return 'dataset';
  end if;
  if not (case jsonb_typeof(p_spec -> 'slice')
      when 'string' then length(p_spec ->> 'slice') between 1 and 80
      when 'object' then private.slice_definition_problem(p_spec -> 'slice') is null
      else false end) then
    return 'slice';
  end if;
  if jsonb_typeof(p_spec -> 'form') <> 'object' then return 'form'; end if;
  if p_spec ? 'pairing' and not (private.has_keys(v_pairing, array['compare', 'all_pairs', 'hidden_reference'], array[]::text[])
      and (v_pairing ? 'compare') <> (v_pairing ? 'all_pairs')
      and (not v_pairing ? 'all_pairs' or v_pairing -> 'all_pairs' = 'true')
      and (not v_pairing ? 'compare' or (jsonb_typeof(v_pairing -> 'compare') = 'array' and jsonb_array_length(v_pairing -> 'compare') between 2 and 8
        and not exists (select 1 from jsonb_array_elements(v_pairing -> 'compare') v
          where jsonb_typeof(v) <> 'string' or length(v #>> '{}') not between 1 and 100)
        and (select count(distinct v) from jsonb_array_elements(v_pairing -> 'compare') v) = jsonb_array_length(v_pairing -> 'compare')))
      -- The hidden reference is one of the items shown: one of the named variants.
      -- (`compare` holds strings only, so a hidden reference of another type is never in it.)
      and (not v_pairing ? 'hidden_reference' or (jsonb_typeof(v_pairing -> 'compare') = 'array' and (v_pairing -> 'compare') @> jsonb_build_array(v_pairing -> 'hidden_reference')))) then
    return 'pairing';
  end if;
  if p_spec ? 'audience' and not private.audience_ok(p_spec -> 'audience') then return 'audience'; end if;
  -- A panel study is a queue of independent answers: no groups to hold and no shared decision (D-046).
  if p_spec -> 'audience' ->> 'kind' = 'panel' and (p_spec ? 'grouping' or p_spec -> 'response_mode' = '"shared"') then
    return 'audience';
  end if;
  -- A panel study pays a fixed reward per task, in whole kuruş up to 1,000 TL, and freezes its estimate (P1B-05); no
  -- other study carries either.
  if p_spec ? 'reward' and not (private.has_keys(p_spec -> 'reward', array['per_task_minor', 'currency'], array['per_task_minor', 'currency'])
      and private.is_json_int(p_spec -> 'reward' -> 'per_task_minor', 1, 100000) and p_spec -> 'reward' -> 'currency' = '"TRY"') then
    return 'reward';
  end if;
  if p_spec ? 'estimate' and not (private.has_keys(p_spec -> 'estimate', array['seconds_per_task'], array['seconds_per_task'])
      and private.is_json_int(p_spec -> 'estimate' -> 'seconds_per_task', 1, 3600)) then
    return 'estimate';
  end if;
  if coalesce(p_spec -> 'audience' ->> 'kind' = 'panel', false) <> (p_spec ? 'reward') then return 'reward'; end if;
  if p_spec ? 'estimate' and not coalesce(p_spec -> 'audience' ->> 'kind' = 'panel', false) then return 'estimate'; end if;
  if p_spec ? 'responses_per_task' and not private.is_json_int(p_spec -> 'responses_per_task', 1, 20) then return 'responses_per_task'; end if;
  if p_spec ? 'response_mode' and (p_spec -> 'response_mode') not in ('"independent"', '"shared"') then return 'response_mode'; end if;
  -- One live decision per task: there is no second reviewer to ask.
  if p_spec -> 'response_mode' = '"shared"' and coalesce((p_spec ->> 'responses_per_task')::numeric, 1) <> 1 then return 'responses_per_task'; end if;
  if p_spec ? 'grouping' and not (private.has_keys(v_grouping, array['size', 'seed', 'balance_by'], array['size'])
      and private.is_json_int(v_grouping -> 'size', 1, 1000)
      and (not v_grouping ? 'seed' or (jsonb_typeof(v_grouping -> 'seed') = 'string' and length(v_grouping ->> 'seed') between 1 and 100))
      and (not v_grouping ? 'balance_by' or (jsonb_typeof(v_grouping -> 'balance_by') = 'array'
        and jsonb_array_length(v_grouping -> 'balance_by') between 1 and 5
        and not exists (select 1 from jsonb_array_elements(v_grouping -> 'balance_by') k
          where jsonb_typeof(k) <> 'string' or (k #>> '{}') !~ '^[A-Za-z_][A-Za-z0-9_.-]{0,63}$')
        and (select count(distinct k) from jsonb_array_elements(v_grouping -> 'balance_by') k) = jsonb_array_length(v_grouping -> 'balance_by')))) then
    return 'grouping';
  end if;
  if p_spec ? 'seed' and (jsonb_typeof(p_spec -> 'seed') <> 'string' or length(p_spec ->> 'seed') not between 1 and 100) then return 'seed'; end if;
  if p_layout = 'single' and p_spec ? 'pairing' then return 'pairing'; end if;
  if p_layout in ('pair', 'set') and not p_spec ? 'pairing' then return 'pairing'; end if;
  -- A pair compares two; a set shows named variants, three at least (how many exactly: `set_pairing_mismatch`).
  if p_layout = 'pair' and v_pairing ? 'compare' and jsonb_array_length(v_pairing -> 'compare') <> 2 then return 'pairing'; end if;
  if p_layout = 'set' and (not v_pairing ? 'compare' or jsonb_array_length(v_pairing -> 'compare') < 3) then return 'pairing'; end if;
  return null;
end $$;

-- ── earnings ─────────────────────────────────────────────────────────────────────────────────────────────────────────

create table if not exists public.earnings (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  study_id uuid not null references public.studies (id) on delete cascade,
  response_id uuid not null unique references public.responses (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency = 'TRY'),
  state text not null default 'pending' check (state in ('pending', 'payable', 'paid', 'void')),
  payable_at timestamptz not null,
  void_reason text check (void_reason is null or void_reason in ('quality', 'study_withdrawn')),
  payout_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((state = 'void') = (void_reason is not null)),
  check ((state = 'paid') = (payout_id is not null))
);
create index if not exists earnings_person on public.earnings (user_id, state);
create index if not exists earnings_study on public.earnings (study_id, state);

alter table public.earnings enable row level security;

-- A reviewer reads their own earnings. A company reads none: it sees what a study spent (console_study_spend).
drop policy if exists earnings_own on public.earnings;
create policy earnings_own on public.earnings for select to authenticated using (user_id = (select auth.uid()));

-- An answer to a panel study earns the study's reward, once. Written by the trigger, as the answer is: the database,
-- not the browser, says who earned what (docs/architecture/security.md).
create or replace function private.earn_for_response() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  s public.studies%rowtype;
begin
  select * into s from public.studies where id = new.study_id;
  if s.audience ->> 'kind' is distinct from 'panel' or s.spec #> '{reward,per_task_minor}' is null then
    return new;
  end if;
  insert into public.earnings (org_id, study_id, response_id, user_id, amount_minor, currency, payable_at)
  values (new.org_id, new.study_id, new.id, new.user_id, (s.spec #>> '{reward,per_task_minor}')::bigint, s.spec #>> '{reward,currency}',
    new.created_at + interval '7 days')
  on conflict (response_id) do nothing;
  return new;
end $$;

drop trigger if exists responses_earn on public.responses;
create trigger responses_earn after insert on public.responses
  for each row execute function private.earn_for_response();

-- Pending earnings of `p_user` (all, when null) whose seven days are over become payable. A quality flag that is open
-- or confirmed holds one back (`P1B-04` adds the flags; until then nothing holds).
create or replace function private.earnings_mature(p_user uuid) returns void
language sql volatile set search_path = ''
as $$
  update public.earnings e set state = 'payable', updated_at = now()
  where e.state = 'pending' and e.payable_at <= now() and (p_user is null or e.user_id = p_user)
$$;

-- ── what the reviewer app calls ──────────────────────────────────────────────────────────────────────────────────────

-- The caller's earnings: totals by state, the next day something becomes payable, and a line per study.
create or replace function public.reviewer_earnings() returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_user uuid := private.account_caller();
begin
  perform private.earnings_mature(v_user);
  return jsonb_build_object(
    'currency', 'TRY',
    'pending', coalesce((select sum(amount_minor) from public.earnings where user_id = v_user and state = 'pending'), 0),
    'payable', coalesce((select sum(amount_minor) from public.earnings where user_id = v_user and state = 'payable'), 0),
    'paid', coalesce((select sum(amount_minor) from public.earnings where user_id = v_user and state = 'paid'), 0),
    'next_payable_at', (select min(payable_at) from public.earnings where user_id = v_user and state = 'pending'),
    'studies', coalesce((
      select jsonb_agg(jsonb_build_object('study', x.study_id, 'name', x.name, 'org', x.org, 'answers', x.answers,
          'pending', x.pending, 'payable', x.payable, 'paid', x.paid, 'void', x.void, 'last_at', x.last_at)
        order by x.last_at desc)
      from (
        select e.study_id, s.name, o.name as org, count(*) filter (where e.state <> 'void') as answers,
          coalesce(sum(e.amount_minor) filter (where e.state = 'pending'), 0) as pending,
          coalesce(sum(e.amount_minor) filter (where e.state = 'payable'), 0) as payable,
          coalesce(sum(e.amount_minor) filter (where e.state = 'paid'), 0) as paid,
          coalesce(sum(e.amount_minor) filter (where e.state = 'void'), 0) as void,
          max(e.created_at) as last_at
        from public.earnings e join public.studies s on s.id = e.study_id join public.organizations o on o.id = e.org_id
        where e.user_id = v_user
        group by e.study_id, s.name, o.name
      ) x), '[]'::jsonb)
  );
end $$;

-- 0022's task list, with each study's reward.
create or replace function public.reviewer_tasks() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_user uuid := private.account_caller();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'study', s.id, 'name', s.name, 'org', o.name, 'panel', p.name,
        'done', (select count(*) from public.responses r where r.study_id = s.id and r.user_id = v_user),
        'left', (select count(*) from public.tasks t
          where t.study_id = s.id
            and not exists (select 1 from public.responses r where r.task_id = t.id and r.user_id = v_user)
            and (select count(*) from public.responses r where r.task_id = t.id) < s.responses_per_task),
        'seconds_per_task', s.spec #>> '{estimate,seconds_per_task}',
        'reward_minor', s.spec #>> '{reward,per_task_minor}',
        'currency', s.spec #>> '{reward,currency}')
      order by s.published_at desc)
    from public.studies s
    join public.panels p on p.org_id = s.org_id and p.slug = s.audience ->> 'panel'
    join public.panel_members m on m.panel_id = p.id and m.user_id = v_user and m.state = 'active'
    join public.organizations o on o.id = s.org_id
    where s.status = 'published' and s.audience ->> 'kind' = 'panel'), '[]'::jsonb);
end $$;

-- ── what the console calls ───────────────────────────────────────────────────────────────────────────────────────────

-- What a study pays and has spent, for any member of its organization: the reward per task, the answers that earned,
-- their sum, and what the whole study would pay. Null figures for a study that pays nothing. No reviewer is named.
create or replace function public.console_study_spend(p_study uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  s public.studies%rowtype;
begin
  select * into s from public.studies where id = p_study;
  if s.id is null or not private.is_member(s.org_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if s.spec #> '{reward,per_task_minor}' is null then
    return jsonb_build_object('reward_minor', null, 'currency', null, 'answers', 0, 'spent_minor', 0, 'planned_minor', null);
  end if;
  return jsonb_build_object(
    'reward_minor', (s.spec #>> '{reward,per_task_minor}')::bigint,
    'currency', s.spec #>> '{reward,currency}',
    'answers', (select count(*) from public.earnings e where e.study_id = s.id and e.state <> 'void'),
    'spent_minor', coalesce((select sum(e.amount_minor) from public.earnings e where e.study_id = s.id and e.state <> 'void'), 0),
    'planned_minor', case when s.task_count is null then null
      else s.task_count::bigint * s.responses_per_task * (s.spec #>> '{reward,per_task_minor}')::bigint end
  );
end $$;

-- ── grants ───────────────────────────────────────────────────────────────────────────────────────────────────────────

revoke all on public.earnings from public, anon, authenticated;
grant select on public.earnings to authenticated;

revoke execute on function private.study_spec_problem(jsonb, text), private.earn_for_response(), private.earnings_mature(uuid)
  from public, anon, authenticated;
revoke execute on function public.reviewer_earnings(), public.reviewer_tasks(), public.console_study_spend(uuid) from public, anon, authenticated;
grant execute on function public.reviewer_earnings(), public.reviewer_tasks(), public.console_study_spend(uuid) to authenticated;
