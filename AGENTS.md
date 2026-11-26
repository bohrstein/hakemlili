# Hakemli: guide for coding agents

Hakemli is a B2B tool plus a paid reviewer panel for human evaluation of generative-model outputs. A company connects its
own bucket, builds a **study** (data slice x form x audience), people answer on a keyboard-first **desk**, and results
become insights and shareable reports. Full picture: `docs/product/overview.md`. Vocabulary: `docs/product/glossary.md`.

This file is the single source of agent instructions. `CLAUDE.md` imports it and adds a few Claude-specific notes.

## Before you write anything

1. Read `docs/plan/status.md`: what is done, what is next, what is blocked.
2. Read your task in `docs/plan/implementation-plan.md` and every document it lists under "Read".
3. If the task touches the database, read `docs/engineering/database.md`; if it touches tests, `docs/engineering/testing.md`;
   if it puts anything on a screen, `docs/design/direction.md` and the "UI" part of `docs/engineering/conventions.md`.

## Hard rules

These hold even when a task description seems to say otherwise. If a rule blocks you, stop and tell the user.

1. **Secrets.** Never ask the user to paste a key, token or password into chat, never print one, never write one to a
   file. The human enters secrets with `read -s` or the provider's own prompt. `.env*` stays git-ignored. No deployed app
   holds a Supabase service-role key.
2. **Model identity.** Never write the name or codename of a model under evaluation into code, docs, tests, fixtures,
   seeds, migrations, UI text, bucket keys or logs. A model is a customer-supplied `variant` label, which is data.
   Fixtures use `model-a`, `model-b`.
3. **Customer media.** Buckets stay private and bytes never pass through our servers: we sign a short-lived link and
   redirect. Never proxy, copy, cache or publish customer objects.
4. **Tenancy.** Every tenant table has `org_id` and row-level security. A table without RLS and without an isolation
   test is not done.
5. **Blind data.** `variant` and fields marked hidden never leave the database toward a desk or share client.
6. **Money.** Amounts are integers in minor units (kuruş, cent) with a currency code. No floats, ever.
7. **Tests.** Run `pnpm test` inside the package (never bare `vitest`). Never skip, delete or loosen a failing test to
   get green: report it and stop.
8. **Git.** Do not commit, push or open a pull request unless the user asks.
9. **The old systems are production.** The deployed Review Desk and eval-share, and the Supabase project behind them,
   belong to hubx's daily work. Treat their repositories as read-only reference and never change their data or settings.
10. **Human steps.** Creating cloud accounts or projects, buying domains, changing DNS, production deploys, and anything
    that costs money are the user's. Prepare the exact steps and ask.
11. **Phase gates.** Build only what the current phase lists. Deferred items (double-entry ledger, CLI and agent skill,
    advanced insights, public API, set layouts, marking) wait for their phase even if they look easy.
12. **Scope.** Do the task you were given. Write other problems you notice into `docs/plan/status.md` under "Follow-ups".

## How we work

- **Language.** The user writes Turkish: answer in Turkish. Code, comments, docs and commit messages are English.
  UI text lives in message catalogs, Turkish first; never hard-code a UI string.
- **Small steps.** Pure logic and SQL get their tests first. UI is verified in the browser, not assumed.
- **Docs are part of the change.** If you change a fact that a document states (a table, a route, a rule, a number),
  update that document in the same change. If a decision changes, add an entry to `docs/architecture/decisions.md`.
  The same goes for a package's `AGENTS.md`: a change that makes a line of it false (a new area or gate list, a renamed
  test, a moved folder) fixes that line in the same change. Keep them short; what a document owns stays in the document.
- **Report honestly.** Say what you verified and how, what you could not verify, and what you skipped.

## Definition of done

- The task's acceptance criteria in the implementation plan are met and you ran them.
- `pnpm check` is green at the repository root.
- New tables have RLS, grants and an isolation test; new RPCs have an authorization test.
- No hard-coded UI strings, colours outside tokens, secrets, or model names. Lint and tests catch the first two; they
  are nets, so still look.
- A new base component is on `/dev/ui`, and anything visible was looked at in the browser at desktop and phone width.
- `docs/plan/status.md` is updated: task state, date, one line on what changed, follow-ups.

## Stack

Node 22, pnpm 10 workspaces, TypeScript (strict), Next.js 15 (App Router) with React 19, Tailwind CSS 4, TanStack Query,
zod, Vitest 3, Supabase (Postgres, Auth, Queues/Cron), Vercel, AWS SDK v3. Versions and reasons:
`docs/architecture/overview.md`. Do not add a dependency without saying why in your report.

## Map

| Path | What lives there | Document |
|---|---|---|
| `apps/web` | Console, desk, later reviewer home and ops | `docs/product/surfaces.md` |
| `apps/share` | Report links, later public tests | `docs/architecture/security.md` |
| `packages/core` | Pure, tested logic; no I/O, no React | `docs/product/forms.md`, `docs/product/studies.md` |
| `packages/forms` | The desk (React) | `docs/product/forms.md` |
| `packages/db` | Migrations, RPC client, database tests | `docs/architecture/data-model.md`, `docs/engineering/database.md` |
| `packages/connectors` | Bucket access, server only | `docs/architecture/bucket-access.md` |
| `packages/ui` | Tokens and base components | `docs/engineering/conventions.md`, `docs/design/direction.md` |
| `tools/*` | Scripts a person runs over files they exported (`timing-baseline`) | `docs/engineering/conventions.md`, `docs/engineering/setup.md` (H-15) |
| `tools/cli` | `hakemli`, the command line over the key API, and its agent skill (`skill/hakemli/SKILL.md`) | `docs/engineering/cli.md` |
| `infra` | IAM and CloudFormation templates | `docs/architecture/bucket-access.md` |

`apps/web`, `packages/core`, `packages/db`, `packages/forms` and `packages/ui` each have an `AGENTS.md` (with a
`CLAUDE.md` that imports it) holding what is specific to working there: the gate tests that make you list a new thing
on purpose, the traps, the places a change reaches. Read it when you work in that folder; it points at the documents and
does not repeat them.

## Commands

```bash
pnpm check                    # everything: typecheck, lint, tests
pnpm --filter @hakemli/core test
pnpm --filter @hakemli/db test        # starts its own scratch Postgres, see docs/engineering/database.md
pnpm --filter @hakemli/connectors test:local   # a real development bucket through an SSO profile; never in the gate
pnpm dev                      # web :3030, share :3031; every token and base component is on :3030/dev/ui
pnpm local:start              # a local Supabase to sign in against; then local:migrate, local:org, local:env
pnpm local:seed               # the same made-up data on every laptop: organization demo, studies, a panel, results
                              # (README.md, "Quick start"; docs/engineering/setup.md, "A local stack")
```
