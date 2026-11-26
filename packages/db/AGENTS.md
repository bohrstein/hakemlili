# packages/db: guide for agents

SQL migrations, the typed wrappers the apps call, the database test harness and the scripts for the local Supabase
stack. The root `AGENTS.md` still holds; this file is what is specific here. The rules live in
`docs/engineering/database.md` (read it before writing SQL), `docs/architecture/data-model.md` (tables and functions)
and `docs/architecture/security.md`. This file points at them and does not repeat them.

## Where things are

| Path | What |
|---|---|
| `migrations/NNNN_what.sql` | Forward only, idempotent. Take the number after the last file. |
| `migrations/__tests__/NNNN_what.test.ts` | One test file per migration. `migrations.test.ts` is the gate for the whole schema. |
| `src/<area>.ts` | One typed wrapper module per area (`console`, `desk`, `panels`, `reviewer`, `staff`, ...), tests in `src/__tests__`. |
| `src/rpc.ts` | `call`, `shaped`, `DbError` and the SQLSTATE to code map every wrapper goes through. |
| `test/` | The harness: `scratch.ts` (the throwaway Postgres), `auth-shim.sql`, `helpers.ts` (`inTx`, `db.as`, `db.rpc`). |
| `scripts/` | `db.ts` runs the scratch cluster by hand; `local.ts` and `seed.ts` drive the local Supabase stack. |

## Rules that bite here

1. **`migrations.test.ts` fails until you list a new thing on purpose.** Each list is a review moment: write the reason,
   do not edit a list only to get green.
   - A `security definer` function or trigger goes in `DEFINER` with why it must cross row-level security.
   - A public table without `org_id` goes in `NOT_TENANT` (only a person's own rows, never a company's).
   - A public function starts with an audience: `console`, `desk`, `share`, `ops`, `api`, `reviewer` or `staff`.
     Only `api_*`, `share_*` and `desk_link_peek` are callable by `anon`; `ops_*` is for the service role only.
   - Every public table is named as `public.<table>` in a test, and every public function in a test or a wrapper.
2. **A wrapper goes through `call()` and `shaped(zod)`.** A refusal becomes a `DbError` with a closed code and the
   interface shows a sentence from its catalog; the database's own message never travels on. A new SQLSTATE meaning is
   one entry in `BY_STATE` (`rpc.ts`). Export the module from `src/index.ts`. No React, `ui`, `forms` or `connectors`
   here (eslint). Types are written by hand beside the wrapper, not generated.
3. **Tests.** Run `pnpm test` in this package: it starts its own scratch Postgres (`initdb` and `pg_ctl` on the `PATH`,
   or `HAKEMLI_PG_BIN`). Files run one after another and each test runs in `inTx`, rolled back at the end. What a schema
   change must test is the table in `database.md`. Break a protection once on purpose and watch its test fail.
4. **`pnpm db:down` deletes the cluster** (`packages/db/.scratch`). To stop it and keep it:
   `pg_ctl -D packages/db/.scratch/pgdata -m fast stop`. A cluster `db:up` started is reused by the tests.

## The scratch database is not the real stack

`test/auth-shim.sql` stands in for Supabase Auth with the few columns the migrations read. The real local stack
(`pnpm local:start`) is stricter, so code that passes on the scratch database can still fail there:

- Real `auth.users` has no default for `id`, `created_at` or `updated_at`.
- Auth reads `confirmation_token`, `recovery_token`, `email_change_token_new` and `email_change` as text that is never
  null, and a person who can really sign in has an `auth.identities` row (`provider` `email`). The shim has no such table.

`scripts/seed.ts` (`account()`) looks at which columns exist and fills the ones that are there. Anything that creates
accounts needs the same care, and its last check is a run against the local stack, not only the tests.

## Local scripts and the seed

`pnpm local:migrate | org | switches | staff | seed` refuse any address that is not this machine
(`HAKEMLI_LOCAL_DATABASE_URL`). The hosted project gets SQL from a person (H-09): prepare the file, do not apply it.
Never delete or update rows of an append-only table such as the audit log, not even on the local stack.

`pnpm local:seed` fills a stack with the same made-up data on every laptop (organization `demo`; setup:
`docs/engineering/setup.md`, "The same data on every laptop"). It acts as each person through the real functions, so a
new function or a new screen state is a reason to extend it, with its case in `scripts/__tests__/seed.test.ts`. The seed
holds text only, `model-a` and `model-b` for variants, and `example.com` addresses.
