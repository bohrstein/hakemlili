# Documentation index

Every document has one job. When two documents seem to disagree, the one listed as owner here wins and the other is a
bug to fix.

## Product (what we build and why)

| Document | Owns |
|---|---|
| `product/overview.md` | Purpose, customers, positioning, decisions already taken |
| `product/glossary.md` | Every term, its Turkish UI word and its name in code |
| `product/surfaces.md` | Console, desk, reviewer home, share pages; roles; navigation |
| `product/content-model.md` | Items, outputs, inputs, fields; the manifest format |
| `product/forms.md` | Answer types, layouts, the 20 presets, keyboard rules, form definition schema |
| `product/studies.md` | Datasets, slices, studies, tasks, groups, lifecycle, study spec schema |
| `product/insights.md` | Measures, dimensions, the query contract, what ships in which phase |
| `product/quality-and-abuse.md` | Quality signals, the four payout locks, protection by layer |
| `product/money.md` | Pricing, three revenue sources, earnings, payouts, the later ledger |

## Architecture (how it is built)

| Document | Owns |
|---|---|
| `architecture/overview.md` | Components, origins, environments, stack versions |
| `architecture/data-model.md` | Tables, columns, RLS model, RPC catalogue, invariants |
| `architecture/bucket-access.md` | Keyless access chain, IAM templates, media route, CORS |
| `architecture/security.md` | Threat model, isolation rules, secrets, share links, personal data |
| `architecture/decisions.md` | Decision log: what was decided, why, what it rules out |

## Design (how it looks)

| Document | Owns |
|---|---|
| `design/direction.md` | The idea of the look, the two themes, and the pictures of the screens that are not built yet (`design/comps/`) |

The rules a change is held to (tokens, components, the four rules of the look) are owned by `engineering/conventions.md`.

## Engineering (how we work)

| Document | Owns |
|---|---|
| `engineering/setup.md` | Local setup, environment variables, the human-only steps |
| `engineering/conventions.md` | Code structure, naming, UI and i18n rules |
| `engineering/database.md` | Migrations, RLS and RPC patterns, the scratch database |
| `engineering/testing.md` | What to test, where tests live, how to run them |
| `engineering/porting.md` | What comes from Review Desk and eval-share, file by file |
| `engineering/cutover.md` | The day hubx moves from the old apps to Hakemli: exports, the migration, the checklist |
| `engineering/cli.md` | The `hakemli` command line: settings, commands, exit codes, blind copies; its agent skill |

## Plan (what happens when)

| Document | Owns |
|---|---|
| `plan/roadmap.md` | Phases, exit criteria, what is deferred |
| `plan/implementation-plan.md` | Tasks of Phase 0, 1a and 1b with acceptance criteria |
| `plan/status.md` | Live progress, blockers, follow-ups. Agents update this file |
| `plan/backlog.md` | Feature candidates that are not scheduled |
| `plan/open-questions.md` | Questions for the accountant, lawyer and vendors; unwritten processes; hypotheses |

## Reference

| Document | Owns |
|---|---|
| `reference/sources.md` | External sources behind prices, methods and legal notes |
| `reference/platform-plani-v7.html` | The narrative plan in Turkish as of 15 November 2026. A snapshot: not maintained |

## Reading order for a new contributor

1. `product/overview.md` and `product/glossary.md`
2. `architecture/overview.md`
3. `plan/roadmap.md`, then `plan/status.md`
4. The documents your first task lists
