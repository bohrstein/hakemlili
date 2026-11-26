# Hakemli

Hakemli lets a company put the outputs of its generative models (text, image, audio, video) in front of people, collect
their judgments through simple keyboard-first forms, and read the result as insights it can share by link. The media stays
in the company's own cloud bucket. Reviewers are the company's own team, an invited paid panel, or anyone holding a link.

It grows out of two tools that already run in production for one company (hubx): **Review Desk** (review, groups, picks,
insights) and **eval-share** (private report links).

## Status

Built and tried against a local Supabase: sign-in and members, bucket connections (S3 and Google Cloud Storage),
datasets and manifest imports, slices, every form preset (pairs, sets, rankings, sliders, scores against a hidden
reference), the desk on a keyboard and on a phone, results with intervals and reviewer agreement, frozen reports shared
by link, organization API keys and the `hakemli` command line. Not yet: anything that needs the company to exist
(paid reviewers, payouts), and checks against real buckets and the hosted project. The live state is
`docs/plan/status.md`.

## Quick start

Everything below runs on your machine. It needs no account, no cloud bucket and no secret: the local Supabase stack
sends no real mail (codes land in a mail catcher) and holds no real data.

### 1. Install the tools

| Tool | Version | macOS (Homebrew) | Elsewhere |
|---|---|---|---|
| Node | 22 (`.nvmrc`) | `brew install node@22`, or nvm and `nvm install` in the repository | <https://github.com/nvm-sh/nvm> |
| pnpm | 10 (pinned in `package.json`) | `corepack enable` (comes with Node) | same |
| PostgreSQL binaries | 15 or newer (`initdb`, `pg_ctl`) | `brew install postgresql@15`, then put `$(brew --prefix postgresql@15)/bin` on your `PATH` | your package manager; or set `HAKEMLI_PG_BIN` to the folder that has them |
| Docker | any recent | Docker Desktop | Docker Engine |
| Supabase CLI | 2.x | `brew install supabase/tap/supabase` | <https://supabase.com/docs/guides/local-development/cli/getting-started> |

PostgreSQL is for the database tests (they start a throwaway cluster of their own); Docker and the Supabase CLI are for
running the app.

### 2. Install and check

```bash
git clone <this repository> hakemli && cd hakemli
nvm use            # only with nvm
corepack enable
pnpm install
pnpm check
```

`pnpm check` typechecks, lints and runs every package's tests. It should end with every test passing. If it says it
cannot run `initdb`, PostgreSQL's `bin` folder is not on your `PATH` (or set `HAKEMLI_PG_BIN`).

### 3. Run it

With Docker running:

```bash
pnpm local:start                                         # the local Supabase stack (first run downloads images)
pnpm local:migrate                                       # applies packages/db/migrations
pnpm local:org deneme "Deneme Şirketi" owner@example.com  # an organization and its owner
pnpm local:switches open                                 # reviewer sign-up and public tests (D-046)
pnpm local:env                                           # writes apps/web/.env.local and apps/share/.env.local
pnpm dev                                                 # web on :3030, share on :3031
```

Open <http://localhost:3030>, enter `owner@example.com`, read the six-digit code at <http://127.0.0.1:55424> (the mail
catcher) and enter it. You are in the console of "Deneme Şirketi".

To go from there to a study shared by link with the made-up data in `samples/`, follow
`docs/engineering/setup.md`, "Try Phase 1a locally". To see every screen with data in it at once, run
`pnpm local:seed` once on a stack with no `demo` organization yet ("The same data on every laptop" in the same
document): studies in every state, a panel of reviewers, results by age and gender, earnings and flags.
`pnpm local:stop` stops the stack and keeps its data.

### When something is in the way

| You see | Do |
|---|---|
| `Cannot run "initdb"` in `pnpm check` | Put PostgreSQL 15+'s `bin` on the `PATH`, or `export HAKEMLI_PG_BIN=<that folder>` |
| `port is already allocated` from `pnpm local:start` | Another Supabase stack uses 55421-55424: stop it (`supabase stop` in its folder) |
| `No local stack` from `pnpm local:env` | Run `pnpm local:start` first, with Docker running |
| Port 3030 or 3031 in use | Stop what uses it; both apps keep their ports, since the origins are written into `.env.local` |
| No code arrives | Codes go only to invited addresses or the organization's domain; read them at <http://127.0.0.1:55424> |
| pnpm or Node complains about its version | `node --version` must say 22: `nvm use` (or Node 22 first on the `PATH`), `corepack enable`, then `pnpm install` again |

## Commands

| Command | Does |
|---|---|
| `pnpm check` | Typecheck, lint and tests of every package |
| `pnpm dev` | Both apps with hot reload |
| `pnpm test` | Tests only; in one package: `pnpm --filter @hakemli/core test`, or `pnpm test` inside it |
| `pnpm local:start`, `pnpm local:stop` | The local Supabase stack |
| `pnpm local:migrate` | Applies every migration to the local stack (safe to repeat) |
| `pnpm local:org <slug> "<name>" <owner e-mail>` | An organization with its owner, on the local stack |
| `pnpm local:switches open\|closed` | Reviewer sign-up and public tests on the local stack (closed unless set, D-046) |
| `pnpm local:staff <e-mail>` | Makes an address that has signed in once one of our staff, for `/ops` |
| `pnpm local:seed` | Fills an empty local stack with the same made-up data on every laptop (organization `demo`); run again, it changes nothing |
| `pnpm local:env` | Writes the apps' `.env.local` from the local stack; leaves set values alone |
| `tools/cli/bin/hakemli.mjs <command>` | The command line, with an organization key (`docs/engineering/cli.md`) |

## Where to look

| You want to | Read |
|---|---|
| Understand the product in ten minutes | `docs/product/overview.md`, then `docs/product/glossary.md` |
| Set up more than the quick start (real buckets, environment variables) | `docs/engineering/setup.md` |
| Know what to build next | `docs/plan/status.md`, then the task in `docs/plan/implementation-plan.md` |
| See how the system fits together | `docs/architecture/overview.md` |
| Work as a coding agent | `AGENTS.md` (Claude Code reads it through `CLAUDE.md`) |
| Find every document | `docs/README.md` |

## Layout

```
apps/web             console (/c), desk (/d), the key API (/api/v1); reviewer home and ops later
apps/share           report links and, later, public tests; a separate origin
packages/core        pure logic: forms, keymaps, dealing, sampling, stats, manifest, study spec, insights
packages/forms       the desk: the React renderer for every form
packages/db          SQL migrations, typed RPC wrappers, database tests
packages/connectors  bucket access (S3, Google Cloud Storage), server only
packages/ui          design tokens and base components
tools/cli            hakemli, the command line, and its agent skill
tools/timing-baseline   seconds per task from the old Review Desk's exports (run by a person)
tools/migrate-review-desk   the old Review Desk's exports into Hakemli (unused, D-039)
supabase             the local stack's settings (ports 55421-55424)
samples              made-up data for trying the product
scripts              local helpers (local-env.sh)
infra                IAM and CloudFormation templates, the sign-in mail
docs                 everything in "Where to look"
```

Values never go into the repository: `.env.local` files are ignored, the `.env.example` files list names only.
