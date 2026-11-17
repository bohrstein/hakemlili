# Porting from Review Desk and eval-share

Two working applications already contain much of the core. Their repositories are **read-only reference**; their
deployments are production for hubx until the cutover in task `P1A-14`.

| Old application | Path | Is |
|---|---|---|
| Review Desk | `~/Desktop/jobs/hubx/projects/aim/aim-video-review` | Next.js 15 app: review feed, A-Z groups, UGC picks, failures, insights |
| eval-share | `~/Desktop/jobs/hubx/projects/aim/aim-eval-share` | Next.js 15 app: sealed HTML reports behind private links |

Do not copy model names, bucket names, project references or any `.env` content from them.

## Review Desk: file by file

| Old file | Becomes | How |
|---|---|---|
| `lib/groups.ts`: `dealGroups`, `fnv1a` | `core/src/dealing` | Generalize: any group count and size, `balance_by` fields. Keep old cases as parity tests |
| `lib/groups.ts`: tallies, states, `boardKey` | `core/src/groups`, `forms` board | Generalize from letters A-Z to numbered groups |
| `lib/ugc.ts`: `dealUgcGroups`, tallies, `groupState`, `myOpenGroup`, `nextUndecided`, `ago` | `core/src/dealing`, `core/src/groups` | Merge with the above; one implementation |
| `lib/ugc.ts`: `ugcKey`, `UGC_SHORTCUTS` | Replaced by the generated keymap | Old cases become parity tests of `core/src/forms/keymap` |
| `lib/keys.ts` | Replaced by the generated keymap | Same |
| `lib/filters.ts` | `core/src/filters` | Generalize from fixed keys to dataset fields; URL parsing and serialization stay |
| `lib/tags.ts` | `core/src/tags` | As is; used by `multi` with `allowCustom` |
| `lib/csv.ts`, `lib/download.ts` | `core/src/csv`, `ui` | As is |
| `lib/mediaKey.ts` | `core/src/storageKey` | Generalize: validate a relative key; allowed prefixes come from the connection |
| `lib/access.ts` | `org_domains` in the database | The hard-coded email domain becomes data |
| `lib/s3.ts` | `connectors/src/connector.ts` and the credential sources (`*Source.ts`) | Rewritten around credential sources |
| `lib/supabase/*`, `middleware.ts` | `apps/web/lib/supabase/{browser,server,session}.ts`, `apps/web/middleware.ts` | As is, with their tests; the middleware also sets the security headers |
| `lib/types.ts`, `lib/labels.ts` | Not ported | The fixed `Video` shape is replaced by items and fields |
| `lib/data/backend.ts`, `hooks.ts` | Pattern only | The `Backend` interface with a Supabase and a demo implementation is the model for typed RPC wrappers |
| `components/review/Player.tsx`, `Inputs.tsx` | `packages/forms/src/media` (`MediaStage`, viewers, inputs column) | Generalized to parts and modalities (`P1A-03`) |
| `components/review/ReviewDesk.tsx`, `Actions.tsx`, `Panels.tsx` | `forms` desk shell | Rebuilt on the form definition |
| `components/groups/Board.tsx`, `Strip.tsx`, `GroupHeader.tsx` | `forms` board | Generalize |
| `components/ugc/*` | Desk in `shared` mode, plus the insight drill-down | The "stacks" become a filtered result list |
| `components/insights/Insights.tsx` | Results page | Rebuilt on `console_insight` |
| `app/api/media/route.ts` | `apps/web/app/api/media`, `apps/web/lib/media.ts` | Rewritten in `P0-08`: permission from `console_media_grant`, credentials from the connector, tests for every status |
| `supabase/migrations/*.sql` | Reference for patterns | Queue, progress, facets, groups deal, claim with `skip locked` |
| `scripts/reviewer-users.mjs` | Ops script pattern | Creating users without sending mail; later replaced by invites |

## eval-share: file by file

| Old file | Becomes | How |
|---|---|---|
| `lib/vault.ts`, `lib/token.ts` | `core/src/node` (Node-only entry) | As is, with tests |
| `lib/csp.ts`, `lib/pages.ts` | `apps/share` | As is; add the `sandbox` directive. Done (`P1A-12`): `apps/share/lib/csp.ts`, `apps/share/lib/pages.ts` (words from the share catalogs). `inlineScriptHashes` from `lib/prepare.ts` moved to `core/src/node/scripts.ts` |
| `lib/prepare.ts`, `report/media-layer.js`, `scripts/share.ts prepare` | Ops tool for the one existing report format | Not a product feature. Keep working for hubx; do not generalize |
| `lib/rpc.ts` | `db` RPC wrappers | `share_open`, `share_media_ok`. Done: `packages/db/src/reports.ts`, called through `apps/share/lib/deps.ts` with the anonymous key |
| `app/r/[token]/route.ts`, `app/r/[token]/m/[...key]/route.ts` | `apps/share`, same paths | As is, with tests; media signing through the connector. Done: the logic in `apps/share/lib/share.ts`; the local-file mode (`SHARE_DEV_FILE`) is not ported, a local report is uploaded to the local stack instead |
| `supabase/migrations/0001_eval_share.sql` | `reports`, `report_media`, `share_links` and `share_*` functions | Add `org_id`; publishing becomes a `console_*` function instead of a service-role call. Done: `packages/db/migrations/0009_reports.sql` |
| `scripts/share.ts` (`publish`, `link`, `links`, `revoke`) | Console screens | The CLI stays usable until the screens exist. Done: `/c/[org]/reports` (upload, link, opens, revoke, take down); `prepare` stays with the ops tool |

## The 81 existing tests

| Old test file | Tests | Fate | New location |
|---|---|---|---|
| Review Desk `csv`, `tags` | 3 | Port as is | `packages/core/src/__tests__/csv.test.ts`, `packages/core/src/__tests__/tags.test.ts` (`parity: review desk`) |
| Review Desk `mediaKey`; eval-share `mediaKey` | 5 | Port into `storageKey`, generalized | `packages/core/src/__tests__/storageKey.test.ts` (`parity: review desk and eval-share`; the two old files were identical; the `mediaUrl` case is not ported: a route concern, built in `P0-08`) |
| Review Desk `access` | 2 | Replaced by database tests on `org_domains` | `packages/db/migrations/__tests__/0001_tenancy.test.ts` ("joins someone on an organization domain as a viewer, and no one else", "knows which addresses may get an account") |
| Review Desk `middleware` | 5 | Ported as is | `apps/web/lib/supabase/__tests__/session.test.ts` (`describe('parity: review desk')`) |
| Review Desk `groups` | 13 | Dealing and tallies port as parity tests; board keys move to the keymap | 10 in `packages/core/src/__tests__/dealing.test.ts` (4) and `packages/core/src/__tests__/groups.test.ts` (6); the 3 `boardKey` cases: `packages/core/src/forms/__tests__/keymap.test.ts` (`parity: review desk boardKey`; groups are numbered now, a letter opens the group of its place in the alphabet) |
| Review Desk `ugc` | 13 | Same | 9 in `packages/core/src/__tests__/dealing.test.ts` (2) and `packages/core/src/__tests__/groups.test.ts` (7); the 3 `ugcKey` cases: `packages/core/src/forms/__tests__/keymap.test.ts` (`parity: review desk ugcKey`; `A` no longer switches auto-advance); the `stackRows` case: not ported: it flattens the old fixed `Video` shape, which is not ported |
| Review Desk `keys` | 8 | Parity tests of the generated keymap | `packages/core/src/forms/__tests__/keymap.test.ts` (`parity: review desk keys`; on purpose: `U` is undo and `D` judges nothing, digits do; the filters panel is not on the desk) |
| Review Desk `filters` | 6 | Parity tests of generalized filters | 5 in `packages/core/src/__tests__/filters.test.ts` (`parity: review desk`); the `effectiveValues` case is not ported: it is specific to the failures page and the old video shape |
| eval-share `vault`, `token` | 6 | Port as is | `packages/core/src/node/__tests__/vault.test.ts`, `packages/core/src/node/__tests__/token.test.ts` (`parity: eval-share`) |
| eval-share `prepare` | 10 | Stay with the ops tool | later: ops tool for the existing report format (no task id; not part of `core`) |
| eval-share routes | 10 | Port as is into `apps/share` | 8 in `apps/share/lib/__tests__/share.test.ts` (`parity: eval-share GET /r/[token]`, `parity: eval-share GET /r/[token]/m/[...key]`); the 2 local-file cases are not ported with the local-file mode. The `inlineScriptHashes` case of `prepare`: `packages/core/src/node/__tests__/scripts.test.ts` (`parity: eval-share`) |

Done means: every old test is either ported or has a named successor, and this table is updated with the new path.

## Feature parity checklist (Phase 1a must cover all of these for hubx)

- [x] Review feed: one clip at a time with prompt and inputs, thumbs up or down, free tags, notes; filters by field; progress
  (`P1A-04`, `P1A-09`: the desk with `binary` + free tags + a comment, the inputs the form shows, progress; filtering by
  field is a study's slice (`P1A-05`), not a panel on the desk)
- [x] Groups: fixed groups of 100 dealt once with a seed, balanced across fields; claim a group; strip of cells; resume
  (`P1A-06`, `P1A-09`, tried with two reviewers in the browser)
- [x] Reviewers do not see each other's verdicts while judging (independent mode) (`P1A-08` by construction and tests,
  `P1A-09` in the browser)
- [x] Picks: one decision per clip with its author, any member can change it; two stacks with who decided; move between stacks
  (shared mode, `P1A-08`; in the browser at `P1A-14`: a decision changed by another member moved its clip from one
  option to another, the desk showed the new decision, and the results page's answers per option name who decided)
- [x] Failures: attempts with no output, judged as justified or unjustified (an item whose output is the failure message
  (`P0-10`'s mapping), a `classify` study over them; the migration writes the old judgments as one, `P1A-14`)
- [x] Insights: share by field, tag counts, failure categories; export as CSV and JSON (`P1A-11`: the results page,
  breakdown by any dimension field; a tags question's label frequency; a `classify` question's option shares; CSV and
  JSON per card)
- [x] Keyboard-only operation, help overlay on `?` (`P1A-02`, `P1A-04`; the overlay lists every key)
- [x] Private report links: expiry, revoke, open counts, media through the link (`P1A-12`; media from the real bucket is part of
  H-17)

## Data mapping

| Old (`videos` row) | New |
|---|---|
| `id` | `items.external_id` |
| `job_id` | `case_key` |
| the model | `variant`: one neutral label chosen by the operator, for example `current` |
| `video_key` | Output part, `modality = video` |
| `prompt` | Input part, `role = prompt`, text |
| each element of `inputs` | Input part with its `role`, `modality`, `storage_key` |
| `spoken_lines`, `on_screen_text` | Input parts (text) or fields; decide in `P0-10` |
| `batch` | `imports.label` and a field |
| `track`, `mode`, `family`, `style_group`, `style`, `hard_case`, `difficulty`, `aspect`, `speech_language`, `duration_s`, `duration_bucket`, `has_audio`, ... | `fields` |
| `status = failed` with `failure_category`, `failure_message` | An item whose output is a text part holding the message; category is a field |

| Old | New |
|---|---|
| `reviews` (verdict, focus points, notes) | A study with form `binary` + free `tags` + `comment`, independent mode; one response per review |
| `review_groups` A-Z | The same study's groups 1-26 |
| `ugc_picks` (sure, maybe, no) | A study with form `classify`, shared mode |
| Failure judgments | A study with form `classify` over the failed items |

Counts must match the old system exactly after migration (`P1A-14`).

As built (`P1A-14`, D-038): `tools/migrate-review-desk` reads the exports into one plan per study and writes each through
`ops_migrate_study`; the count report sets the exports' counts beside the database's. The steps are in `cutover.md`.
