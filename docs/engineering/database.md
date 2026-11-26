# Database

Everything about writing and testing SQL. The table and function list is in `../architecture/data-model.md`; the rules
it must obey are in `../architecture/security.md`.

## Migrations

- Location: `packages/db/migrations/NNNN_what.sql`, applied in number order, forward only.
- **Idempotent.** Running a file twice changes nothing: `create table if not exists`, `create or replace function`,
  `drop policy if exists` then `create policy`, `drop trigger if exists` then `create trigger`. A test runs every
  migration twice.
- Order inside a file: tables and indexes, `enable row level security`, policies, functions, then grants and revokes.
- A migration that deals data (for example default plans) is deterministic and safe to rerun.
- Agents never apply a migration to a hosted project. That is human step H-09.

## Tables

```sql
create table if not exists public.datasets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  slug text not null,
  name text not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (org_id, slug)
);
alter table public.datasets enable row level security;

drop policy if exists datasets_read on public.datasets;
create policy datasets_read on public.datasets for select to authenticated
  using (private.is_member(org_id));

revoke all on public.datasets from anon, authenticated;
grant select on public.datasets to authenticated;
```

- Start from no access: revoke everything from `anon` and `authenticated`, then grant exactly what a policy allows.
- Writes go through functions unless a direct write is simple and safe, in which case the policy uses
  `private.has_role(org_id, 'editor')`.
- Check constraints for every enum-like text column.

## Functions

Default shape, `security invoker`, so RLS applies:

```sql
create or replace function public.console_dataset_variants(p_dataset uuid)
returns table (variant text, items bigint)
language sql stable set search_path = ''
as $$
  select i.variant, count(*) from public.items i
  where i.dataset_id = p_dataset and i.variant is not null
  group by i.variant order by i.variant collate "C"
$$;
```

When a function must cross RLS, `security definer` with the three guards:

```sql
create or replace function public.desk_claim(p_study uuid, p_group integer default null)
returns integer language plpgsql security definer set search_path = ''
as $$
begin
  if not private.may_take(p_study) then raise exception 'not allowed' using errcode = '42501'; end if;
  -- ... select ... for update skip locked ...
end $$;
revoke execute on function public.desk_claim(uuid, integer) from public, anon;
grant execute on function public.desk_claim(uuid, integer) to authenticated;
```

1. `set search_path = ''` and schema-qualify every name.
2. Authorization is the first statement.
3. `execute` is revoked from `public` and granted to named roles.

Other rules:

- In `plpgsql` functions that return a table with column names equal to table columns, add
  `#variable_conflict use_column` or qualify every reference.
- Anything the browser must not set (author, timestamps, duration) is set by a trigger or inside the function.
- Concurrency-sensitive selection uses `for update skip locked`.
- Seeded shuffles rank by `md5(seed || ':' || key)`, then by id, and compare text with `COLLATE "C"`. `core` has the same
  md5 (`md5Hex`; `md5Hash` for the first 32 bits as a number, `('x' || left(md5(s), 8))::bit(32)::bigint` in SQL) and
  compares with `compareBytes`, so SQL and the TypeScript reference agree on order whatever the database's collation
  (D-029). A test runs both over the same rows.
- A key that stops one row from being deleted, where a cascade from above also removes the rows on both sides (an item
  in a frozen slice, when its dataset or organization goes), is `deferrable initially deferred`. Each cascade runs as
  its own statement, so `restrict` and `no action` fail halfway through the cascade. A test that checks such a key runs
  `set constraints all immediate`, since a rolled-back test never reaches the commit.
- An append-only table with keys that become null when their row goes (`on delete set null`) needs a trigger that
  allows exactly that change: the key action is an update, and a trigger refusing every update would make the row it
  points at impossible to remove (`response_history`, 0007).
- Text tidied to match core's JavaScript (`toLowerCase`) lowers with `collate "und-x-icu"`: `lower()` follows the
  database's locale, and in the C locale it leaves Ç and İ alone.
- Token checks hash in SQL: `encode(sha256(convert_to(p_token, 'UTF8')), 'hex')`.
- A visitor's function (`share_*`, the only ones granted to `anon`) checks a secret's shape before hashing it and
  answers null for anything that is not a live link, so a caller cannot tell a revoked link from an unknown one
  (`private.live_link`, 0009).

## Scratch database

Database tests run against a throwaway Postgres cluster on this machine, never against a hosted project.

- **You do not start it.** `pnpm --filter @hakemli/db test` (and so `pnpm check`) starts a cluster under
  `packages/db/.scratch`, recreates the database `hakemli_test`, applies the Supabase shim and every migration, runs the
  tests, and stops the cluster again.
- **By hand**, to look around with `psql`:

  ```bash
  pnpm --filter @hakemli/db db:up      # prints the connection URL; the cluster keeps running
  pnpm --filter @hakemli/db db:reset   # drop, recreate, reapply
  pnpm --filter @hakemli/db db:down    # stop and delete
  ```

  A cluster started this way is reused by the tests and left running.
- **Binaries.** `initdb` and `pg_ctl` come from the PATH, or from the folder in `HAKEMLI_PG_BIN`. The cluster is
  initialized with `LANG=C LC_ALL=C --locale=C` (a default locale fails on macOS), listens on loopback only, on the
  first free port from 55440.
- **No autovacuum.** Recreating the database also turns autovacuum off for the scratch cluster (`alter system`). Tests
  write and roll back; an autovacuum `analyze` that ran while a test held thousands of uncommitted rows took the table
  for empty, and the next plan looped over every row under row-level security (the 10,000-line import test then ran
  for minutes, depending on when autovacuum happened to start).
- **Collation.** The scratch cluster is in the C locale; a hosted database is not. A test that proves byte order
  changes a column's collation to `en-x-icu` first (slices, study pairs).
- **Another database.** `HAKEMLI_TEST_DATABASE_URL` points the tests at an existing database instead, for example
  `supabase start`. It must be on this machine: any other host is refused.

### The Supabase shim (`packages/db/test/auth-shim.sql`)

What a bare Postgres lacks: roles `anon`, `authenticated`, `service_role`; schema `auth` with `auth.users`, `auth.uid()`,
`auth.jwt()`, `auth.role()`; and Supabase's default privileges, which grant everything new in `public` to the API roles.
The last point matters: because the shim hands out those grants, a migration that forgets a `revoke` fails the
"anon reads nothing" test instead of passing by accident.

The shim is looser than the real thing. The local Supabase stack's `auth.users` has no default for `id`, `created_at`
or `updated_at`; Auth reads `confirmation_token`, `recovery_token`, `email_change_token_new` and `email_change` as text
that is never null; and a person who can really sign in has an `auth.identities` row (`provider` `email`), a table the
shim does not have. Code that creates accounts (`scripts/seed.ts`) therefore looks at which columns exist, and a check
that passes on the scratch database is finished only after a run against the local stack.

### Writing a database test

Tests live beside the migrations: `packages/db/migrations/__tests__/NNNN_what.test.ts`.

```ts
import { DENIED, inTx } from '../../test/helpers';

it('shows a member nothing of another organization', () =>
  inTx(async (db) => {
    await db.admin();                               // arrange as the database owner
    const org = await db.org('acme');
    const stranger = await db.person('x@elsewhere.test');
    await db.as(stranger);                          // act as a signed-in user
    expect(await db.count('public.organizations')).toBe(0);
    expect(await db.errorOf(`select * from public.console_members($1)`, [org])).toBe(DENIED);
  }));
```

- `inTx` runs the test in one transaction and always rolls it back.
- `db.as(person)`, `db.anon()`, `db.service()`, `db.admin()` switch role and token claims the way Supabase would.
- `db.errorOf(sql)` returns the SQLSTATE of a statement that should fail (or null) and keeps the transaction usable.
- `db.person(email)` creates an account as a fixture, around the sign-up gate; `db.signUp(email)` does what Supabase
  Auth does on a first sign-in and goes through the gate. Outside a transaction use `existingAccount(client, email)`.
- A test that needs two sessions uses `connect()` and must clean up after itself; see the race test in
  `0001_tenancy.test.ts`.
- `db.rpc` stands in for a Supabase client: `db.rpc.rpc(fn, args)` calls `public.<fn>` with named arguments as the
  current role and answers `{ data, error }` in JSON the way PostgREST does (a timestamp as text, a refusal as its
  SQLSTATE). Pass it to the typed wrappers and the importer (`src/__tests__/importer.test.ts`) to test them against
  the real schema. Fixtures (`db.person`, `db.memberOf`) need the owner: call `db.admin()` first when acting as
  someone else.
- After writing a protection, break it once on purpose and see the test fail. A test that cannot fail proves nothing.

## What every schema change must test

| Change | Test |
|---|---|
| New tenant table | A member of organization B sees zero rows of organization A; `anon` sees none |
| New policy | The lowest role that should pass passes; the next lower role fails |
| New function | Allowed caller succeeds; wrong organization, wrong role and `anon` each fail |
| Desk output | Contains no `variant` and no hidden field in a blind study |
| Claim or queue | Two concurrent callers never receive the same group or task |
| Any migration | Applying it twice is a no-op |

## The local Supabase stack

`supabase/config.toml` describes a local stack (database, Auth, API, a mail catcher) on ports of our own, so it can run
beside another project's. It is for trying sign-in and the console against the real services; the gate tests do not
need it. Setup and the commands are in `setup.md` ("A local stack").

- `pnpm --filter @hakemli/db local:migrate` applies `packages/db/migrations` to it, as the same `postgres` role the
  hosted SQL editor uses. It refuses any address that is not this machine.
- `pnpm --filter @hakemli/db local:org <slug> <name> <owner e-mail>` runs `ops_org_create`.

## Hosted project

- One production project in Frankfurt; a staging project appears when money enters the system.
- Point-in-time recovery is a paid add-on and becomes mandatory with the ledger (Phase 2).
- Types for the client are written beside each wrapper in `packages/db/src` (`console.ts`, `connections.ts`,
  `datasets.ts`) and every answer is parsed with zod at the boundary; no types are generated from the schema.
