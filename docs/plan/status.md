# Status

The live state of the work. Agents update this file at the end of every task: the task's row, one line in the log, and
any follow-up they noticed. Keep it factual and short.

States: `todo`, `doing`, `blocked`, `done`.

## Now

- **Phase:** 0, reviewed but not closed. Everything an agent can build is built and tried against a local Supabase;
  two exit criteria wait on people ("Phase 0 review", below).
- **Next task:** `P1B-13`, then `P1B-09` (both "later" in D-046's order). The reviewer side of Phase 1b is built before the company (D-046, 2026-11-24): reviewer
  accounts, consent, panels, earnings, segments in results and answering through a public link, in the order of
  `implementation-plan.md`, on branch `feat/reviewer-side`. Going live with it waits on the company and the lawyer's
  texts (D-046, "Not live until"). The part of Phase 2 that needs no company is done (`P2-01` to `P2-08`). Phase 1a is
  built through `P1A-17`; `P1A-03`, `P1A-12` and `P1A-17` wait on real buckets (H-17, H-19). `P0-10` once H-08 arrives.
- **Waiting on humans:** the real-bucket checks on a laptop (H-17, H-19); the hosted project and deploys for hubx's
  first real study (H-02 to H-06, H-09, H-14, H-20, then H-18); H-08 for `P0-10`; H-16 to send the advisers' questions.

## Phase 0

| Task | Title | State | Updated | Note |
|---|---|---|---|---|
| P0-01 | Workspace scaffold | done | 2026-11-15 | Install, check and build pass from a clean tree; both apps serve their placeholder; boundary lint and the server-only guard proven with probes |
| P0-02 | Tokens and base UI | done | 2026-11-15 | Redesigned the same day as "ink and mark" (D-021): two themes, 14 tokens, 16 components in `packages/ui`; `/dev/ui` checked in both themes at desktop and phone width; a test fails on any colour outside the token files; 68 tests |
| P0-03 | Message catalogs | done | 2026-11-15 | `next-intl` in both apps, typed keys, locale from a cookie; catalog test per app; lint rule against text in JSX; `formatNumber`, `formatPercent`, `formatMoney` in `core` |
| P0-04 | Port pure logic to core | done | 2026-11-15 | hash, dealing, groups, tags, csv, storageKey, filters and `@hakemli/core/node` (vault, token); 101 tests; purity enforced by lint |
| P0-05 | Database harness and tenancy | done | 2026-11-15 | Scratch Postgres started by the tests; `0001_tenancy.sql`; 34 tests incl. cross-tenant isolation, role gates, append-only audit, a two-session race, idempotent migrations |
| P0-06 | Sign-in and console shell | done | 2026-11-15 | One-time code sign-in, sign-up gate (`0002`), default-closed routing, console frame with organization switcher, members and invitations, security headers with a script nonce. Verified in the browser against a local Supabase with two test accounts. Not verified: Turnstile, the hosted project, real mail (H-03, H-06, H-07) |
| P0-07 | S3 connector | done | 2026-11-15 | Three credential sources, cache tied to link lifetime, `presignGet`, `list`, `head`, `readRange`, `checkConnection` with named failures; `infra/` templates; 191 tests with AWS mocked. Not yet run against a real bucket (see follow-ups); production path needs H-05 |
| P0-08 | Connections and media route | doing | 2026-11-15 | Built and tested: `0003_connections.sql` (28 database tests), typed wrappers, `/api/media`, `/api/media/sign`, the check route, Data > Connections in the console. Tried in the browser against a local Supabase with no credential source: add, named check failure, preview refusal, role address, removal. Not done: a real bucket showing an image and a video, which needs an SSO login (`engineering/setup.md`, "A real bucket on a laptop") |
| P0-09 | Manifest and import | doing | 2026-11-15 | Built and tested: `core/src/manifest` (schema, chunk reader with line numbers), `0004_datasets.sql` (21 database tests), wrappers and a step-wise importer (10,000 lines in 11 steps of about 0.2 s, and again as updates without duplicates), the two bucket import routes, Data > Datasets in the console. Tried in the browser against a local Supabase: create a dataset, upload a manifest with every modality and bad lines, rejected lines by number, re-import as update with a type mismatch, confirm fields, item preview with text inline and files through the media route, the blind warning, the connection kept in place, phone width. Not done: media actually showing and an import from a real bucket, which need the same SSO login as `P0-08` |
| P0-10 | Import hubx items | todo | | Needs H-08 |
| P0-11 | Timing baseline | dropped | 2026-11-15 | Built and tested: `tools/timing-baseline` reads the old app's review and pick exports (JSON or CSV), turns addresses into numbers on reading, and writes `docs/plan/timing-baseline.md` with median, middle half, sample sizes, a split by what was done on a clip, a break-threshold check, the method, and the presets with no data; counts each review once when both review exports are given; 27 tests, 8 mutations caught, run end to end on synthetic exports. Waiting on H-15: the document is written from real exports only | Dropped by D-039: no old exports; the seconds stay estimates until live medians (30 responses per preset) replace them |
| P0-12 | Phase 0 review | done | 2026-11-15 | Security pass over every policy, function and route, now enforced by tests; documents brought in line with the code; exit criteria and what is unverified recorded below ("Phase 0 review"). The phase stays open on H-08, H-16 and H-17 |

## Phase 0 review

Done on 2026-11-15 (`P0-12`). Phase 0 is **not closed**: two of its three exit criteria wait on people.

| Exit criterion (`roadmap.md`) | State | Evidence |
|---|---|---|
| hubx's items are browsable in the console with media | Not met | Datasets, import and the item preview are built and tried with synthetic data (`P0-09`). Missing: hubx's own items (`P0-10`, needs H-08) and media from a real bucket (H-17) |
| A member of another organization can see none of it (tested) | Met | Isolation tests for every public table: `0001_tenancy.test.ts`, `0003_connections.test.ts`, `0004_datasets.test.ts`; "the schema as a whole" in `migrations.test.ts` fails if a new table is not named in one. Media: `console_media_grant` tests and `apps/web/lib/__tests__/media.test.ts` |
| Advisers' questions are sent | Not met | The questions are in `open-questions.md`; sending them is H-16 |

Security pass against `architecture/security.md`'s checklist:

- **Database.** Every public table has RLS on, a select policy and `org_id` (organizations excepted); the API roles hold
  select only and a visitor nothing; every public function is named for its audience, pins `search_path`, and is not
  callable by a visitor; `ops_` functions are ours only; 23 `security definer` functions, each with a written reason;
  `private` is closed to visitors. Now enforced by six tests in `migrations.test.ts`, each proven by breaking `0004`.
  Found and fixed: `console_imports` was called by no test (now tested).
- **Routes.** Seven route handlers, each checked for session first, parsed input, budget, own-page check and logging;
  now listed in `apps/web/app/__tests__/routes.test.ts`, which fails on a new route or a missing own-page check. Found
  and fixed: the import route read its body by hand instead of with zod (now strict). Accepted exceptions are written
  in `security.md` ("Accepted on purpose").
- **Elsewhere.** No raw HTML, no image optimiser on customer media (only our own photograph), no key-like string in
  the tree but a test fixture, `.env*` ignored, the development showcase answers 404 in production.

Not verified (each needs a person or an account we do not have yet):

- A real S3 bucket: signing, the connection check, media in the browser, an import from the bucket, and
  `pnpm --filter @hakemli/connectors test:local` (H-17; production path H-05).
- The hosted Supabase project: migrations, the sign-up gate on the hosted Auth version, mail templates (H-03, H-09).
- Turnstile, real e-mail delivery, the Vercel OIDC token (H-06, H-07, H-04/H-05).
- The content security policy and headers on a deployed origin (only checked in development and in unit tests).
- The timing baseline numbers (H-15) and hubx's items (H-08).
- Load: nothing has run with more than one person at a time, beyond the two-session race tests.

## Phase 1a

| Task | Title | State | Updated | Note |
|---|---|---|---|---|
| P1A-01 | Form schema and presets | done | 2026-11-15 | `core/src/forms`: the form schema with problems by path, 14 presets with Turkish and English labels and their rules, override merging, answer validation, default seconds, keys per task, editor warnings; the old Review Desk form and UGC picks are expressible (tested); 41 tests, 10 mutations caught. Started before Phase 0 closed, at the user's word (D-025) |
| P1A-02 | Keymap generator | done | 2026-11-15 | `core/src/forms/keymap.ts`: `keymap(form)`, `keyToAction`, `boardKey`, reserved keys, label letters with conflict detection (wired into `checkForm`), Turkish layout, typing context; the 14 old cases of `keys`, `ugcKey` and `boardKey` pass as parity tests with the deliberate changes named; 26 tests, 10 mutations caught (two dead guards found and removed). D-026 |
| P1A-03 | Media renderers | doing | 2026-11-15 | Built: `packages/forms/src/media` (text plain, markdown, code; image fit and zoom; audio with waveform; video loop; pair in step, zoom and scroll together, text diff, audio in turn with `X`; pinned reference; inputs by role with a viewer; prefetch), `wordDiff` and `waveformPeaks` in `core`, `/dev/desk`. Checked in the browser at 1280x800 with real files of every modality, single and pair: no page scroll, every media key works. Found and fixed: `connect-src` lacked S3 hosts. 30 tests; 8 mutations, 7 caught and 1 equivalent (one survivor first, fixed by extracting `isHeard`). Not done: a text file from the real bucket (H-17). D-027 |
| P1A-04 | Questions and desk shell | done | 2026-11-15 | `packages/forms/src/desk`: the pure `deskStep` (one-key submit, focus flow, undo, view lock, flipped pairs, free tags), the `Desk` shell (keyboard, swipe, help, preview, prefetch) and the question views. 31 tests; 11 mutations, all caught after four tests were tightened (the one-key branch a mutation showed redundant was removed). In the browser at 1280x800 and 375x812: every preset and the old Review Desk form on `/dev/forms`, each simplicity rule shown (one key, focus flow, keys and help, cost beside the form, phone with swipe, random recorded side order, no scroll). Found and fixed: a stale lock clock, a tag field with no way on. D-028 |
| P1A-05 | Slices | done | 2026-11-15 | `core/src/slices` (definition schema, reference selection, md5 and byte order), `0005_slices.sql` (tables, preview, save, freeze, remove, field values), wrappers, a Slices tab on the dataset page. SQL and TypeScript pick the same items in the same order for 15 definitions over 360 items, under a non-C collation too, and accept and refuse the same 20 definitions; a frozen slice keeps its list after a later import. 25 tests; 20 mutations, 19 caught (one test tightened) and 1 equivalent. In the browser at 1280x800 and 375x812: chips with counts, live preview, seeded sample, pasted ids with the missing count, freeze, the frozen list, edit, remove. Found and fixed: a dataset with a frozen slice could not be removed (the item key is now checked at commit); dialogs opened on their close button; a screen-reader-only table header widened phone pages (also on the imports tab). D-029 |
| P1A-06 | Study model and publish | done | 2026-11-15 | `core/src/studies` (spec schema with problems by key, `validateSpec` resolving the form in the study's language, `planTasks`, `planGroups`, `studyMinutes`), `0006_studies.sql` (forms, studies, tasks, task_items, groups, group_tasks; dry run, save, publish, status, list, read). SQL and TypeScript make the same tasks and groups for 8 studies over 210 items (single and pair, compare and all_pairs, pinned reference, balanced and plain deals) and under a non-C collation; cases missing a partner, ambiguous cases, items without a case or with another variant, and tasks without the reference are counted the same way; spec and form accepted and refused alike in 51 and 60 cases. A published study refuses a change to any of its 13 terms, an added task or group, a changed task; the lifecycle is enforced by the database. 39 tests; 45 mutations, 44 caught (four tests tightened and one added) and 1 equivalent. Found and fixed: autovacuum in the scratch cluster made the import test's plan quadratic. No screen in this task. D-030 |
| P1A-07 | Study setup in the console | done | 2026-11-15 | `/c/[org]/studies`: a list filtered by state, a new study as data, form and audience on one page with a summary and the real desk below the form on the company's own items (the first 12 tasks the database plans, `console_study_preview`), a form suggested from the data (two variants sharing cases suggest `ab_tie` comparing them), question, option, criterion and companion editing, problems at their field and in the summary, warnings from the dry run, duplicate (`?from=`), copy as spec and paste a spec; a published study shows its form, spec, figures, preview and pause, resume, close. Core: `formOverrides` (the shortest form a spec can write, proven by resolving it back, else the full definition), `suggestForm`, `specText`/`readSpecText`, `startingSpec`; forms: `Desk` takes `keyboard` and `onExit`; ui: `Tiles` (on `/dev/ui`). In the browser at 1280x800 and 375x812, paper and room, console free of errors: a manifest of 12 cases x `model-a`/`model-b` imported, an A/B study created, previewed (in page and full screen, by keyboard) and published with nothing else touched; its copied spec pasted into a new study and published made the same 12 tasks in the same order with the same form row; pause, close, duplicate, save draft, a blank question shown at the field. 34 tests added (core 22, web 8, ui 3, forms 1); 3 guards broken on purpose and caught (the new page's role, the preview's hidden-field filter, the overrides' proof). D-032 |
| P1A-08 | Desk data path | done | 2026-11-15 | `0007_desk.sql` (assignments, responses, response_history, answers; `desk_board`, `desk_claim`, `desk_release`, `desk_queue`, `desk_submit`, `desk_undo`, `desk_media_grant`) and `packages/db/src/desk.ts`; at `P1A-07`'s request also `console_study_preview`, the first planned tasks as the desk will show them. Proven by tests: nothing the desk receives names a variant, case, item or hidden field, nor an input the form does not show (invariant 2); one response per reviewer and task, one live decision per task in shared mode (4); author, time and creation set by the database whatever the browser says (5); two concurrent claims in shared mode never get the same group, and a claim on a held group waits and is refused (7, two committed sessions); a member of another organization takes nothing; every shared write and withdrawal kept. Side order random and kept; holders capped at responses per task; stale queue tasks freed after 30 minutes; pause and close honoured; answers accepted, refused and tidied as core does in 35 cases. 11 tests; 26 mutations, all caught (five assertions added, one test corrected). Found and fixed: the history's key could not become null when its response went (a trigger refused the key action); Postgres lowered Turkish capitals differently from JavaScript in the C locale. No screen in this task. D-031 |
| P1A-09 | Board and group screens | done | 2026-11-15 | `/d/[study]` (board: a strip of cells per group, who holds what, continue, give back, the board's keys), `/d/[study]/g/[n]` (a group run) and `/d/[study]/q` (the queue of a study without groups); the desk takes up a queue where it was; media under the task; `desk_board` sends cells and field labels; a test keeps the desk's pages to the `desk_*` functions; a link to the desk from the console's study page. In the browser on the local stack, a grouped A/B study (12 tasks, 4 groups of 3, one response per task): two reviewers held different groups at the same time (Mehmet's group A, his actions through the database as him, while Ayşe took group B in the browser); each finished theirs in the browser and was taken up on the right task after a reload; neither board showed the other's answers, only an address and a count; "next group" took a free one; the queue mode on a phone at 375x812 without a page scroll. 16 tests added and two database tests extended; 9 mutations, 8 caught and 1 (the `G` key's wiring in the component) shown in the browser only. Found and fixed: a strip vanished on the selected row; a board read after a run showed the run's older counts; strips of different length per row. D-033 |
| P1A-10 | Answers and insight query | done | 2026-11-15 | `core/src/stats` (Wilson, mean interval, win rate, win matrix, Bradley-Terry by MM with a seeded bootstrap interval) and `core/src/insights` (query, measures per question, rows with intervals); `0008_insights.sql` (`console_insight`, an index on answers). Stats tested against hand-computed cases (5 of 10, 0 of 10, a 6-3-1 pair, a perfect cycle, the likelihood equations). The function answers every Phase 1a measure (share, distribution, mean, frequency, win rate, list) with no, one and two dimensions (field, list field, variant, import, reviewer) and filters, checked against hand-computed rows on three studies answered through the desk by three reviewers; a member of another organization gets nothing and a visitor cannot call it; a pair refuses the variant dimension. 23 tests; 16 mutations, all caught (one test tightened). Found and fixed: an empty list field made a group of its own; two-dimension groups came in jsonb's key order. Tried once on the local stack. D-034 |
| P1A-11 | Results page | done | 2026-11-15 | `/c/[org]/studies/[id]/results` and a tab beside the overview: a card per question (headline with interval and n, one split bar, the ranking or a bar per option, label or value), one breakdown and the filters in the address, a breakdown table with difference bars, every bar and row opening its answers (items with their first output through the media route, variants, answer, reviewer), "directional" under 30 responses, CSV and JSON per card made from the rows on screen. `0008_insights.sql`'s list entries now carry the items' variants and first outputs. In the browser on the local stack at 1280x800 and 375x812 (no page scroll), as a viewer, on four studies answered through the desk by both test accounts: a binary + tags + comment study (48 responses; share by field, tag counts, texts), a 5-category `classify` study (failure categories), a rating study (mean and distribution, by variant) and the grouped A/B study (win rate, draws, by reviewer); filter and clear through the address; answers by bar and by row; downloaded CSV and JSON totals equal to the table's (48 = 48 = 48); a draft goes back to the study, another organization's address is a 404. 12 tests added (`apps/web/lib/__tests__/results.test.ts`), the 0008 list test and core's list row test extended; 17 mutations, all caught after two tests were tightened. Found and fixed: the local stack ran an older 0008 (re-migrated); a zero-count key had no interval in the CSV; a text card said its n twice; the answers dialog was too narrow for a pair. D-035 |
| P1A-12 | Reports and share links | built | 2026-11-15 | eval-share ported: `0009_reports.sql` (reports, report media, share links; `share_open`, `share_media_ok` for a visitor, `console_report_publish`, `console_report_remove`, `console_link_create`, `console_link_revoke`, `console_reports`), the share routes under `/r/[token]` with the report policy (`sandbox allow-scripts`), the console's Reports page with upload (gzipped in the browser, unpacked, scanned and sealed on the web server), a link per recipient shown once, opens and revoke. In the browser on the local stack, signed in as an owner and as a viewer: a probe report uploaded through the dialog, its link opened on the share origin: its script ran, but cookie, localStorage, sessionStorage and IndexedDB all threw `SecurityError`, its origin was `null`, `fetch` was blocked; the existing hubx report (as exported, 785 media keys found under a `v1` connection) opened and ran under the sandbox with no error, then was taken down; a revoked, an expired, an unknown and a malformed link answered the same 404, body and headers equal; a link preview got the neutral page and counted nothing; opens shown in the console; phone width without a page scroll. A headless Chrome test (`pnpm --filter @hakemli/share test:local`) proves the same in a real browser, with a picture from the share origin's media path loading, and that without `sandbox` the script reads it all. 45 tests added (db 8, share 19, web 10, core 8) and 2 local ones in Chrome; the schema test now lets a visitor call only the share functions; 33 mutations, all caught after one test was extended. Found and fixed: a hand-written colour on the neutral pages (now from the tokens), a too-wide links table. Not done: the hubx report prepared by the ops tool playing clips from the real bucket (H-17). D-036 |
| P1A-13 | Frozen result snapshot | done | 2026-11-15 | Stretch. "Görünümü dondur" on a results page freezes the view (every question's counts under its breakdown and filters, the questions' words and the dimensions' names) into a sealed report of kind `snapshot`, shared by link like any report and drawn by the share server with the live page's rows, summary functions and seed, in plain HTML with no script; a view by reviewer is refused and a list keeps only its count. `0010_snapshots.sql` adds the kind to publishing and to `share_open`, and the study's name to the list; the card summaries moved from the web app to `core/src/insights/summary.ts` so both apps draw the same. In the browser on the local stack, as an owner: froze the 48-response study by topic, made a link from the same dialog, opened it on the share origin (the same figures as the live page: 60.4%, ±13.3 points, 48 responses, the same table); then 10 answers were changed through the desk function: the live page turned to "Kötü 60.4%" and 29.2%, the frozen page kept "İyi 60.4%" and 37.5%; the snapshot listed in Reports with its study; phone width without a page scroll. The database test proves the same with two answers arriving after a freeze. 19 tests added (core 5, db 2, share 6, web 6) and 5 moved from the web app to core with the summaries; 15 mutations, all caught. D-037 |
| P1A-14 | Migrate old reviews and cut over | built | 2026-11-15 | `tools/migrate-review-desk`: `plan` reads the old exports (reviews as JSON or CSV with focus points as arrays or Postgres literals, the A-Z and UGC groups, picks) into one plan per study and checks every answer against its form and the plan's counts against the exported rows; it refuses a path inside the repository. `apply` writes each study through `ops_migrate_study` (`0011_migration.sql`, service role only: form, frozen slice, tasks in order, old groups, every judged decision as its reviewer's response at its old time, then closed) and writes a count report, failing unless every count is equal. `docs/engineering/cutover.md` is the checklist. On the local stack with synthetic exports of 9 reviews, 2 groups and 3 picks over "Destek yanıtları": three closed studies written, every count equal in the report, the migrated studies' results in the console; a plan path inside the repository refused. The parity checklist is ticked; picks in shared mode were tried in the browser (another member changed a decision, the desk and the answers per option showed it with its author). 22 tests added (tool 18, db 4) and 3 moved to core from the timing tool; 14 mutations, 13 caught after two tests were tightened and 1 equivalent (the plan's own count check, which only a mapping mistake can trip). Not done: the real exports, the real run and the team's first real study (H-18). D-038 | Since D-039 the old data is not migrated: the tool stays unused |
| P1A-15 | Phase 1a review | done | 2026-11-15 | Security checklist rerun over `0005`-`0011`, the four new web routes and the share app; found and fixed: no budgets on the report, link and snapshot routes or per share visitor, the upload's hand-read fields (now zod), no route list for the share app. Exit criteria recorded as built but waiting on hubx and the cutover ("Phase 1a review", below); documents brought up to date. 4 tests added (web 1, share 3) and a budget check in an existing web test |
| P1A-16 | Files from several buckets in one dataset | done | 2026-11-15 | Added on 2026-11-15 (D-040). Migration 0012; `s3://` addresses resolve to the organization's connections, every file keeps its connection, the desk names it as `source`, warning `mixed_sources`. Checked in the browser: a two-bucket import, an uncovered address refused (`no_source`), items and preview read each file under its own connection, the editor's warning, the media route's `source`. `gs://` resolves once P1A-17 adds GCS connections |
| P1A-17 | Google Cloud Storage connections | built | 2026-11-15 | Added on 2026-11-15 (D-040): hubx works mostly on GCP. D-041 (approved): one reader account of ours, a marker file per connection in place of an external id. Migration 0013; connectors' GCS access (gcloud login on a laptop, workload identity federation in production), V4 signing through `signBlob`, the check's `ownership` step; the console's cloud choice and Google's setup commands; share pages allow Google's host. Tested against Google's answers as stand-ins; a real bucket waits on H-19 (laptop) and H-20 (production) |

## Phase 1a review

Done on 2026-11-15 (`P1A-15`). Phase 1a is **built but not closed**: its exit criteria are about hubx's own team, and
the cutover waits on people.

| Exit criterion (`roadmap.md`) | State | Evidence |
|---|---|---|
| hubx sets up an A/B study without help | Not met (needs hubx) | The editor, the suggested form, preview and publish are built and were tried by an agent on the local stack (`P1A-07`); "without help" can only be shown by hubx on the hosted project |
| ... finishes it with its own team | Not met (needs hubx) | Board, group runs and queue tried with two local reviewers at once (`P1A-09`); shared mode tried at `P1A-14` |
| ... and shares the result by link | Built, tried locally | Results page (`P1A-11`), a frozen snapshot shared by link and unchanged by later answers (`P1A-13`), uploaded reports under `sandbox` (`P1A-12`); media from the real bucket waits on H-17 |
| Old tools are retired (D-039: not migrated) | Not met | The migration tool, `ops_migrate_study` and the checklist are built and every count matched on synthetic exports (`P1A-14`); the cutover itself is H-18 |

Security pass over everything Phase 1a added (`architecture/security.md`, "Checklist for a change"):

- **Database.** Migrations `0005` to `0011`: 15 new tables (slices to share links), each with `org_id`, RLS, a select
  policy, select-only grants (column grants keep `reports.sealed` and `share_links.token_hash` from members) and an
  isolation test; every new function named for its audience with a pinned search path; 51 `security definer`
  functions now, each with a written reason in `migrations.test.ts`. A visitor may call `share_open` and
  `share_media_ok` only, and the schema test now says exactly that; `ops_migrate_*` are the service role's only.
- **Routes.** Eleven route handlers in the web app (four new in Phase 1a: report upload, link, snapshot, and the media
  route's task context) and two in the share app, each listed in a test. Found and fixed in this pass: the three new
  console routes had no budget (now 10, 30 and 10 a minute per person), the upload read its fields by hand (now zod),
  the share routes had no budget per visitor (now 1,200 a minute, besides 600 media signatures per link) and no list
  of their own (now `apps/share/app/__tests__/routes.test.ts`).
- **What leaves the company.** The desk's payloads carry no variant, case, item id or hidden field (`P1A-08`, tested);
  an uploaded report runs in an opaque origin, proved in Chrome (`P1A-12`); a frozen snapshot holds counts only, no
  reviewer and no text (`P1A-13`, tested); exports and the migration plan, which hold addresses, are refused inside
  the repository.
- **The tree.** No key-like string but test fixtures, no real bucket name, account id, address or model name added;
  `.env*` stays ignored. Accepted exceptions are written in `security.md` ("Accepted on purpose").

Documents brought up to date: `product/insights.md` (the page, frozen snapshot), `architecture/security.md`,
`architecture/data-model.md`, `architecture/decisions.md` (to D-038), `engineering/porting.md` (parity checklist
ticked), `engineering/cutover.md` (new), `engineering/setup.md` (H-18, the vault key in both apps), `plan/implementation-plan.md`.

Not verified (each needs a person or an account we do not have yet): the hosted project and deploys (H-03, H-04, H-09),
the real bucket with media in the desk and on the share origin (H-17), hubx's items (H-08), the real exports and the
cutover (H-15, H-18), and hubx's team using the product for one real study.

## Phase 1b

The reviewer side is built before the company (D-046). Not live until the company, the lawyer's texts and the
hosted settings exist; payouts are not built (the user's choice: the earnings record only).

| Task | Title | State | Updated | Note |
|---|---|---|---|---|
| P1B-01 | Reviewer accounts and the reviewer frame | done | 2026-11-24 | Migration `0020_reviewers.sql`: our switches (`private.settings`, `ops_setting_set`, `pnpm local:switches`), the sign-up gate's reviewer door and anonymous session (each behind its switch) and its check on the step out of anonymity, `reviewer_whoami`. The web app: `/r/giris`, the reviewer frame (phone first, three places), the home page and the middleware sending non-members and signed-out visitors of `/r` to the reviewer app's door, the account menu's switch between console and reviewer app, sign-out by door. In the browser on the local stack: a new address opened an account at `/r/giris` (door recorded), landed in the frame at 1280 and 375 wide; against the local Auth service, the reviewer door refused while closed and opened while open, the console's door refused the same address. 21 tests added (db 18, web 3 suites extended); 2 mutations of the gate, both caught |
| P1B-02 | Profile, privacy notice, consent | done | 2026-11-24 | Core `reviewer/` (the profile's codes, 81 provinces, the 18-year rule, `ageBand`, the texts and their versions). Migration `0021_profiles.sql`: profiles, versioned acceptances, delete requests, `reviewer_ready`. The web app: `/r/basla` (three draft texts, each ticked, then the profile), `/r/profil` (profile read and changed, each text accepted or withdrawn, a copy of one's data, a delete request), the tasks page asking a person who is not ready. In the browser on the local stack at 375 wide: an empty form named each missing field, unticked texts stopped the save, the full onboarding made the person ready; withdrawing the agreement made them not ready and kept the profile; accepting it again made them ready. 32 tests added (core 15, db 12, wrapper 5); 2 SQL mutations, both caught. The consent texts are drafts (`draft-1`) until the lawyer's |
| P1B-03 | Panels and the `panel` audience | done | 2026-11-24 | Migration `0022_panels.sql`: panels, people by code, codes by hash, the audience copied from the spec and checked, a panel study as a queue, `desk_study`'s panel branch, the console's and the reviewer app's functions. Core: the audience `internal` or `panel`. The web app: Panel in the console (list, a panel's people and codes, a code shown once with its link), the editor's audience choice (which panel; decision mode and groups closed for it), the overview's audience and no team desk link for a panel study; `/r/katil/<code>`, the task list and panels on `/r`. In the browser on the local stack: a panel made, a code made and shown once; a panel study of twelve MX dev videos published through the command line; the reviewer joined with the link at 375 wide (code `R-…`), saw the study with 12 tasks left, rated two videos on the desk (the media played); the console showed the person only by code. 13 database tests and 6 wrapper tests added, core's audience test rewritten for D-046; 2 SQL mutations, both caught |
| P1B-05 | Earnings and reward | done | 2026-11-24 | Core `studies/reward.ts` (`rewardPerTask` in whole kuruş rounded up, `panelTerms`, `withPanelTerms`; the spec's `estimate` and `reward`, a panel study's only). Migration `0023_earnings.sql`: a panel study must carry a reward, `earnings` written by a trigger on answers, lazy maturing to payable after seven days, `reviewer_earnings`, the task list with rewards, `console_study_spend`. The console and the command line save a panel study with its terms. The web app: `/r/kazanc` (payable as the large figure, waiting with the next day, a line per study), the reward on each task card, reward and spend on a study's overview, reward and total in the editor's summary. In the browser on the local stack: a paid panel study published through the command line froze 15 s and ₺0,75 a task; the reviewer saw the reward before starting, answered two at 375 wide, and saw ₺1,50 waiting; one earning moved a week back showed ₺0,75 payable; the company's overview showed ₺1,50 of ₺9,00 and no team desk link. 8 database tests, 5 core and 4 wrapper tests added; the 0022 tests now save panel studies with their terms; 2 SQL mutations, both caught |
| P1B-11 | Demographic segments in results | done | 2026-11-24 | Migration `0024_segments.sql`: `response_segments` copied by a trigger and backfilled, `private.age_band` equal to core's `ageBand` (tested over a hundred years and three dates), `console_insight` with six segment dimensions and filters, the five-person rule in every measure with a count of the groups left out, no reviewer address for a panel study; withdrawing the consent to the profile clears past bands. Core: the segment dimensions. The web app: the segments in place of the reviewer on a panel study's results page, their values in words, a line on small groups; the frozen page names them in words. In the browser on the local stack: a panel study's results offered the six segments and no reviewer; broken down by gender, its one reviewer's group was left out with the line shown. 8 database tests, 3 core tests and 1 share test added; 2 SQL mutations, both caught. Seen with data in the database tests only: a group of five shown beside one left out (the local stack has one reviewer) |
| P1B-12 | Public link and answering without an account | done | 2026-11-24 | Migration `0025_public_tests.sql`: the link audience, tokens kept as hashes, visitors with optional traits, the anonymous visitor's peek, `desk_study`'s link branch, a cap per person, the visitor's segment, and the gate taking an address Auth is confirming. `supabase/config.toml`: anonymous sign-in on, a code for an e-mail change. Core: the link audience (a queue with an estimate and no reward). The web app: `/t/<token>`, the anonymous start and traits, the keep-your-answers offer on the board and the reviewer door's keep mode, the editor's "Bağlantı" audience, links on a link study's overview, `safeNext` taking a public link. In the browser on the local stack at 375 wide: a link study published through the command line, a link made in the console and shown once; a visitor without a session read the intro, started without an account, gave 25-34 and a gender, rated a video on the desk; on the board the offer to keep the answers; at the reviewer door the address took a code and the same person became an account with its answer. Found against the local Auth service and fixed: Auth leaves anonymity before it moves the address out of `email_change`, so the gate refused the step; and applying every migration again over a link study broke 0022's audience check (now `not valid`). 12 database tests and 3 wrapper tests added; core's link cases; 2 SQL mutations, both caught |
| P1B-04 | Quality v1 and the staff screens | done | 2026-11-24 | Migration `0026_quality.sql`: `quality_events` raised by a trigger on answers to panel and link studies (`too_fast` below the larger of `minViewMs` and a quarter of the frozen estimate; `same_side` at every twelfth pick of a pair, eleven or twelve of the last twelve on one side, a tie not counted), an earning held back under an open or confirmed flag, our staff in `private.staff` (`ops_staff_add`, `pnpm local:staff`), `staff_*` functions for the quality queue and panel requests, each decision audited. `@hakemli/db`'s `staff.ts`. The web app: `/ops` (404 for anyone not on our staff), Kalite and Panel başvuruları, `requireStaff`. In the browser on the local stack: the reviewer rated two paid tasks in about a second each (floor 3.75 s) and two flags appeared on `/ops/kalite` with the reviewer's address and ₺0,75; one dismissed (its earning still pending), one confirmed after the dialog (its earning void, `quality`); a request to join an approval panel appeared on `/ops/paneller` with readiness and bands (25-34 · Kadın · İzmir) and was approved (the person active); three audit rows named the staff member; a console owner who is not staff got a 404 at `/ops`. 8 database tests, 3 wrapper tests, 3 session tests and the staff pages in the route registry added; the 0023 test of maturing earnings now lets a minute pass before each answer (a test's clock stands still, so every answer would be too fast); 2 SQL mutations, both caught. Seen with data in the database tests only: a same-side flag (the local stack has no pair panel study) |
| P1B-13 | Gold tasks and consistency repeats | todo | 2026-11-24 | |
| P1B-09 | Price estimate and budget cap | todo | 2026-11-24 | |
| P1B-06 | Cash payout batch | blocked | 2026-11-24 | The accountant, H-10, H-13 |
| P1B-10 | Pilot metrics page | blocked | 2026-11-24 | The first paid study |

## Phase 2 (the part that needs no company, D-042)

| Task | Title | State | Updated | Note |
|---|---|---|---|---|
| P2-01 | The `slider` answer type and preset | done | 2026-11-15 | Core (schema, answers, keymap with `nudge`, preset, estimate, spread helpers), migration `0014_slider.sql` (form and answer checks, answer rows, mean with median, spread in tens), the desk's control (keys and pointer; a range input no longer counts as typing), the editor, the results card and the frozen report. In the browser on the local stack: built in the editor ("2 keys per task"), previewed and answered by arrows, Shift and pointer, published, four tasks answered on the desk, results 56.25 out of 100 with median 65 and ten bars. 30 tests added (core 12, forms 7, db 5, web and share in existing tests); 20 mutations, all caught. Four tests that named `slider` as not built now name `ranking` and `rank` |
| P2-02 | The `set` layout and `best_of_n` | done | 2026-11-16 | D-043 (approved). Core (form `size`, slots `a` to `h`, `pairing.compare` of 3 to 8, the planner, `best_of_n`, `suggestedSet`, measures), migration `0015_set_layout.sql` (one planner for the three layouts, the order drawn per reviewer, answers by slot, the share per picked variant), the desk's grid of 3 to 8 items with a number each, the editor's variant list, the results card with every compared variant. In the browser on the local stack: a set of three built in the editor, previewed, published, four tasks answered in differing orders, results by variant with the unpicked ones at 0 %. 8 database tests and the set's cases in core, forms and web; 28 mutations (14 in TypeScript, 14 in SQL), two survivors closed with tests, all caught |
| P2-03 | `rank` and `best_worst` | done | 2026-11-16 | The two answer types (slots in order; a set's only), the `ranking` and `best_worst` presets (3 to 8 items), migration `0016_rank_best_worst.sql`, the desk's naming control with the word on each item, the results table per variant (mean place, first, duels; score, best, worst) and the same on the frozen page; an answer about a set's items now reads as variants in the drill-down, a set's pick too. In the browser on the local stack: both forms built, previewed, published, four tasks each answered in differing orders, the stored rows read back and the cards' numbers checked against them, the answers behind a row opened, a view frozen and opened on the share origin. 53 tests added (core 21, forms 16, db 8, web 4, share 4); 75 mutations; of 9 survivors eight were closed by tests and one by removing a condition that said nothing, so all are caught. Four tests that named `ranking` and `rank` as not built now name `multi_ref` and `mark` |
| P2-04 | `multi_ref` | done | 2026-11-16 | The `multi_slider` answer type and the `multi_ref` preset; `pairing.hidden_reference`, a compared variant that is the reference itself (MUSHRA); migration `0017_multi_ref.sql`; the desk's slider per item (digit, arrows, Enter; the item being scored marked on the stage); the results table per variant with the gap to the hidden reference and how often it got 90 or more, on the live and the frozen page. An empty object is now no answer in every question, in core and in the database. In the browser on the local stack: a dataset of twelve text items with a reference input imported, the study built with `orig` hidden, previewed, published, four tasks scored in differing orders, rows and card checked against hand-computed means and gaps, a breakdown, the answers behind the card, a view frozen and opened on the share origin. 37 tests added (core 12, forms 14, db 8, web 1, share 2); 62 mutations, 7 survivors: six closed by tests, one a condition that changed nothing, removed; a redundant check in the SQL spec rule removed too. Found in passing: the new-dataset dialog wrote a Google Cloud Storage connection as `s3://`; it now passes the cloud and writes `gs://` |
| P2-05 | Phase 2 insights | done | 2026-11-16 | The differences that stand out (each group against the rest, 30 answers a side, Newcombe and Welch intervals that leave out zero), reviewer agreement (Krippendorff's alpha from a coincidence matrix the database counts; checked against Krippendorff's own worked example, 0.743 and 0.849), "not enough data" below five answers and "not a significant difference" for a pair's lead within chance, a multi's labels picked together, and the dataset's "Variants" tab; migration `0018_insights.sql`. In the browser on the local stack: the agreement line on a study of 48 answers by two reviewers (α 0.06, low, 24 tasks; recomputed by hand from the stored answers, 0.0617), the labels picked together, the empty state of the differences, the variants table across the dataset's published studies, a card of four answers shown as not enough. Not seen with data: a filled list of differences (the local studies have under thirty answers a side). 39 tests added (core 29, db 6, share 4); 42 mutations, 10 survivors: eight closed by tests, two by removing code that changed nothing (a clamp the interval never needs, a `distinct` a group never needs). The new five-answer rule moved five older share tests above five answers |
| P2-06 | Phone-first desk | done | 2026-11-16 | Below a tablet's width a pair or a set is shown in turn (swipe between the items, answers tapped), a reference keeps to a quarter of the stage, the answers to 45 % of the height with their own scroll that follows the focus; on a touch screen targets are 44 px at least, key caps are dropped except a place's number, the help is hidden, undo and send are thumb-sized; ranking targets got the names a screen reader needs. In the browser at 375 by 812 on every preset of `/dev/forms` (22 forms): no page scroll either way, no target under 44 px, the item at least 99 px high (`multi_ref` with its reference, under the gallery's own bar; 190 px and up elsewhere); answered by taps alone: a ranking, a score per item (the gallery's log showed each score against the item at its place), a comment; the desktop layout unchanged. The forms gallery had shown the set presets with one item: it now shows sets of four. 9 tests added (forms); 7 mutations, all caught. Not tested by a unit test: a swipe skipped on a phone (pointer events) |
| P2-07 | Organization keys | done | 2026-11-16 | D-044 (approved). Migration `0019_org_keys.sql` (keys kept as their SHA-256, a key's own member counted by `is_member` and `has_role`, a day's budget, `api_open`, `api_functions`, `api_call`), `@hakemli/db`'s `listKeys`, `createKey`, `revokeKey`, `openKey` and `keyClient`, the web app's `/api/v1/whoami` and `/api/v1/rpc/:fn` (a bearer key, no session, limited per address, logged by prefix and code), Settings > API keys for owners and admins. In the browser on the local stack: a key made in Settings (name, role, limit checked first; the key shown once), the API called with it (its datasets and studies, another organization refused, an unknown argument 400, a malformed key 401 with `WWW-Authenticate`, a session cookie ignored), the list showing today's calls and the last use, a key revoked. 7 database tests and 16 web tests added, the route registry extended; 68 mutations (31 in TypeScript, 37 in SQL), 18 survivors: eleven closed by tests, seven by removing checks that changed nothing (the table already refused them). Found by them: a call short of an argument answered 503; it is now 400 |
| P2-08 | CLI and agent skill | done | 2026-11-16 | `tools/cli` (`engineering/cli.md`): `hakemli` over the key API with `@hakemli/db`'s typed wrappers (whoami, connections, datasets, a dataset with its fields, variants and imports, dataset create, fields confirm, import of a local manifest, study validate, save, publish, status, results as JSON with intervals and agreement and nothing by reviewer), `hakemli blind` (a manifest with neutral names, the copy commands for the customer's own credentials, the map they keep; nothing overwritten), and the agent skill `tools/cli/skill/hakemli/SKILL.md`. Against the local stack with a key made in Settings: a dataset made, a manifest of twelve texts imported (one line refused and reported), a spec checked (its problems at once, then the dry run), saved, saved again, published, published again (`in_use`), paused and resumed, results of a set and of a slider study matching the pages' numbers, a breakdown by variant on a pair answered per measure as `invalid`, by reviewer refused; a blind plan imported: the plain manifest counted 6 paths naming a variant, the blind one 0. 64 tests; 73 mutations, 11 survivors: six closed by tests, five by removing code that changed nothing. Found by them: a line whose second output could not be renamed still planned the first one's copy; a line is now renamed whole or not at all. Found in the run against the local stack: the client read every refusal as an empty answer (zod's `unknown` takes a missing key); fixed and tested. Not done: publishing the CLI as a package (waits for a customer who asks); the copy script was not run against a real bucket (H-17) |

Waiting on Phase 1b and the company: phone and identity verification, bank and Pluxee payouts, the ledger, quotas
(`implementation-plan.md`, "Waiting on Phase 1b and the company").

Desk UX pass (D-048, added 2026-11-26, run one after another):

| Task | Title | State | Updated | Note |
|---|---|---|---|---|
| P2-09 | Desk layout: prompt on top, countdown, confirmation | doing | 2026-11-26 | Built and tested, not yet looked at in a browser (no browser tool in the session): one full-width strip above the stage (inputs in a box of about six lines, four on a phone, scrolling inside with a fade; an image as a thumbnail; the fields as chips at every width), the seconds left on each answer target during the view lock with one polite announcement when it ends, a header confirmation ("A seçildi · U geri al", a button on touch, 2.5 s) from `chosenLabel`, the rate badge in the stage's corner, a button clicked with the pointer gives up focus. `secondsLeft` and `chosenLabel` in `state.ts` with tests; 114 tests in `forms`, 190 in `web`. Left: look at `/dev/forms` and `/dev/desk` at desktop, 1366 by 768 and 375 by 812, then mark done |
| P2-10 | Choose by clicking the item | doing | 2026-11-26 | Built and tested, not yet looked at in a browser (none in the session): `clickItem` in `deskStep` (flipped pair, shuffled set, lock, rank, best-worst, score per item, focused vs first question), a foot bar button on each card (key cap and "Bunu seç", the countdown while locked, 44 px on a phone and touch), an image's whole card a target on a wide desk, click-to-zoom removed (`Z` stays). 131 tests in `forms`. Left: try every pair and set preset on `/dev/forms` and `/dev/desk` by mouse, by touch and at 375 by 812, then mark done |
| P2-11 | Magnifier and remembered display settings | doing | 2026-11-26 | Built and tested, not yet looked at in a browser (none in the session): `media/magnifier.ts` (fit, lens region, placement; pure) and `media/prefs.ts` (remembered state, zoom, size; guarded `localStorage`; tested), a lens following the pointer with the sampled rectangle on every image, wheel and `Shift`+wheel, the toggle and `Z`, an expand button and full-screen view for touch, in-place zoom (also a video's) removed. 154 tests in `forms`. Left: try it on `/dev/desk` and `/dev/forms` by mouse (lens placement near edges, wheel, reload, storage blocked) and by touch at 375 by 812, then mark done |
| P2-12 | Before/after slider for edits | doing | 2026-11-26 | Built and tested, not yet looked at in a browser (none in the session): `media/wipe.ts` (pure position, step, pointer), `WipeView` (reference clipped left of the divider, one box and one fit, `Önce`/`Sonra` captions, a `role=slider` handle that alone drags), an `Önce/Sonra` toggle remembered as `beforeAfter`, the reference joining the inputs strip while on, and `handle` in core's `keyToAction` so `←` `→` on the handle answer nothing. Left: try `ref_rating` and `ref_closer` with images on `/dev/forms` by mouse, touch (375 by 812) and keyboard, then mark done | Open registration, segments and public tests moved
| P2-13 | Graded pair mirrored, lock bar, magnifier default, classify words | doing | 2026-11-26 | Built and tested, not yet looked at in a browser (none in the session): a scale in a flipped pair is stored mirrored (`mirrorScale`, shown mirrored back), the lock bar is a CSS animation keyed by the task, the magnifier is on by default (off while the wipe shows), `classify` has its new question and three words, `WipeView` without a reference falls back to a plain picture (the `multi_ref` crash did not reproduce). Left: look at the lock bar, the lens on first load and `multi_ref` on `/dev/forms`, then mark done | |
| P2-14 | One look for the answers | doing | 2026-11-26 | Built and tested, not yet looked at in a browser (none in the session): choice buttons sized to content with the key cap at the right and tone triangles, a joined scale bar, the graded pair as seven squares with A, B and "Eşit", the foot bars as the radios of a radiogroup ("Seçildi"; the panel keeps only `tie` and `both_bad`; with several item questions, `ab_criteria`, each is an A, Eşit, B row and the bars are gone), several questions as a centred wrap of halves. Left: look at all of it at desktop and 375 px, by keyboard and by touch, then mark done | |
| P2-15 | Slider you can type into | doing | 2026-11-26 | Built and tested, not yet looked at in a browser (none in the session): a number field (text, numeric keyboard) after the range and `−` / `+` either side of it, on a slider and on each row of a score per item; typed value clamped by `score`, invalid or empty ignored and marked, `Enter` in the field goes on (sends on the last question), `Esc` leaves the field, all locked with the countdown. `typedScore` in `state.ts`; 186 tests in `forms`. Left: try it on `/dev/forms` (`slider`, `multi_ref`) at desktop and 375 by 812, by keyboard and touch, then mark done |
| P2-16 | Ranking you can see and reorder, with a confirm | doing | 2026-11-26 | Built and tested, not yet looked at in a browser (none in the session): `pick` never sends (D-049), "Tamam" with an Enter cap and `Enter` send or go on, a ranking's targets in one wrapping row with the named ones first and the rest muted, drag by pointer (`reorder.ts`) and `←` `→` on a focused target (`move` event, `handle` flag reused), keys per task count the confirm, and the `multi_slider` Enter now takes the focus to the next row. Left: try `ranking` and `best_worst` on `/dev/forms` by mouse drag, touch (375 by 812) and keyboard (Tab to a named target, `←` `→`), wrapped rows, then mark done |
to Phase 1b's reviewer side (D-046).

## Human steps

| Id | Step | State | Note |
|---|---|---|---|
| H-01 | Code transfer and ownership with hubx management | todo | |
| H-02 | Domains | todo | |
| H-03 | Supabase project and auth settings | todo | |
| H-04 | Vercel projects | todo | |
| H-05 | AWS account, OIDC provider, broker role | todo | Needs IAM admin |
| H-06 | Turnstile keys | todo | |
| H-07 | Sending domain for email | todo | |
| H-08 | Factory export for the converter | todo | |
| H-09 | Apply migrations to the hosted project | recurring | |
| H-10 | Company; accountant and lawyer | todo | |
| H-11 | Trademark attorney | todo | |
| H-12 | Pluxee sales call | todo | |
| H-13 | Recruit 30 reviewers | todo | Phase 1b |
| H-14 | Create the first organization with `ops_org_create` | todo | After H-03 and H-09. Done on the local stack |
| H-15 | Old Review Desk exports for the timing baseline | dropped | D-039: the old app is left behind; `P0-11`'s numbers come from live medians instead |
| H-16 | Send the open questions to the accountant, the lawyer and the trademark attorney | todo | A Phase 0 exit criterion |
| H-18 | The day hubx starts working in Hakemli | todo | No migration (D-039): the hosted project, deploys and the real bucket first (H-03, H-04, H-09, H-14, H-17); then hubx runs one real study |
| H-19 | Google Cloud: our project, the reader service account, the operator allowed to act as it | todo | `setup.md`, "H-19 and H-20"; then a GCS bucket is checked, previewed and imported from on a laptop (closes `P1A-17`) |
| H-20 | Google Cloud: workload identity pool for Vercel | todo | Production path of `P1A-17`; after H-04 and H-19 |
| H-17 | The real-bucket check on a laptop | todo | Closes `P0-08`, `P0-09`, `P1A-03` and `P1A-12`; an SSO login. For `P1A-12`: prepare the hubx report with eval-share's `pnpm share prepare`, upload it under a connection to the real bucket, open its link and play a clip and a picture |

## Console tutorial (ad-hoc, 2026-12-09)

Built outside the phase plan at the user's request. Migration `0031_console_tutorial.sql`: `console_tutorials` table (per-user, NOT tenant), `console_my_tutorial_seen()` and `console_tutorial_mark_seen()` (security definer). `@hakemli/db` wrappers + tests in `console.ts`. `ConsoleFrame` receives `tutorialSeen: boolean` from the layout; on first visit it renders `ConsoleTutorial` (5-step modal using the existing `Dialog`). `i18n` keys added to both catalogs. Typecheck, lint and all 251 web tests pass; DB tests require a local Postgres (pre-existing condition in this environment). Not verified in the browser (no dev server).

## Follow-ups

- **Console skin and sidebar (D-051, 2026-12-01).** Done: `data-skin` mechanism, four new tokens, day and night values,
  corners and titles scoped to the skin, tests in all four looks, `/dev/ui` skin switch; the sidebar shell for console
  and ops (`components/shell/`, `lib/nav.ts`, `lib/sidebar.ts`). Not looked at in a browser by the agents that built
  it (no browser tool, local Supabase not running): check `/dev/ui` (Console, both themes) and a console page at
  desktop and 375 px, expanded, collapsed and the drawer, day and night. The shell's `Brand` logo is gone from the
  console header (the org tile replaced it); decide where the logo lives. The top bar's right side is empty. Known gaps: the `html` background (overscroll area) and the browser's `themeColor`
  (`app/layout.tsx`) still use paper and room values under a console page; `packages/db` has 9 failing tests
  ("permission denied for table connections", `0028_import_remove` and three other files) that fail the same way on a
  clean tree; `InfoPopover` carried a removed `shadow-lg` that failed the colour-discipline test, now `shadow-overlay`.
- **Report share links: copy button added, browser not checked (D-052, 2026-12-01).** Migration 0029 stores the plaintext token; `ReportCard` shows "Linki kopyala" on hover / focus / touch for live links with a token. Not looked at in the browser; no preview tool available in this session. Verify at desktop and 375 × 812 in both themes; check the legacy-link info text for pre-0029 rows.
- **Ranking drag across wrapped rows is geometry-only (`P2-16`).** `dropAt` reads wrapped rows but was only tested with numbers; try dragging between lines at 375 px. A drag does not auto-scroll the answer panel.
- **Tone triangle is local to the desk (`P2-14`).** `ToneMark` in `packages/forms/src/desk/questions.tsx` draws the triangle; `packages/ui` has none. If another screen needs it, move it to `packages/ui` with a `/dev/ui` entry.

- **Graded answers stored before `P2-13` are by screen side.** `ab_graded` values submitted with a flipped pair before this change were stored as pressed, so they credit the other item. Nothing in SQL or the results mirrors by `presented` (checked: only `0026_quality` reads `presented`, for side bias on choices), so insights over old `ab_graded` data need the value mirrored where `presented = 'ba'`, or the data left out. Decide with the team; no migration was written.
- **`multi_ref` crash on `/dev/forms` did not reproduce (`P2-13`).** `MediaStage` only renders `WipeView` with a reference and is keyed by task; the likeliest cause is a stale hot-reload while `WipeView`'s props changed in `P2-12`. `WipeView` now falls back to a plain picture. If it comes back with a fresh `pnpm dev`, note the steps.
- **A database test fails on this laptop, untouched by `P2-09`.** `packages/db` `migrations/__tests__/0004_datasets.test.ts` ("a connection in use") gets `unavailable` where it expects `in_use` from `saveConnection`; `pnpm check` stops there. Look at it before the next database task.

- **A click on a locked score-per-item card flashes the lock, though the digit key that moves to an item does not.** `P2-10`
  treats every click on an item as an answer (it is held by the view lock). Say if moving to an item should stay free.

- **Before/after: check by eye (`P2-12`).** Written without a browser: (a) the handle's strip (24 px, 44 px on touch) sits over the image's middle and swallows clicks there, so a click on the divider never chooses; (b) with the wipe on, the magnifier's rectangle is drawn over the item's own fit, which differs from the reference's where the two pictures have different shapes; (c) the reference's thumbnail in the strip is named "Referans" and the strip appears for a task with no inputs; (d) the toggle floats at the stage's top right beside "Büyüteç" and can cover the "Sonra" caption of a lone card.
- **Magnifier: check by eye (`P2-11`).** Written without a browser: (a) the lens is `position: fixed` inside the stage, which an ancestor with a transform or containment would break (it measures where the window's corner really is and corrects, but look); (b) the toggle floats at the stage's top right and can cover the corner of a lone image; (c) a video has no zoom now (`Z` does nothing without an image); say if videos should get one.

- **The editor's preview starts over at every change of the form.** The desk restarts when its form changes (`packages/forms`, `Desk`), so typing a question's words sends the preview back to its first task. Keep the place when only words change, if it gets in the way.

- **"Reviewer" is still the word outside the study, results and dataset pages.** The glossary now says Hakem; `login`, `console`, `reviewer`, `panels` and `ops` still say Reviewer (the consent text too, which waits for the legal text). The word Çalışma stays until the team decides on Test.

- **Project overview drift.** The README still places the reviewer home and ops in the future, and both the README
  and the architecture overview still place public tests on the share origin. The current routes are `/r`, `/ops`
  and `/t/<token>` in `apps/web` (D-046). The follow-ups on the account theme selector and Git initialization also
  predate the code and repository state.

- **`conventions.md` says `forms` ships catalogs of its own.** It does not: the desk's words come from the app's `desk`
  catalog through `DeskLabels` (`apps/web/lib/useDeskLabels.ts`; "Text and i18n", the sentence on a package with text of
  its own). `packages/forms/AGENTS.md` states it as built; the sentence in `conventions.md` is out of date.

- **The seed has text only; real media for the team is not shared yet.** `pnpm local:seed` uses `samples/`, so a screen
  that shows an image or a video has nothing to show on a fresh laptop. The way to give the team real media is a manifest
  made from an export, kept outside the repository and passed to a `--manifest` option of the seed (the bucket from
  `HAKEMLI_LOCAL_BUCKET` and the others in `engineering/setup.md`), read through each person's own SSO login. Not built:
  it waits for the manifest's shape and for who may read the bucket.

- **A seed that stops in the middle leaves a part.** It is not one transaction (the data needs real times). One that
  stopped after the organization was made goes on at the next run; one that stopped later has to be emptied
  (`supabase stop --no-backup`) and run again.

- **A study's overview names its panel by slug.** "Panel · izmir-test-paneli": the overview reads the spec, not the panel. Show the panel's name (`P1B-05`).

- **The dry run does not name a missing panel.** `console_study_validate` says `ok` for a spec whose panel is not in the organization; saving refuses it (`invalid`). Add the check to the dry run when it is next redefined (`P1B-03`).

- **Toasts cover the reviewer app's tab bar on a phone.** A toast sits at the bottom of the screen, over the three places, until it goes. Lift it above the bar in the reviewer frame if it gets in the way (`P1B-02`).

Problems noticed while doing something else. Add a line; do not fix them inside an unrelated task.

- **To discuss after D-050 (2026-11-28).** Choosing specific members as a study's audience (the user's note: "kitle
  mantığı spesifik üyeler üzerine olacak"); removing the hidden presets for good (needs the user's approval); whether
  the tags companion ("Etiket sorusu ekle" under "Detaylar") stays now that the `tags` preset is hidden; `ref_closer` is
  now named "Önce / Sonra", the same words as the desk's wipe toggle.
- **Three test suites fail on Windows, before and after D-050.** `packages/ui`'s colour-discipline test compares paths
  with `/` and so flags its own token files under `\`; `packages/db`'s scratch Postgres does not start
  (`unix_socket_directories=''` reaches Postgres 18 with its quotes: "could not create lock file ''/.s.PGSQL..."), even
  with `HAKEMLI_PG_BIN` set; `tools/cli`'s `main.test.ts` expects Unix file modes (0o755). None of the three touches
  what D-050 changed; `pnpm check` stops at the first.
- **Pages feel slow in development (measured 2026-11-24, one laptop, one run each).** Time to first byte over ten
  console pages: production (`next build` 1 min 45 s, then `next start`) 37 to 103 ms; turbopack dev 0.37 to 0.60 s on
  a revisit, about 2 s the first time a route is visited, 2 to 4.5 s after a restart (15.5 keeps no cache that helps),
  and 11 to 15 s for the very first request after a start (`/`, middleware and layout); webpack dev 5 to 15 s on a
  first visit, 3.9 to 6.8 s on every return after about a minute (it drops idle pages and compiles them again), 0.45 to
  1.6 s only for requests a few seconds apart. Production carries the same middleware, session check and data calls
  in about 50 ms, so the database and the page code are not the slow part: development mode is. Memory: production
  134 MB, turbopack dev 0.9 GB fresh and 1.8 GB after hours. A turbopack server left running for hours was the
  slowest case in daily use: 1.0 to 1.6 s on pages it had already compiled, against 0.37 to 0.60 s on a fresh one
  (one run); a restart costs 11 to 15 s once and is worth it. Use production (`pnpm --filter @hakemli/web build`, then
  `start`) for clicking through the product and for judging the desk's speed; keep turbopack for editing. Not tried: a
  Windows Defender exclusion for the repository and `.next` (needs an administrator), and Node 22 (`.nvmrc`; this
  machine runs 24).
- **A stray lockfile makes Next treat the home folder as the workspace root.** `C:\Users\arsla\package-lock.json`
  (empty, from February) is picked over the repository's, and every start prints the warning. Setting
  `outputFileTracingRoot` and `turbopack.root` to the repository was tried and changed no timing, so it is not the
  cause of the slowness; deleting that file or setting the two options silences the warning.
- **`.claude/launch.json` entries do not start from the desktop app on Windows.** `runtimeExecutable: "sh"` answers
  "Command not found: sh". A `pnpm` entry (`runtimeArgs: ["--filter", "@hakemli/web", "dev"]`) starts fine; it was
  added as `web-pnpm` beside the `sh` entries, which were left as they were.

- **Connector against a real bucket.** `connector.local.test.ts` has not been run: it needs an SSO login and
  `HAKEMLI_LOCAL_BUCKET`, `HAKEMLI_LOCAL_REGION`, `HAKEMLI_LOCAL_PREFIX`, `HAKEMLI_AWS_SSO_PROFILE` (and
  `HAKEMLI_APP_ORIGIN` for the CORS part). Run `pnpm --filter @hakemli/connectors test:local` once before `P0-08`; it
  is the only proof that Node's `fetch` sends the `Origin` and preflight headers the CORS check relies on, and that
  `AssumeRoleWithWebIdentity` works without ambient credentials is still unproven until H-05.
- **Templates are unproven.** `infra/customer-role.cfn.yaml` was never deployed or linted (`cfn-lint` is not
  installed), and the Vercel claim format in `infra/broker-trust.json` was read from Vercel's page, not tried. H-05
  proves both. `infra/` is not linted by `pnpm check`.
- **Share app and the bucket.** Decided in `P1A-12`: `apps/share` signs a report's media itself, so
  `infra/broker-trust.json` now lets the production of both the `web` and the `share` project assume the broker; fill
  `<VERCEL_SHARE_PROJECT>` at H-05.
- **Toast over a dialog.** A toast shown while a modal dialog is open is visible but cannot be clicked until the dialog
  closes (D-019). If a screen needs a dismissable message inside a dialog, show it inside the dialog instead.
- **Fonts preload.** Each page preloads four font files (Geist and Bricolage Grotesque, `latin` and `latin-ext`); Geist
  Mono loads on demand. Fine for the console; measure before the public pages of Phase 3.
- **Design pictures.** `docs/design/comps` holds ten generated pictures of screens that are not built. They are
  references, not specifications; `docs/design/direction.md` lists where they are wrong. When a screen is built and
  differs on purpose, say so there.
- **Theme switch.** The theme follows the system. A switch for the person (stored like the locale, in a cookie) is not
  built; it belongs to console settings.
- **Older Safari.** A dialog's backdrop is transparent before Safari 17.4, where a backdrop cannot read the theme
  variables. The dialog itself works.
- **Locale switcher.** The `hakemli_locale` cookie is read but nothing writes it yet. The switcher belongs to console
  settings and arrives with the second company (Phase 2).
- **A shared claim never expires.** A holder who leaves a shared group keeps it until they give it back; there is no timeout and no way for an editor to take it back yet. `P1A-09` (board) or ops tools should offer one.
- **A group given back half done.** In independent mode a reviewer who gives back a group keeps counting as one of its holders for the tasks they answered; the tasks they did not answer get one response fewer unless the group admits another holder. Revisit with real use.
- **Members can read every response by the API.** Row-level security lets any member read the organization's responses (as they read results in the console). The desk functions never show one reviewer another's answers in independent mode, but a member who queries the tables directly can. Narrow it in `P1A-10` if internal studies need blindness between colleagues.
- **ICU on the hosted database.** Free tags are lowered with `collate "und-x-icu"`; Supabase's Postgres has ICU, but check it with the hosted migrations (H-09).
- **The media route for the desk.** `/api/media` signs with the console's grant; a desk variant that signs through `deskMediaGrant` (per task) arrives with the desk screens (`P1A-09`).
- **Unsupported formats are still not flagged.** `studies.md` promised the warning to `P1A-07`; it needs a count over the slice's files in the database (by extension or mime, against what the desk viewers play), which the dry run does not return. Add it to `console_study_validate` and show it with the other warnings.
- **Fields arrive hidden.** A fresh import marks every field hidden until someone confirms them on the dataset's Fields tab, so the study editor's "fields shown on the desk" chips all say hidden and the desk shows none. Consider a link to the Fields tab from the editor when every field is hidden.
- **The study summary is far down on a phone.** At 375 px the summary and the publish button come after every section. The console is desktop first; a sticky publish bar on phones is a small change if it matters.
- **A viewer on a draft study** was not tried in the browser (only an owner was signed in). The page sends a viewer to the overview whatever the status, and the new-study page asks for `editor` (`apps/web/app/__tests__/routes.test.ts`).
- **The spec is JSON only.** `studies.md` shows the spec as YAML; reading YAML needs a dependency, so paste takes JSON and copy writes JSON. Revisit with the CLI (Phase 3). In the app's browser pane the clipboard is refused and copy falls back to selecting the text, as designed.
- **Local test data.** Organization `kuzey` on the local stack has dataset "Destek yanıtları" (24 items, 12 cases of `model-a` and `model-b`, text parts), its published A/B study without groups (12 tasks), a closed copy, a draft copy, and "Destek yanıtları · gruplu A/B" (4 groups of 3) with answers from both test accounts. `mehmet@example.com` was added to `kuzey` as a viewer for the two-reviewer check.
- **Shared mode on the desk's screens** was not tried in the browser; the database tests cover it, and the screens are the same components. Try it with the first shared study.
- **The desk has no sign-out.** Its header has the mark, the study and the board; a reviewer signs out from the console. The reviewer home of Phase 1b brings its own frame.
- **A desk tab says only "Hakemli".** The board's tab carries the study's name; a group run's and the queue's do not yet.
- **Reviewer addresses in insights.** The `reviewer` dimension and the list's entries name reviewers by address, which every member already sees in Phase 1a (internal studies only). A panel study (Phase 1b) must name panel reviewers by a code, never an address.
- **Small numbers.** A mean's interval uses the normal approximation, too narrow below about 30 answers; the results page says "directional" under 30 responses (`P1A-11`). A t interval for small groups would be more honest still.
- **Results tables scroll on a phone.** At 375 px the breakdown table's difference bars and actions are reached by scrolling the table sideways, as every console table does. A stacked phone layout is a small change if phones matter for results.
- **Answers behind a bar are the first 200.** The dialog filters the group's first 200 answers by the bar's answer and says when the group has more. Filtering by answer in the database comes with the frozen report or the API.
- **Groups come in byte order.** A breakdown lists its groups in the database's byte order, so `ödeme` and `ürün` come after `teslimat`. Sorting by the study's language belongs to the page if readers mind.
- **A results page title on a wrong address.** Like the study page, the results page names the study in the tab title before it finds that the address names another of the caller's organizations; RLS keeps non-members out, so nothing leaks across tenants.
- **Local test data (results).** `kuzey` also has three single-item studies on "Destek yanıtları", answered by both test accounts through the desk: "iyi mi kötü mü" (binary, tags, comment), "kalite puanı" (rating) and "hata kategorisi" (classify).
- **The queue's pages follow the order of tasks.** A task freed after 30 minutes and handed out again may have a lower place than the batch on screen, and shows up only when the reviewer starts the queue again.
- **Balance values from JSON numbers.** The deal reads a number as its text. Core and the database agree for numbers as JavaScript writes them (`2.5`, `8`); an exponent form (`1e21`) would read differently. Items arrive through the importer, which writes JavaScript's form; revisit if a study balances over such a field.
- **Forms are never removed.** Saving a draft with a changed form adds a row; old rows stay. Small, and removing them needs a rule for drafts; revisit if the table grows.
- **Database collation of balance values.** The deal compares slot a's field texts with `COLLATE "C"`; only a column's collation can be changed in a test, not the text `->>` gives, so that line is proven by review and by the scratch cluster's C locale, not by an en_US test.
- **Slices list ids, not more.** The items dialog shows a frozen slice's first 200 ids. Paging further, and opening an item from there, come when someone needs them.
- **Hosted sign-in is unproven.** Everything was tried against a local Supabase (Auth v2.172). Turnstile, the mail
  templates in the dashboard and the gate's behaviour on the hosted Auth version are checked when H-03 and H-06 are
  done; the six steps are in `engineering/setup.md`.
- **No invitation e-mail.** An invitation is a row; the inviter passes on the sign-in address by hand (the members
  screen shows it). Sending a mail needs our own SMTP (H-07) and a decision on its wording.
- **Console home.** `/c/[org]` opens on Data > Datasets until Home arrives with studies (Phase 1a).
- **Real bucket not tried.** The acceptance check of `P0-08` (an image and a video from a connected development bucket)
  was not run: reaching hubx's bucket from this machine needs the person's own SSO session, and using it was declined
  by the agent's permission rules. Run it as `engineering/setup.md` says, and also `pnpm --filter @hakemli/connectors
  test:local`, which still has never run.
- **Rate limits are per instance.** `createRateLimiter` budgets live in one server instance's memory. Revisit with a
  shared store (database or a cache service) when traffic or abuse makes it matter.
- **Connector per route bundle.** Each route bundle builds its own connector, so cached credentials are not shared
  between `/api/media` and the check route. Harmless now; measure before Phase 1b traffic.
- **A test report left a trace in the local audit log.** Checking `P1A-12` in the browser, the existing hubx report was uploaded to the local stack and taken down again; one `report.published` row in the local `audit_log` still names its slug. The log is append-only and the attempt to remove the row was refused, rightly; resetting the local stack clears it.
- **Share pages in the app's browser pane.** The pane blocks requests a sandboxed page makes (`ERR_BLOCKED_BY_CLIENT`), so pictures of a report do not load there; in Chrome they do (the local test). Check share pages in a real browser.
- **Report keys are found by their look.** `reportMediaKeys` takes strings ending in a media extension under the connection's prefix. A key built at run time from pieces, or without an extension, is not found and its media does not play; a key the report names but never shows is signable. Revisit if a report format needs more.
- **One connection per report.** `report_media` keeps a connection per key, but publishing takes one. A report showing media from two folders needs two connections merged into one prefix, or a second publish path.
- **The links table scrolls at medium widths.** At about 800 px the state, opens and last opening of a link need a sideways scroll; at 1280 px they fit. A stacked layout for narrow screens if it matters.
- **A tie heads a card by the option's key.** When two options share the top share, a results card's headline names the one first in byte order ("bad" before "good"), not the form's first option. Pass the form's order to `headline` if it matters.
- **The `?` key in the browser pane.** The pane's synthetic key presses did not open the desk's help, though the button does and core's keymap tests map `?` to help; try the key by hand once on a real keyboard.
- **Local test data (P1A-13, P1A-14).** `kuzey` also has three migrated studies (`yerel-deneme-*`, from synthetic exports), a shared-mode picks study ("ortak seçim"), a frozen snapshot report and its link.
- **Gallery samples ship.** `apps/web/public/dev-media` (about 1.4 MB of synthetic files) is served in production too,
  though `/dev/desk` answers 404 there. Move them out of `public` if the size or the oddity starts to matter.
- **The real-bucket check also covers the desk.** At H-17, open a text part stored as a file and an audio file of a
  dataset in the desk viewers: both read bytes from the bucket, so they prove its CORS rule and `connect-src`.
- **Form seconds are assumptions.** `PRESET_SECONDS` in `core/src/forms/estimate.ts` replaces nothing yet; update it
  from `docs/plan/timing-baseline.md` when H-15 lands, and from live medians once a preset has 30 responses.
- **Timing gaps are an estimate.** The old app saved decisions, not task durations, so the baseline reads the gap
  between one reviewer's consecutive decisions. A pick changed later overwrote the first one, and without the optional
  SQL export a review edited later counts at its last save. Replace the baseline with measured `duration_ms` medians
  once Hakemli studies have 30 responses per preset (`../product/forms.md`).
- **Import from the bucket is untried against S3.** The routes are tested with a fake reader and in the browser up to
  `not_configured`. Run one import from the development bucket during the real-bucket check, with a manifest of a few
  thousand lines, and watch the step times in the server log.
- **An import has no undo.** A wrong import is fixed by importing the right manifest again (items update) or by a new
  dataset. Deleting a dataset or its items is not built; it needs a decision on what happens to studies that used them.
- **Text parts stored as files** (`type: text` with `path`) are listed with a link in the item preview; reading their
  bytes needs the bucket's CORS rule and arrives with the desk renderers (`P1A-03`).
- **Unsupported formats are not flagged yet.** `content-model.md` asks for an import warning on a format browsers do not
  play. The importer knows only names here; do it with `P1A-03`, where the renderers decide what plays.
- **The manifest can change between steps.** A step reads the object by key; if it is replaced mid-import the rest is
  read from the new file. Keep the ETag from the first `head` and refuse a step on a different one if this bites.
- **Two slow tests.** The two ported middleware tests wait out the six-second sign-in budget each, so `pnpm check`
  takes about twelve seconds longer. Make the budget injectable if that starts to hurt.
- **Local stack is running.** `supabase start` was left up on this machine with two test accounts
  (`ayse@example.com` owner of two organizations, `mehmet@example.com` viewer). `supabase stop` ends it.
- **Storage keys.** `core` refuses keys containing `?`, `#`, a backslash, control characters or a percent-encoded dot or slash. A customer with such object names must rename them; revisit if a real customer hits it.
- The repository is not a git repository yet. Initialising it and the first commit are the user's call.
- `.claude/launch.json` adds one machine's nvm path before `pnpm`. Harmless elsewhere, but worth replacing if a second developer joins.
- Next.js 16, TypeScript 7 and Vitest 5 exist. We stay on 15.5, 5.9 and 3.2 on purpose (D-015); revisit after Phase 0.

## Log

Newest first. One line per finished task or decision.

- 2026-12-08: D-053, panel invite codes stored as plaintext (migration 0030); `console_panel` returns `code`; invite list shows full code with a "Copy link" button; fallback to prefix for pre-0030 rows. Human step: apply migration to the hosted Supabase.
- 2026-12-01: D-051, console and ops skin plus left sidebar (groups, rail, phone drawer, `hk_sidebar` cookie, trail in a top bar); in-page Data and Settings tabs and `SectionNav` removed. Unit and markup tests added in `apps/web`; looks not yet seen in a browser.
- 2026-12-01: sidebar sized up (260 px / 52 px rail, 32 px rows, 20 px icons, 14 px labels; sidebar head and top bar both 52 px so their lines meet; the rail head shows only the expand button); every console page title carries an info bubble (new `components/page/PageTitle.tsx`; lists, details, new study); the bar of a study layer and of a connection step is one click target (stretched button). Not looked at in a browser.

- 2026-11-28: D-050, on branch `feat/study-pages-ux`. The study editor is three layers (name and data, form, who
  answers) with the preview and summary last (time first); seven presets offered (`OFFERED_PRESETS`), the rest hidden;
  `suggestForm` ranks three variants that share cases and never suggests a hidden preset; questions folded under
  "Detaylar", no comment added there, scales five points; mode, answers per task, groups and seed off the page; the spec
  JSON gone from the console (copy, paste, the definition tab). The connection page is a sequence of steps ("Yaptım,
  devam", `apps/web/lib/connectionSteps.ts`), then the check with a link back to the failing step, then a file preview;
  its words shortened; every setup step, the role address too, can be marked done, since a laptop on SSO needs no
  role (`engineering/setup.md` and the agent skill updated). Tests: core 674, web 202 (12 new), forms, share,
  connectors, tools green. In the browser on the
  local stack (`deneme`, 3-variant manifest) at desktop dark and 375 px light: layers, suggestion, tiles, details,
  summary, a draft on a hidden preset, the definition tab, every connection step (a role address saved and removed
  again to see the check step). The local stack needed `pnpm local:migrate` first (0020 to 0026 were missing).
  The `sh` entries of `.claude/launch.json` do not start on Windows; a local `web-pnpm` entry (not committed) did. Later the same day: the editor's summary no
  longer shows a panel study's reward (still saved), and the line under the preview ("Tuşları denemek...", "İlk 12
  görev.") is gone. Fixed: a panel or link study could never be published from the editor (since
  `P1B-05`: the page compared its bare spec with the one sent to the database, which carries the panel terms, so it
  was always "behind"); checked in the browser for team, panel and link.
- 2026-11-26: Fixed the `multi_ref` and `ref_rating` crash on `/dev/forms`: `WipeView` read `event.currentTarget` inside a state updater that ran after the event (null by then); the size is now read in the `onLoad` handler. Not caught by tests (static render, no image load).

- 2026-11-26: desk follow-ups (decisions of the day): `ab_criteria` answers every criterion in its own A, Eşit, B row and the cards choose nothing (`cardsChoose`, `criteriaRows`); `Enter` on a required half-named ranking or best-worst shows `missing` and stays; the magnifier is off by default while the wipe shows (`magnifierWipe`). Tests added; browser check still to do.
- 2026-11-26: `P2-14` built (browser check still to do): choice buttons by content width, joined scale bar, graded pair as seven squares, foot bars as the A/B radios, two-column centred flow for several questions; new labels `selected` and `equal`.
- 2026-11-26: `P2-15` built (browser check still to do): slider number field and `−` / `+` buttons, also per row of a score per item; new labels `decrease`, `increase`.
- 2026-11-26: `P2-13` built (browser check still to do): `ab_graded` stored mirrored in a flipped pair, lock bar as a CSS animation, magnifier on by default, `classify` words "Kullanılabilir / Düzeltilmeli / Kullanılamaz", `WipeView` safe without a reference.
- 2026-11-26: `P2-12` built (browser check still to do): an "Önce/Sonra" wipe for edits (image reference and image items), remembered, one divider for all cards, a slider handle whose `←` `→` answer nothing (`handle` in core's `keyToAction`).
- 2026-11-26: `P2-11` built (browser check still to do): a magnifier (lens, same-spot rectangles, wheel zoom and size,
  `Z` and a toggle) replaces click zoom, remembered in `localStorage`; touch gets an expand button instead.

- 2026-11-26: `P2-10` built (browser check still to do): a click on an item answers as its key does (`clickItem`), foot
  bars on the cards, an image's whole card a target on a wide desk, click-to-zoom gone.

- 2026-11-26: `P2-09` built (browser check still to do): the inputs and fields in a strip above the stage, the view lock
  counted down on the answer targets, a confirmation with undo in the header, the rate badge in the stage's corner.

- 2026-11-26: `P2-16` built (browser check still to do): ranking and best-worst confirmed by "Tamam"/`Enter`, ranking targets reorderable by drag and `←` `→`.
- 2026-11-26: D-049 and the second desk UX round `P2-13` to `P2-16` planned (graded pair mirrored, answer look, typed slider, reorderable ranking with a confirm).
- 2026-11-26: D-048 and the desk UX pass `P2-09` to `P2-12` planned: prompt strip on top, countdown on the answers,
  click an item to choose it, a magnifier, a before/after slider; display settings in `localStorage`.

- 2026-11-26: Reviewed the current project structure and phase status; recorded outdated overview references above.

- 2026-11-26: An `AGENTS.md` (and a `CLAUDE.md` importing it) in `apps/web`, `packages/core`, `packages/db`,
  `packages/forms` and `packages/ui`: the gate tests, the traps and the places a change reaches, as of this date. The
  root `AGENTS.md` points at them and asks that a change keeps them true.

- 2026-11-25: `pnpm local:seed`: the same made-up data on every laptop (organization `demo`: studies in every state and
  audience, a panel of twenty reviewers, results by age and gender, earnings, flags, panel requests), through the
  apps' own functions. Setup: `engineering/setup.md`, "The same data on every laptop".

- 2026-11-24: The study editor: each choice a card, the form picker by how many items a task shows, the desk preview in the panel beside the form, the desk laid out by its own width rather than the window's (it keeps the last whole form while a field is half typed), JSON paste on drafts too, a floating preview button on a phone; explanatory leads removed from the results page.
- 2026-11-24: D-047. A published study opens on its results under one header (answers so far, the one action, the rest small); its definition is a tab; the console's breakdown reads against an "All answers" row like the shared report.
- 2026-11-24: The shared report reads against the whole: an "All answers" row atop a breakdown, the difference header names its unit, a small group's tag sits by its value, a titled block per part, one line per question on top.
- 2026-11-24: Turkish UI words on the study, results, dataset and report pages: Çıktı, Sürüm, Veri seçimi, Gruplama, Genele göre fark, hata payı, Hakem, Cevap, JSON olarak kopyala/yapıştır; glossary updated.
- 2026-11-24: `P1B-04` done. Quality flags (too fast, same side) that hold an earning back, our staff's `/ops`; migration `0026`.
- 2026-11-24: `P1B-12` done. Public links answered with or without an account, kept apart and never paid; migration `0025`.
- 2026-11-24: `P1B-11` done. Results by age, gender, province, education, occupation and participant, in groups of five or more; migration `0024`.
- 2026-11-24: `P1B-05` done. A panel study's frozen reward, the earnings record, the reviewer's earnings; migration `0023`.
- 2026-11-24: `P1B-03` done. Panels, codes, the panel audience, the reviewer's task list; migration `0022`.
- 2026-11-24: `P1B-02` done. Profile, three versioned draft texts, readiness; migration `0021`.
- 2026-11-24: `P1B-01` done. Reviewer accounts at `/r/giris` behind a switch, the reviewer frame; migration `0020`.
- 2026-11-24: D-046: the reviewer side of Phase 1b is built before the company: open reviewer accounts, consent,
  panels, earnings (record only), segments of five or more in results, public links answered without an account.
  Phase 1b detailed in `implementation-plan.md` (`P1B-01` to `P1B-13`).
- 2026-11-24: Timed the console three ways (webpack dev, turbopack dev, production build and start); production
  answers about 10 times faster than turbopack on a revisit and 30 to 100 times on a first visit, and the stray
  home-folder lockfile is not the cause. No code changed; numbers and follow-ups under "Follow-ups".
- 2026-11-23: D-045: the analysis theme (after artificialanalysis.ai): white and black with hairlines, serif titles,
  pills, one violet marker, six data colours, `Card`, `Badge`, `SectionTitle`; a person's own theme in the account
  menu. On branch `design/analysis-theme`. The logo: a black pill with three frames and the name, chosen from twelve
  MarketingX vector concepts (`docs/design/logos/`).
- 2026-11-23: A second made-up manifest, `samples/urun-aciklamalari.jsonl` (12 cases x `model-a`/`model-b`/`model-c`,
  inline text only). Read with the upload's own reader: 36 items, no problems; core's planner makes 12 tasks for an A/B
  and for a set of three. Imported through the console on the local stack (Bilgisayarımda): 36 lines, 36 added, none
  rejected; 12 items per variant; field types confirmed. The local organization `deneme` now holds the connection
  "Örnek", the dataset "Ürün açıklamaları" and a draft A/B study on it (`ab_tie`, `model-a` against `model-b`, 12
  tasks, about 6 minutes; the editor warns that `model-c`'s 12 items are not compared). Not published.
- 2026-11-16: `P2-08` done. The `hakemli` command line, the blind-copy plan and the agent skill. The part of Phase 2
  that needs no company is done.
- 2026-11-16: `P2-07` done. Organization keys (D-044, approved): checked in the database, acting as a member of their
  own; `/api/v1`; Settings > API keys; migration `0019`. D-043 approved.
- 2026-11-16: `P2-06` done. The phone-first desk.
- 2026-11-16: `P2-05` done. Differences that stand out, reviewer agreement, honesty labels, labels picked together,
  variants across studies; migration `0018`.
- 2026-11-16: `P2-04` done. `multi_ref` with a hidden reference named in the spec; migration `0017`.
- 2026-11-16: `P2-03` done. `rank` and `best_worst`, the `ranking` and `best_worst` presets, their results; migration
  `0016`.
- 2026-11-16: `P2-02` done. The `set` layout (3 to 8 named variants of a case, shown in an order drawn per reviewer)
  and `best_of_n`; migration `0015`. D-043 written (approved the same day).
- 2026-11-15: `P2-01` done. The `slider` answer type and preset; migration `0014`.
- 2026-11-15: D-042: the part of Phase 2 that needs no company starts before Phase 1b (`P2-01` to `P2-08`).
- 2026-11-15: `P1A-17` built (Google Cloud Storage connections, D-041; migration `0013`); a real bucket waits on H-19.
- 2026-11-15: `P1A-16` done (files of several buckets in one dataset, D-040; migration `0012`).
- 2026-11-15: D-036, D-037, D-038 approved. D-039: the old Review Desk is left behind; H-15 and `P0-11` dropped,
  the migration tool unused.
- 2026-11-15: Local trial made easy: `pnpm local:env`, `samples/destek-yanitlari.jsonl` and "Try Phase 1a locally" in
  `engineering/setup.md`.
- 2026-11-15: `P1A-15` done: Phase 1a reviewed; built, not closed (hubx's own study and the cutover wait on people).
  Phase 1b waits on the company.
- 2026-11-15: `P1A-14` built: the migration tool and `ops_migrate_study`, the cutover checklist; every count equal on
  synthetic exports; the parity checklist ticked. The real run is H-18. D-038.
- 2026-11-15: `P1A-13` done: a results view frozen into a sealed snapshot report, drawn by the share server from its
  counts; later answers change nothing. D-037.
- 2026-11-15: `P1A-12` built: eval-share ported; reports sealed by the web server, opened by the share server in an
  opaque origin; the console's Reports page. Plays media from the real bucket at H-17. D-036.
- 2026-11-15: `P1A-11` done: the results page, a card per question, the view in the address, the answers behind
  every number, exports equal to the screen. Insights parity item ticked. D-035.
- 2026-11-15: `P1A-10` done: the insight query counts in the database, the statistics live in `core`. D-034.
- 2026-11-15: `P1A-09` done: the desk's board, group runs and queue, on the desk functions alone, tried with two
  reviewers in the browser. D-033.
- 2026-11-15: `P1A-07` done: studies are set up in the console as one spec document, with a suggested form, the real
  desk as a preview, copy and paste of the spec, and the lifecycle on the study's page. D-032.
- 2026-11-15: `P1A-08` done: the desk's data path in the database (assignments, responses, history, answers, the
  desk functions), blind by construction, time measured by the database. Built in parallel with `P1A-07`. D-031.
- 2026-11-15: `P1A-06` done: studies saved, checked and published by the database the way `core` plans them; the
  scratch test cluster runs without autovacuum. D-030.
- 2026-11-15: `P1A-05` done: slices, picked the same way by SQL and `core`, frozen as a list; a Slices tab on each
  dataset. D-029.
- 2026-11-15: `P1A-04` done: the desk, its rules as a pure function, every preset on `/dev/forms`. D-028.
- 2026-11-15: `P1A-03` built: the desk's media viewers and the development gallery; the CORS proof waits on H-17. D-027.
- 2026-11-15: `P1A-02` done: the generated keymap, with the old desks' key cases as parity tests. D-026.
- 2026-11-15: `P1A-01` done: forms in `core` (schema, presets, overrides, answers, estimates). Phase 1a started at the
  user's word while Phase 0 waits on people. D-025.
- 2026-11-15: `P0-12` done. Security pass now enforced by tests; documents corrected; Phase 0 stays open on H-08,
  H-16 and H-17.
- 2026-11-15: `P0-11` tool built; the timing baseline waits for the old Review Desk's exports (H-15).
- 2026-11-15: `P0-09` built (manifest, datasets, imports from the bucket or the browser, console Data > Datasets).
  Waiting on the same real-bucket check as `P0-08`. D-024.
- 2026-11-15: `P0-08` built (connections, media route, console Data). Waiting on one real-bucket check. D-023.
- 2026-11-15: `P0-06` done. Sign-in by one-time code, a database gate on new accounts, the console frame and the
  members screen; tried end to end in the browser against a local Supabase. D-022.
- 2026-11-15: The look was redesigned from scratch at the user's request: "ink and mark", paper and room themes, new
  faces, a brand mark, motif and photograph, and ten pictures of the screens to come (`docs/design/`). D-021.
- 2026-11-15: `P0-07` done (by a helper agent, reviewed; three fixes in review: an unambiguous cache key, a named
  `wrong_region` failure, time limits on every network call). D-020.
- 2026-11-15: `P0-02` done. The Review Desk look as a Tailwind 4 theme and base components on native elements. D-019.
- 2026-11-15: `P0-03` done. Catalogs, typed keys and a lint rule: no UI string in source. D-018.
- 2026-11-15: `P0-05` done. Tenancy schema with RLS, invitations addressed to an e-mail, append-only audit log, ops
  functions for creating organizations; database tests run against a scratch Postgres they start themselves. D-016.
- 2026-11-15: `P0-04` done (by a helper agent, reviewed). Pure logic of both old apps lives in `core` with parity tests
  against reference copies of the old algorithms. D-017.
- 2026-11-15: `P0-01` done. pnpm workspace with two Next.js apps and five packages; `pnpm check` and `pnpm build` green
  from a clean tree. Decision D-015 recorded.
- 2026-11-15: Project documentation created. Planning complete; see `docs/reference/platform-plani-v7.html` for the
  narrative plan.
- 2026-12-01: D-051 amendment: night and day text separated from the blue, status tones `warn` and `info` (30 tokens), console accent purple, `Status` component, `Badge` warn and info, `TR tone`, table header and cell-link treatment, states mapped to tones in the console tables. Tests: ui 167, web 251, forms 205, core 674. Not yet looked at in a browser.
