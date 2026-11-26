# Implementation plan

Tasks for Phase 0, 1a and 1b in full. Later phases are only in `roadmap.md` until they are near.

How to use this file:

- Take the next `todo` task in `status.md` whose dependencies are `done`, or the one the user names.
- Read the documents under **Read** before writing code.
- **Done when** is the acceptance test. If you cannot meet a line, say so; do not reinterpret it.
- **Human** lists steps only the user can do (`../engineering/setup.md`). Prepare them and ask.
- Finish by updating `status.md`.

Paths are relative to the repository root. Document paths are relative to `docs/`.

## Order and parallel work

```
P0-01 -> P0-02, P0-03, P0-04, P0-05, P0-07      (five tracks can run in parallel after the scaffold)
P0-05 -> P0-06 -> P0-08 -> P0-09 -> P0-10 -> P0-12
P0-07 -> P0-08
P0-04 -> P0-11

P1A-01 -> P1A-02 -> P1A-04 -> P1A-07
P1A-03 -> P1A-04
P1A-05 -> P1A-06 -> P1A-07, P1A-08 -> P1A-09 -> P1A-10 -> P1A-11 -> P1A-14 -> P1A-15
P1A-12 can start any time after Phase 0; P1A-13 after P1A-11; P1A-16 -> P1A-17 (added on 2026-11-15, D-040)

P1B-01 -> P1B-02 -> P1B-03 -> P1B-05 -> P1B-11 -> P1B-12 -> P1B-04 -> P1B-13 -> P1B-09   (D-046)
```

When several agents work at once, one agent owns one package at a time: `core`, `db`, `connectors`, `forms`, `ui`,
`apps/web`, `apps/share`. Two writers never touch the same package in parallel.

---

## Phase 0: foundation

### P0-01 Workspace scaffold
- **Goal:** An empty but real monorepo that builds, tests and lints.
- **Read:** `engineering/conventions.md`, `architecture/overview.md` (Stack).
- **Build:** pnpm workspace; `apps/web` and `apps/share` as minimal Next.js apps (ports 3030, 3031); packages `core`,
  `ui`, `forms`, `db`, `connectors` with an index and one trivial test each; shared TypeScript config; ESLint;
  Vitest per package with the `__tests__` include pattern; root scripts `check`, `dev`, `build`; `.nvmrc` (22),
  `.gitignore` (node_modules, .next, .env*, .vercel, *.jsonl, exported data), `.env.example` per app,
  `.claude/launch.json` with `web` and `share`.
- **Done when:** `pnpm install && pnpm check && pnpm build` pass on a clean clone; both apps start and show a
  placeholder page; importing `connectors` from a client component fails the build.

### P0-02 Tokens and base UI
- **Goal:** The Review Desk look as shared tokens and a few base components.
- **Read:** `engineering/conventions.md` (UI). Reference: Review Desk `app/globals.css`.
- **Build:** Tailwind 4 theme in `packages/ui` with the token table; IBM Plex Sans and Mono through `next/font`; `kbd`
  style, focus ring, reduced-motion rule; components: Button, Field, Select, Table shell, Tabs, Dialog, Toast, Empty
  state, Skeleton.
- **Done when:** A `/dev/ui` page in `apps/web` (development only) shows every token and component; no colour literal
  exists outside `packages/ui`; checked in the browser at desktop and phone width.

### P0-03 Message catalogs
- **Goal:** No UI string is ever hard-coded.
- **Read:** `engineering/conventions.md` (Text and i18n), `product/glossary.md`.
- **Build:** `next-intl` in both apps; `tr` and `en` catalogs; Turkish default; a helper for plural and number
  formatting in Turkish.
- **Done when:** The placeholder pages read their text from the catalog; a test fails if `tr` and `en` do not have the
  same keys.

### P0-04 Port pure logic to core
- **Goal:** Everything from the old apps that survives unchanged lives in `core`, tested.
- **Read:** `engineering/porting.md`, `engineering/testing.md`.
- **Build:** `core/src/hash` (fnv1a), `dealing` (generalized `dealGroups`: any group count and size, `balanceBy`),
  `groups` (tallies, states, next undecided), `tags`, `csv`, `storageKey`, `filters` (over arbitrary fields),
  `core/src/node` (vault seal and open, token create and hash; Node-only entry point), `PRODUCT_NAME`.
- **Done when:** Old test cases pass as parity blocks through the new APIs; the test table in `engineering/porting.md` has the new path
  for every ported file; `core` has no React, Next or I/O import (a lint rule or test enforces it).

### P0-05 Database harness and tenancy
- **Goal:** A tested multi-tenant base.
- **Read:** `engineering/database.md`, `architecture/data-model.md` (Phase 0: tenancy), `architecture/security.md`.
- **Build:** `packages/db`: migration runner, scratch-database scripts (`db:up`, `db:down`), auth shim, test helpers
  (`asUser`, `asAnon`); migration `0001_tenancy.sql`: `private` schema and helpers, `organizations`, `org_members`,
  `org_invites`, `org_domains`, `audit_log`, `console_whoami`.
- **Done when:** Tests prove: a member of B reads nothing of A; `anon` reads nothing; role gates hold for each role;
  `audit_log` cannot be updated or deleted; every migration applied twice is a no-op.

### P0-06 Sign-in and console shell
- **Goal:** An invited person signs in with an email code and lands in their organization's console.
- **Depends on:** P0-02, P0-03, P0-05.
- **Read:** `product/surfaces.md`, `architecture/security.md`. Reference: Review Desk `lib/supabase/*`, `middleware.ts`,
  `app/login`.
- **Build:** Supabase clients (browser, server, middleware) with the ported middleware tests; `/login` with one-time
  code and Turnstile; accounts only for addresses that `private.email_may_join` accepts (wire it to Supabase Auth's
  sign-up gate and grant it to the auth role only); `console_claim_memberships()` once after sign-in; organization switcher; `ToastProvider` in the console layout with its labels from the catalog; console layout with the navigation of
  `product/surfaces.md` (sections that do not exist yet are hidden); Settings: members list, invite, role change; security
  headers.
- **Done when:** Route tests cover signed-out redirect, wrong organization (404), and role-gated pages; in the browser,
  an invited address signs in and an uninvited one gets a neutral message; headers are present.
- **Human:** H-03, H-06, H-09 and H-14 (and H-07 before inviting anyone outside the team).

### P0-07 S3 connector
- **Goal:** One interface to read a customer bucket, with three credential sources.
- **Read:** `architecture/bucket-access.md`.
- **Build:** `packages/connectors`: `CredentialSource` (`oidc-broker`, `sso-profile`, `static-dev`), credential cache,
  `presignGet`, `list`, `head`, `readRange`, `checkConnection` returning named failures (including the CORS, content
  type and range checks); `infra/customer-role.cfn.yaml`, `infra/broker-trust.json`, `infra/bucket-cors.json` with
  placeholders.
- **Done when:** Unit tests with the AWS SDK mocked cover every check's failure message and cache expiry; one
  `*.local.test.ts` signs and fetches a real object through the SSO profile; `server-only` guard in place.
- **Human:** H-05 for the production source. Until then hubx's bucket is reached with `static-dev`.

### P0-08 Connections and media route
- **Goal:** A company connects a bucket and the console can show a file from it.
- **Depends on:** P0-06, P0-07.
- **Read:** `architecture/bucket-access.md` (Connection check, Media route), `architecture/data-model.md`.
- **Build:** Migration `0003_connections.sql`: `connections`, `console_connection_save`, `console_connection_checked`,
  `console_media_grant`; console Data > Connections: add (shows the external id and the template to give to the
  customer's developer), run check, see named failures (each `FailureCode` of the connector mapped to a catalog
  text); `/api/media` and `/api/media/sign`; the app builds the connector once with `sourceFromEnv` and supplies
  `getOidcToken` (on Vercel the token is in the `x-vercel-oidc-token` request header).
- **Done when:** Route tests: 401 without session, 400 bad key, 404 key outside the member's organization, 503 when
  signing fails with no URL in the log, 302 with the cache header on success; database tests for the grant function
  across organizations; in the browser a connected dev bucket shows an image and plays a video.

### P0-09 Manifest and import
- **Goal:** Items enter the system from a manifest, with fields inferred.
- **Depends on:** P0-08. The media grant of `0003` then also answers for keys of a dataset's items; the console's file
  preview moves from "type a path" to the item preview.
- **Read:** `product/content-model.md`, `architecture/data-model.md` (Phase 0: data).
- **Build:** `core/src/manifest`: zod schema, streaming JSONL parser with line numbers, field type inference, blind-path
  check; migration `0004_datasets.sql`: `datasets`, `imports`, `dataset_fields`, `items`, `item_parts`, import
  functions; `/api/import` reading the manifest from the bucket in chunks; console Data: create dataset, import, see
  rejected lines, preview items with media, confirm field types and visibility.
- **Done when:** Core tests cover valid, invalid and edge manifests; database tests prove re-import updates instead of
  duplicating and that type mismatches are reported; a 10,000-line manifest imports within the function time limit by
  chunking; preview shows text, image, audio and video parts.
- **As built (D-024):** two routes instead of `/api/import` (`/api/datasets/:id/imports` opens, `/api/imports/:id/step`
  reads one range), a second way in from the person's computer (source `upload`, the browser runs the steps), and
  inference and the blind check in SQL at the end of an import rather than in `core`.

### P0-10 Import hubx items
- **Goal:** hubx's existing outputs are a Hakemli dataset.
- **Depends on:** P0-09.
- **Read:** `engineering/porting.md` (Data mapping).
- **Build:** `tools/convert-review-rows`: converts the factory's exported rows to a manifest, with a neutral variant
  label and no model name anywhere; a count report.
- **Done when:** Item, output-part and input-part counts equal the source counts; failed attempts are items with a text
  output; the converter has tests on synthetic rows.
- **Human:** H-08; upload the manifest to the bucket.

### P0-11 Timing baseline
- **Goal:** Real seconds-per-task numbers for pricing.
- **Depends on:** P0-04.
- **Build:** A read-only script over exported old reviews and picks that computes median seconds between consecutive
  decisions per form type; writes a new document, `plan/timing-baseline.md`.
- **Done when:** The document lists the median, the sample size and the method for each form type that has data, and
  says which presets have none.
- **Human:** Provide the export (no direct access to the old database from agents).
- **As built:** `tools/timing-baseline` (a workspace package of its own, run with `pnpm --filter
  @hakemli/timing-baseline baseline <files>`); the export steps are H-15 in `engineering/setup.md`. The old review screen
  stands for `binary` (with tags and a note, split in the document); UGC picks stand for `classify`.

### P0-12 Phase 0 review
- **Goal:** Close the phase honestly.
- **Build:** A security pass over every policy, function and route against `architecture/security.md`'s checklist;
  update every document that drifted; list what is unverified.
- **Done when:** The exit criteria in `roadmap.md` are demonstrated and recorded in `status.md`.

---

## Phase 1a: hubx internal use

### P1A-01 Form schema and presets
- **Read:** `product/forms.md`.
- **Build:** `core/src/forms`: `FormDefinition` zod schema, the 14 Phase 1a presets, preset override merging,
  `validateAnswers(form, answers)`, default seconds per preset, keys-per-task count.
- **Done when:** Every preset parses; invalid forms fail with a path to the problem; answers are validated per type
  (required, option exists, range, length); the Review Desk form is expressible as `binary` + free tags + comment.
- **As built (D-025):** companions (one tags, one comment question) are how a preset combines with free tags and a
  comment; overrides match the preset's questions by position. Editor warnings (`formWarnings`) were added for rule 6.

### P1A-02 Keymap generator
- **Depends on:** P1A-01.
- **Read:** `product/forms.md` (Keyboard).
- **Build:** `core/src/forms/keymap`: `keymap(form)`, `keyToAction(event, context)`, reserved keys, conflict detection,
  Turkish layout handling, typing-in-text context.
- **Done when:** The old `keys` and `ugcKey` cases pass as parity tests; a form whose labels would collide with reserved
  keys is rejected; pair forms map arrows to `a`, `b`, `tie`, `both_bad`.
- **As built (D-026):** the old desks' keys that do not clash are kept; the old board's `boardKey` cases are covered
  too; a multi label takes a letter of its own text or key, and a form where one cannot is refused by `checkForm`.

### P1A-03 Media renderers
- **Read:** `product/content-model.md` (Rendering by modality).
- **Build:** `packages/forms`: viewers for text (plain, markdown, code), image (fit, zoom), audio (player, waveform),
  video (player, loop); pair layout with synchronized play and zoom; pinned reference; inputs panel by role; prefetch of
  the next task's media.
- **Done when:** Each viewer is checked in the browser with real files of each modality, single and pair; a text file
  from the bucket renders (proves CORS); keyboard media keys work; nothing scrolls at 1280x800.
- **As built (D-027):** `packages/forms/src/media` (`MediaStage`, the viewers, `syncPair`, `MediaController`,
  `prefetchParts`), `wordDiff` and `waveformPeaks` in `core`, `X` added to the keymap for switching sides, and the
  development gallery `/dev/desk`.

### P1A-04 Questions and desk shell
- **Depends on:** P1A-02, P1A-03.
- **Read:** `product/forms.md` (Simplicity rules).
- **Build:** Question components for `choice`, `multi` (with free tags), `scale`, `text`; the desk shell: focus flow,
  auto-advance, minimum view time, submit, undo, help overlay, preview mode that writes nothing; touch targets.
- **Done when:** Component tests cover one-key submit, multi-question focus flow and undo; all 14 presets render in the
  development gallery; each simplicity rule is demonstrated in the browser.
- **As built (D-028):** `packages/forms/src/desk` (`deskStep`, `Desk`, the question views), `useDeskLabels` in
  `apps/web/lib`, and the gallery `/dev/forms`. `Ctrl`+`Enter` now submits from anywhere (keymap).

### P1A-05 Slices
- **Read:** `product/studies.md` (Slice).
- **Build:** `core/src/slices`: definition schema and the reference sampler; migration: `slices`, `slice_items`,
  preview and freeze functions; console Data > Slices.
- **Done when:** SQL and the TypeScript reference select the same items for the same definition and seed; a frozen slice
  does not change when items are added to the dataset.
- **As built (D-029):** `core/src/slices` (`parseSliceDefinition`, `selectSlice`, `md5Hex`, `md5Hash`, `compareBytes`),
  `0005_slices.sql`, the wrappers in `packages/db/src/slices.ts`, and a Slices tab on the dataset page rather than a
  page of its own under Data.

### P1A-06 Study model and publish
- **Depends on:** P1A-01, P1A-05.
- **Read:** `product/studies.md`.
- **Build:** `core/src/studies`: spec schema, `validateSpec`, task generation and grouping references; migration:
  `forms`, `studies`, `tasks`, `task_items`, `groups`, `group_tasks`; functions validate, save, publish, set status.
- **Done when:** The same spec and seed give the same tasks and groups, in SQL and in the reference; cases missing a
  partner are reported; a published study rejects any change to items or form; status transitions follow the lifecycle.
- **As built (D-030):** `core/src/studies` (`parseSpec`, `validateSpec`, `studyMinutes`, `planTasks`, `planGroups`),
  a `compare` option on `dealGroups`, `0006_studies.sql`, the wrappers in `packages/db/src/studies.ts`. Beyond the
  plan: `console_studies` and `console_study` for the console, and the spec keys `language` and `seed`.

### P1A-07 Study setup in the console
- **Depends on:** P1A-04, P1A-06.
- **Read:** `product/studies.md` (Spec), `product/surfaces.md`.
- **Build:** New study in three choices (data, form, audience) with a live desk preview on the company's own items;
  form suggestion from the data (two variants sharing cases suggests A/B); question and option editing; warnings from
  validation; duplicate study; "copy as spec".
- **Done when:** In the browser, an A/B study is created, previewed and published without touching anything else; the
  saved `spec` reproduces the study when pasted into a new one.
- **As built:** `apps/web/app/c/[org]/studies` (list, `new`, `[id]`), `apps/web/components/studies/*`,
  `apps/web/lib/studyPreview.ts`; core `studies/overrides.ts`, `suggest.ts`, `document.ts`; `previewStudy` in
  `packages/db/src/studies.ts` over `console_study_preview` (added to `0007` by `P1A-08` at this task's request);
  `Desk` props `keyboard` and `onExit`; `Tiles` in `packages/ui`. No route handler was added: every read and write goes
  through the database functions as the member. `routes.test.ts` now also lists every console page with the least role
  it asks for. No dependency added. D-032.

### P1A-08 Desk data path
- **Depends on:** P1A-06.
- **Read:** `architecture/data-model.md` (functions, invariants), `product/quality-and-abuse.md` (time on task).
- **Build:** Migration: `assignments`, `responses`, `response_history`, `answers`; functions `desk_board`,
  `desk_claim`, `desk_release`, `desk_queue`, `desk_submit`, `desk_undo`, `desk_media_grant`; side order chosen and
  recorded per assignment; duration measured by the database.
- **Done when:** Tests prove invariants 2, 4, 5 and 7 of the data model; a non-member cannot take an internal study;
  shared mode keeps history when a decision is overwritten.
- **As built (D-031):** `0007_desk.sql` and the wrappers in `packages/db/src/desk.ts`. No screen: the board and the group
  run are `P1A-09`. The media route's desk variant (signing with `deskMediaGrant`) arrives with them.

### P1A-09 Board and group screens
- **Depends on:** P1A-04, P1A-08.
- **Reference:** Review Desk `components/groups/*`, `components/ugc/*`.
- **Build:** `/d/[study]`: board with a strip of cells per group, who holds what, continue where you left off;
  `/d/[study]/g/[n]`: a group run; queue mode for ungrouped studies; progress.
- **Done when:** In the browser, two users take different groups at the same time, finish them, and resume after a
  reload; the board never shows another reviewer's answers in independent mode.
- **As built (D-033):** `apps/web/app/d/[study]` (board, `g/[n]`, `q`), `apps/web/components/desk/*`,
  `apps/web/lib/deskTasks.ts` (shared with the console's preview); `desk_board` sends cells and field labels; the media
  route reads under a task; core `boardCells`; the desk takes `initial`, `onBoard` and `doneActions`.

### P1A-10 Answers and insight query
- **Depends on:** P1A-08.
- **Read:** `product/insights.md`.
- **Build:** `core/src/stats`: Wilson interval, win rate, win matrix, Bradley-Terry with bootstrap interval; function
  `console_insight`; indexes for the common queries.
- **Done when:** Stats have tests against hand-computed cases; the function returns correct rows for each Phase 1a
  measure with zero, one and two dimensions; a member of another organization gets nothing.
- **As built (D-034):** `core/src/stats` (`wilson`, `meanInterval`, `winRates`, `winMatrix`, `bradleyTerry`,
  `bradleyTerryInterval`), `core/src/insights` (`parseInsightQuery`, `measuresFor`, `insightRows`), `0008_insights.sql`
  and the wrapper `insight` in `packages/db/src/insights.ts`. The function returns counts; core adds the intervals.

### P1A-11 Results page
- **Depends on:** P1A-10.
- **Build:** Study > Results: a card per question, breakdown and filters in the URL, drill-down to items with media and,
  for internal studies, who answered; CSV and JSON export; "directional" label for small samples.
- **Done when:** Every item on the parity checklist under Insights in `engineering/porting.md` is ticked; export totals
  equal the on-screen totals.
- **As built (D-035):** `apps/web/app/c/[org]/studies/[id]/results`, `apps/web/components/results/*` (`Results`,
  `QuestionCard`, `DrillDown`, `SplitBar`, `Bars`, `DifferenceBar`, `useInsight`), `apps/web/lib/results.ts` (the view
  in the address, headline, split bar, comparison, the answers behind a bar, the exports), `StudyTabs` on the study's
  page; `0008_insights.sql`'s list entries carry the items' variants and first outputs.

### P1A-12 Reports and share links
- **Read:** `architecture/security.md` (Origins, Share links). Reference: eval-share.
- **Build:** Port eval-share into `apps/share` with its tests; migration: `reports`, `report_media`, `share_links`,
  `share_open`, `share_media_ok`, console functions for publish, link create, link revoke; console Reports: upload an
  HTML report, create links, see opens, revoke; the `sandbox` CSP directive.
- **Done when:** The ported route tests pass; a test proves a report script cannot read storage of the share origin;
  the existing hubx report opens and plays media under `sandbox` (decision D-008's open point); unknown, expired and
  revoked links are indistinguishable.
- **As built (D-036):** `packages/db/migrations/0009_reports.sql` and `packages/db/src/reports.ts`; `core/src/reports.ts`
  (`reportMediaKeys`, `reportSlug`, `sealBinding`, `linkState`, limits) and `core/src/node/scripts.ts`
  (`inlineScriptHashes`); `apps/share/lib/{csp,pages,share,deps,log}.ts` and the two routes under `app/r/[token]`;
  `apps/web/lib/reportRoutes.ts` with `POST /api/reports` and `POST /api/reports/[id]/links`;
  `apps/web/components/reports/*` and `/c/[org]/reports`. The "plays media" part waits on the real bucket (H-17).

### P1A-13 Frozen result snapshot (stretch)
- **Depends on:** P1A-11, P1A-12.
- **Build:** Freeze a results view into a `snapshot` report rendered by `apps/share`; share it by link.
- **Done when:** A frozen report does not change when new responses arrive.
- **As built (D-037):** `core/src/insights/snapshot.ts` (`ResultsSnapshot`, `snapshotQuestion`, `parseSnapshot`,
  `isShareableView`) and `core/src/insights/summary.ts` (moved from the web app); `0010_snapshots.sql`;
  `apps/web/lib/snapshotRoute.ts` with `POST /api/studies/[id]/snapshot` and `components/results/FreezeDialog.tsx`;
  `apps/share/lib/snapshot.ts`, drawn from `/r/[token]` for a report of kind `snapshot`.

### P1A-14 Migrate old reviews and cut over
- **Depends on:** P1A-11.
- **Read:** `engineering/porting.md` (Data mapping, parity checklist).
- **Build:** `tools/migrate-review-desk`: old reviews, groups, picks and failure judgments become studies and
  responses; a count report; a cutover checklist.
- **Done when:** Counts equal the old system's; the whole parity checklist is ticked; hubx's team has used the new
  system for one real study.
- **Human:** Provide the exports; decide the cutover day; H-01 must be done if the target is outside hubx accounts.
- **As built (D-038):** `tools/migrate-review-desk` (`plan`, `apply`), `0011_migration.sql` (`ops_migrate_study`,
  `ops_migrate_counts`), `docs/engineering/cutover.md`; `parseCsv` and `parseInstant` moved to `core/src/csv.ts`. The
  real run and the team's first real study are H-18.

### P1A-15 Phase 1a review
- **Done when:** Exit criteria in `roadmap.md` are demonstrated; documents are current; the security checklist was
  rerun on everything added in this phase.

### P1A-16 Files from several buckets in one dataset
- **Depends on:** P0-09, P1A-08.
- **Why:** hubx keeps outputs in several buckets and clouds; an A/B study may compare a variant in one with a variant in
  another (D-040).
- **Build:** a manifest path may be a full address (`s3://bucket/key`, `gs://bucket/key`) resolved to one of the
  organization's connections; every file part keeps its own connection; media is signed with the part's connection
  (the desk names it as `source`); a study whose variants come from different sources is warned about, as a reviewer
  could tell the sides apart by the link.
- **Done when:** a dataset imports files from two connections; a pair study over them shows each side from its own
  bucket, also when both keys are the same; the study editor warns about the different sources; a path no connection
  covers is a problem on its line.
- **As built:** `parseStoragePath` and `mediaPath(…, source)` in core; migration `0012_part_sources.sql`
  (`item_parts.connection_id`, `private.storage_address`, `private.part_source`, problem code `no_source`, `source` in
  every part the console and the desk receive, `desk_media_grant(task, key, source)`, warning `mixed_sources`, a
  connection any file is in keeps its bucket and folder); the media routes take `source`; the item list, results and
  preview read each file under its own connection. `gs://` addresses parse now and resolve once GCS connections exist.

### P1A-17 Google Cloud Storage connections
- **Depends on:** P1A-16.
- **Read:** `architecture/bucket-access.md` ("Other clouds").
- **Build:** a GCS connection (bucket, folder) next to S3: a credential source without a key file (a service account
  impersonated from the operator's login on a laptop, workload identity federation from Vercel in production), V4
  signed links, the connection check, the console form and the customer's setup command.
- **Done when:** a GCS bucket is checked, previewed and imported from on a laptop, and a dataset mixes GCS and S3 files.
- **Human:** a GCP project and service account of ours; permission to impersonate it; for production, the workload
  identity pool for Vercel (H-19, H-20).
- **As built:** D-041. Migration `0013_gcs_connections.sql` (`provider` `gcs`, Google's bucket names, no
  region or role, `provider` in every connection a signer is given, the check's `ownership` step, a connection stays in
  its cloud); `packages/connectors` `gcsAccess.ts` (gcloud login or workload identity federation, the reader's token,
  `signBlob`), `gcsStorage.ts` (V4 signed links, listing, metadata, capped reads, the marker file), `gcsSourceFromEnv.ts`,
  `connectorFromEnv.ts`; core's provider-aware rules, `connectionChecks`, `ownershipMarkerKey`, `folderAddress` and
  Google's setup commands; the console's cloud choice, steps and setup; both apps' CSP name `storage.googleapis.com`.
  Open: a real bucket (H-19); production federation (H-20).

---

## Phase 1b: the reviewer side (D-046)

Built before the company by the user's decision of 2026-11-24 (D-046): reviewer accounts, consent, panels, earnings,
segments in results, and answering through a public link without an account. Everything runs on the local stack; the
hosted project keeps `reviewer_signup` and `public_tests` closed until the company and the lawyer's texts exist (D-046,
"Not live until"). Each task ends as the Phase 1a tasks do: a migration of its own, tests at every layer it touches, the
browser check at desktop and phone width, the documents, `status.md`.

Order: `P1B-01` -> `P1B-02` -> `P1B-03` -> `P1B-05` -> `P1B-11` -> `P1B-12` -> `P1B-04` -> `P1B-13` -> `P1B-09`. They
share `private.desk_study`, `console_insight` and the schema test, so they run one after another.

### P1B-01 Reviewer accounts and the reviewer frame
- **Read:** D-046, D-022, `product/surfaces.md`, `architecture/security.md` ("Sign-in").
- **Build:** migration `0020_reviewers.sql`: `hakemli_settings` (key, value) with `ops_setting_set` for the service
  role; the sign-up gate admits `raw_user_meta_data.door = 'reviewer'` while `reviewer_signup` is open and an anonymous
  session while `public_tests` is open; `reviewer_whoami()`. The web app: `/r/giris` (the code sign-in with the reviewer
  door), `/auth/complete` and `/` send a person with an organization to the console and anyone else to `/r`; the
  reviewer frame (phone first: Görevler, Kazanç, Profil at the bottom; pills on a desktop; its own sign-out); a
  company/reviewer switch in the account menu for a person who is both. `scripts/local.ts` opens both switches.
- **Done when:** a new address opens an account at `/r/giris` and lands in the reviewer frame; the same address is
  refused at `/r/giris` while the switch is closed and at `/login` always (no invitation); a member still lands in the
  console; the gate's four cases are tested in SQL.

### P1B-02 Profile, privacy notice, consent
- **Read:** `architecture/security.md` ("Personal data"), `plan/open-questions.md` ("Lawyer").
- **Build:** core `reviewer/` (the profile schema: birth year with the 18-year rule, gender, province of 81, education,
  occupation; `ageBand(birthYear, at)`; consent kinds `terms`, `privacy`, `demographics` and their current version).
  Migration `0021_profiles.sql`: `reviewer_profiles` and `consents` (a person's own rows only), `reviewer_profile`,
  `reviewer_profile_save`, `reviewer_consent_accept`, `reviewer_consent_withdraw`, `private.reviewer_ready(user)`.
  The web app: `/r/basla` (profile and consents, the texts marked as drafts) and `/r/profil` (edit, consents given,
  withdraw).
- **Done when:** a person cannot be ready without a full profile and the current version of each consent; withdrawing
  one makes them not ready; another person and an anonymous session read nothing of it.

### P1B-03 Panels and the `panel` audience
- **Build:** migration `0022_panels.sql`: `panels` (an organization's, `join_mode` `code` or `request`),
  `panel_members` (a code like `R-7Q3K` per person and panel; `active`, `requested`, `removed`), `panel_invites` (only
  the code's hash and prefix; uses, expiry, revoke); `console_panel_*` for editors (members by code, never by address);
  `reviewer_panel_join(code)`, `reviewer_tasks()` (open panel studies with tasks left, minutes and reward);
  `ops_panel_member_approve` until the staff screens exist; the audience `{kind: panel, panel: <slug>}` in the spec (core
  and SQL) and `desk_study`'s panel branch (an active, ready member). The web app: `/c/[org]/panel`, `/r/katil/[code]`,
  the task list on `/r`, the desk's way back to `/r` for a reviewer, the editor's audience choice.
- **Done when:** a reviewer joins with a code, sees a published panel study in their list and answers it on the desk;
  a non-member, a removed member, a member who is not ready, and a member of another organization's panel are refused
  by every `desk_*` function.

### P1B-05 Earnings and reward
- **Read:** `product/money.md`.
- **Build:** core `rewardPerTask` (kuruş, rounded up, from the form's estimate at the hypothesis rate); the spec's
  `reward` for a panel study, checked and frozen. Migration `0023_earnings.sql`: `earnings` (one per response; amount in
  kuruş and currency; `pending`, `payable`, `paid`, `void`; `payable_at` seven days on; `void_reason`; `payout_id` for
  later), written by `desk_submit` for a panel study and voided by `desk_undo`; `private.earnings_mature()`;
  `reviewer_earnings()`; `console_study_spend(study)`. The web app: `/r/kazanc` and the reward on each task card; spend
  on the study's overview.
- **Done when:** an answer to a panel study earns its frozen reward once; undo voids it and a new answer brings it
  back; seven days later (time moved in the test) it is payable unless a quality flag is open; an internal or anonymous
  answer earns nothing.

### P1B-11 Demographic segments in results
- **Read:** `product/insights.md`, D-037.
- **Build:** migration `0024_segments.sql`: `response_segments` (written with the answer: participant kind and bands;
  no client reads it); `console_insight` dimensions `segment:age`, `segment:gender`, `segment:city`,
  `segment:education`, `segment:occupation`, `segment:participant`, and a `participant` filter; a group of fewer than
  five people is suppressed whenever a segment is a dimension or a filter; the `reviewer` dimension is refused for panel
  and public studies. Core: the dimensions, the snapshot rule. The web app: the breakdown chips and the participant
  filter on the results page; the frozen page carries segments.
- **Done when:** a breakdown by age or gender shows only groups of five people or more, in SQL and on the page; a
  segment filter cannot single out fewer than five; the frozen report holds no group below five.

### P1B-12 Public link and answering without an account
- **Read:** `product/quality-and-abuse.md` ("Anonymous public tests").
- **Build:** migration `0025_public_tests.sql`: the audience `{kind: link}`; `study_links` (a token's hash and prefix,
  revoke, a cap of tasks per person); `link_visitors` (study, person, the optional age range and gender);
  `desk_link_open(token)`, `desk_link_traits(...)`; `desk_study`'s link branch; `console_link_create`,
  `console_link_revoke`. Supabase: anonymous sign-in on. The web app: `/t/[token]` (what the study is, the time it takes,
  "start without an account" or "sign in", 18 and over), Turnstile, the optional traits, the desk, an end that offers to
  keep the answers by attaching an e-mail; limits per address; the editor's "Bağlantı" audience and the link on the
  study's overview.
- **Done when:** a visitor without an account answers through the link and appears under "Hesapsız" in the results;
  their answers never earn; a revoked link and a wrong token give the same answer; the cap holds.

### P1B-04 Quality v1 and the staff screens
- **Read:** `product/quality-and-abuse.md`.
- **Build:** migration `0026_quality.sql`: `quality_events` (`too_fast`, `same_side`; `open`, `confirmed`,
  `dismissed`), raised in `desk_submit`; an open or confirmed flag stops an earning from maturing, a confirmed one voids
  it; `staff` (added by the service role) and `staff_*` functions for the quality queue and panel requests, every
  decision audited. The web app: `/ops` for staff (desktop, Turkish): "Kalite" and "Panel başvuruları".
- **Done when:** a too-fast answer and a same-side run raise flags; a staff decision voids or clears; a person who is
  not staff reaches nothing under `/ops`.

### P1B-13 Gold tasks and consistency repeats
- **Build:** items marked as gold with their expected answer join a study's tasks at publish; a share of pairs is
  repeated in the opposite order; a wrong gold or an inconsistent repeat flags the answer.

### P1B-09 Price estimate and budget cap
- **Build:** the editor shows, for a panel study, the reward per task, the net reward, the service fee (with the floor)
  and the price (`product/money.md`); `budget_cap` in the spec stops `desk_queue` from issuing tasks that would pass it.

### Still waiting on the company and the advisers

| Task | Title | Waits on |
|---|---|---|
| P1B-06 | Cash payout batch | The accountant (withholding, the expense note), H-10, H-13 |
| P1B-07 | Reviewer home | Built inside `P1B-01`, `P1B-03` and `P1B-05` |
| P1B-08 | Ops screens | The part for quality and panel requests is `P1B-04`; balances and payout batches wait with `P1B-06` |
| P1B-10 | Pilot metrics page | The first paid study |

## Phase 2: what needs no company (D-042)

Built before Phase 1b by the user's decision. Each task ends as the Phase 1a tasks do: tests at every layer the change
touches, the browser check, the documents, `status.md`. Order: `P2-01` -> `P2-02` -> `P2-03` -> `P2-04`; `P2-05` after
`P2-03`; `P2-06` and `P2-07` any time; `P2-08` after `P2-07`'s decision on how an agent signs in (D-044: a key).

### P2-01 The `slider` answer type and preset
- **Read:** `product/forms.md` ("Answer types", "Keyboard"), `product/insights.md` ("Measures").
- **Build:** a 0-100 answer in core (schema, answers, keymap: the arrows move the focused slider by 1, with Shift by 10,
  Enter goes on), the database's form and answer checks, the desk's control, the `slider` preset in the editor, and its
  results (mean, median, histogram).
- **Done when:** a `slider` study is built, previewed, answered by keyboard and by pointer, and its results show.

### P2-02 The `set` layout and `best_of_n`
- **Build:** a task of N items of one case (3 to 8): the planner in core and in the database, the order drawn per
  reviewer and recorded, the desk's grid with every media key working, slot keys beyond `a` and `b`, the `best_of_n`
  preset (one choice among the items) and its results (wins per variant).
- **Done when:** a study over a case's N variants is answered on the desk, and no variant can be told from its place.
- **As built (D-043):** the form carries `size` (3 to 8) and the study `pairing.compare` with as many variants; core
  (`planTasks`, `validateSpec`, `presetForm('best_of_n', { size })`, the keymap, `suggestedSet`) and migration
  `0015_set_layout.sql` (`private.study_tasks`, `private.set_pairing_mismatch`, `private.shown_order`, slots 0 to 7,
  `presented` as shuffled slot letters, answers by slot letter, the share per picked variant). The desk draws 3 to 8
  items in a grid, each with its number; a digit picks the item at that place, `X` goes through the items, every media
  key acts on all of them. The editor picks the three largest variants and adds or removes one at a time.

### P2-03 `rank` and `best_worst`
- **Depends on:** P2-02.
- **Build:** the two answer types (press the items' numbers in order; first number best, second worst), the `ranking` and
  `best_worst` (sets of 4) presets, and their results: mean rank with pairwise wins, and the best-worst score.
- **As built:** both are a set's questions with no options; the answer is slots in order (`rank`: all of them, the best
  first; `best_worst`: the best, then the worst). Core: `forms/schema.ts`, `answers.ts`, `keymap.ts` (action `pick`),
  the two presets (3 to 8 items, 4 by default: a best-worst of 3 is allowed and is a whole ranking), `stats/items.ts`,
  measures `rank` and `best_worst`. Migration `0016_rank_best_worst.sql`: the form and answer checks, a row per named
  item, the two measures and a ranking's duels as `win_rate`. The desk names items one press after another and says on
  each what it was named (since `P2-16` the last press no longer sends: "Tamam" or `Enter` does, D-049; `Enter` on a half-named required one shows `missing`); the results card is a table per variant, and so is the frozen page.

### P2-04 `multi_ref`
- **Depends on:** P2-01, P2-02.
- **Build:** a set with a pinned reference and a slider per item, the reference hidden among the items (MUSHRA); its
  results per variant against the hidden reference.
- **As built:** a new answer type, `multi_slider` (a set's only; 0 to 100 for every slot), and the `multi_ref` preset
  (a reference role, 3 to 8 items). The hidden reference is a compared variant the spec names
  (`pairing.hidden_reference`): the dataset carries the reference as a variant of its own, so no item is made up and
  the planner, the drawn order and the slots stay as they are. Core: `forms/schema.ts`, `answers.ts`, `keymap.ts`
  (action `item`), `studies/spec.ts`, `studies/validate.ts`, measure `scores`, `scoreLines`. Migration
  `0017_multi_ref.sql`: the form, spec and answer checks, a row per scored item, measure `scores` with the gaps to the
  hidden reference. The desk scores one item at a time (digit, arrows, Enter); the results card and the frozen page are
  a table per variant with the gap to the reference and how often the reference got 90 or more.

### P2-05 Phase 2 insights
- **As built:** see `product/insights.md`, "Phase 2" ("As built"). Core: `stats/difference.ts` (Newcombe, Welch),
  `stats/agreement.ts` (Krippendorff's alpha), `insights/leads.ts`, `insights/variants.ts`, the honesty labels in
  `insights/summary.ts`. Migration `0018_insights.sql`: measures `agreement` and `cooccurrence`. The console: the
  section of differences that stand out, the agreement line, the labels picked together, the labels for too few answers
  and for a lead within chance, and the dataset's "Variants" tab; the frozen page carries all but the leads.
- **Read:** `product/insights.md` ("Phase 2").
- **Build:** breakdowns that differ most rise to the top (with enough responses); agreement between reviewers; "not
  enough data" and "difference is not significant" said in words; label co-occurrence for `multi`; a per-variant view
  across studies of one dataset. The reviewer-segment breakdown waits for reviewer profiles (below).

### P2-06 Phone-first desk
- **Build:** the desk at phone width as the first layout: thumb-reach answers, swipe between the items of a pair or set,
  no key needed for anything; the console stays desktop first.
- **Done when:** every preset is answered on a phone-sized screen without a keyboard and without a page scroll.
- **As built:** see `product/forms.md`, rule 7 and "On a phone". The stage (`MediaStage`) shows a pair or a set in
  turn below `sm` (a horizontal scroll that snaps, each item 85 % wide), keeps a reference to a quarter of the height and
  the inputs to a short strip; the desk keeps its answers to 45 % of the screen's height with their own scroll that
  follows the focus, skips a swipe's answer where items slide (`PHONE`), and on a coarse pointer drops the key caps
  that answer, the help and the small undo and send. The forms gallery (`/dev/forms`) now shows the set presets with
  real sets of four.

### P2-07 Organization keys
- **Build:** a key an owner makes for the organization, shown once and stored hashed, acting as a member with a role
  (editor or viewer), with budgets and the audit log; revocable. One decision first: the key's shape and where it is
  checked (D-044, to propose).
- **Done when:** a call with a key can do what that role can and nothing else, in another organization nothing at all.
- **As built:** D-044, `architecture/security.md` ("Organization keys"). Migration `0019_org_keys.sql`: `org_keys` and
  `org_key_days`; `is_member` and `has_role` count a live key as a member with its role; `console_key_create`,
  `console_keys`, `console_key_revoke`; `api_open`, `api_functions`, `api_call`. `@hakemli/db` has `listKeys`,
  `createKey`, `revokeKey`, `openKey` and `keyClient`, which runs every typed wrapper through a key. The web app answers
  `POST /api/v1/rpc/:fn` and `GET /api/v1/whoami` with a bearer key and no session (`lib/apiRoute.ts`), and Settings
  has an API keys page for owners and admins.

### P2-08 CLI and agent skill
- **Depends on:** P2-07.
- **Build:** `hakemli` on the command line (connections, datasets, import a manifest, validate, save and publish a study
  spec, read results as JSON), a helper that copies files to neutral names inside the customer's own bucket for blind
  studies, and an agent skill that drives the same commands. The MCP server stays in Phase 3 unless the user moves it.
- **As built:** `engineering/cli.md`. `tools/cli`: `hakemli` over the key API with `@hakemli/db`'s typed wrappers
  (connections, datasets, fields, imports of a local manifest, the spec checked by core then the database, save,
  publish, status, results as JSON with no reviewer in them), `hakemli blind` (a renamed manifest, the copy commands
  for the customer's own credentials, the map they keep), and the agent skill `tools/cli/skill/hakemli/SKILL.md`.

### Desk UX pass (P2-09 to P2-12, D-048)

Added by the user on 2026-11-26. The goal is to fix what is weak on today's desk, not to copy a reference; the pairwise
arena reference (`Pairwise AI Image Arena UI UX Reference.md` at the repository root) is a source of ideas only.
Presentation and interaction only: no migration, no route, no change to how or when an answer is accepted. The four
tasks run one after another (they share `packages/forms`). Display preferences live in the browser (`localStorage`,
every read and write guarded, defaults when it is missing); nothing goes to the server. Deferred, to be discussed with
the team: the three-up layout (reference between A and B), video A/B tabs, rubric chips with a category.

Each task: new words are `DeskLabels` fields with entries in `apps/web/messages/tr.json` and `en.json` and the test
labels; `product/forms.md` is updated where a rule or a key changes; checked on `/dev/forms` and `/dev/desk` at desktop
(also 1366 by 768: answers reachable without scrolling) and at 375 by 812, keyboard only and touch only.

### P2-09 Desk layout: prompt on top, countdown, confirmation
- **Read:** `product/forms.md` (simplicity rules, keyboard), `design/direction.md`, `packages/forms/AGENTS.md`.
- **Build:**
  - The inputs and the fields move from the right column (and the header) into a full-width strip above the stage.
    A long text input is never cut: the strip has a maximum height (about six lines) and scrolls inside, with a fade
    showing there is more. Fields are shown as small chips under it at every width (today they vanish below `@3xl`).
    An image input is a thumbnail in the strip; a click or `I` opens the existing full view. On a phone the strip keeps
    a smaller maximum height and still scrolls inside; the page never scrolls.
  - While answers are locked (`minViewMs`), each answer target shows the seconds left in place of its key cap; when the
    lock ends a polite live region says so once. The flash on a key pressed during the lock stays.
  - After a submission, a short confirmation in the header names what was chosen and offers undo ("A seçildi · U geri
    al"), a button on touch. It never names a variant.
  - The playback-rate badge moves from the window's corner to the stage's corner (it covered undo and send). A button
    clicked with the pointer gives up focus, so `Space` does not press it again.
- **As built:** `MediaStage` takes `fields` and draws one `InputsStrip` above the items (a box of about six lines, four on
  a phone, scrolling inside with a fade while there is more; text whole, an image as a thumbnail, "Dosyayı aç" and `I`
  open the full view; the fields as chips). The Desk header holds a `Confirmation` (the chosen option's label as it stood
  where it was shown, undo as `U` or a button, gone after 2.5 s or on the next answer). `secondsLeft` and `chosenLabel`
  are in `state.ts`; the answer targets show `labels.seconds(n)` instead of their key caps while locked, and a polite
  region says `labels.unlocked` once. The rate badge is `absolute` in the stage; a pointer-clicked button blurs.
- **Done when:** a long prompt is fully readable by scrolling inside its strip on desktop and phone with no page
  scroll; fields show at 375 px; the countdown and the confirmation are seen in the browser; tests in `forms` cover the
  new markup (countdown text, confirmation, strip).

### P2-10 Choose by clicking the item
- **Depends on:** P2-09.
- **Read:** as P2-09, plus `state.ts` and `state.test.ts`.
- **Build:**
  - In a pair with a choice between the items (`a`, `b`) and in a set with a choice of one item (`best_of_n`), the
    item's card is a target: hovering outlines it, and a bar at the card's foot shows its key and "Bunu seç"
    (the countdown while locked). A click answers at once and, when it is the only required question, submits and goes
    on, as its key does (D-048). Undo (`U`, the confirmation) takes it back.
  - Images: the whole card is the target. Video, audio and text: the foot bar only (their own controls, seeking and
    text selection need the clicks). On a phone (items shown in turn): the foot bar only, at least 44 px.
  - In a ranking or a best-worst a click on the card names that item next, as its digit does; in a score per item it
    moves to that item.
  - `tie` and `both_bad` stay in the answer panel under the stage.
  - The rule is a new event in `deskStep` ("the item at this place was clicked") that decides which question it
    answers (the focused one if it is about the items, else the first that is), with tests in `state.test.ts`. A click
    no longer zooms an image (P2-11 brings the magnifier); until then `Z` still zooms.
- **As built:** `deskStep` has `{ kind: 'clickItem', place }` (`pick` was already a ranking's digit): `itemTarget` picks
  the question (the focused one if it is about the items, else the first), `takesPlace` checks the place, and the click
  runs the same case as that item's key (`answer`, `pick`, `item`), the view lock included (a locked click flashes, even
  for a score per item). `Desk` gives `MediaStage` `onPick` and a `foot` per place (`StageFoot`: key cap, "Bunu seç"
  from `labels.pick`, a name from `labels.pickItem`, the countdown while locked); the card is a `Frame` with a foot
  `<button data-foot>` (44 px on a phone and touch) and, for an image, a clickable picture on a stage at least
  `PHONE_WIDTH` wide and not coarse. `ImageView` no longer zooms on click. The pair's A/B buttons in the panel stay.
- **Done when:** every pair and set preset on `/dev/forms` is answered by clicking items, with the stored slot right
  when the pair is flipped and in a shuffled set; keyboard behaviour unchanged.

### P2-11 Magnifier and remembered display settings
- **Depends on:** P2-10.
- **Build:**
  - The magnifier replaces click zoom. `Z` or a "Büyüteç" toggle on a small stage toolbar (shown only when an image is
    on the stage) turns it on. A lens follows the pointer over any image (the items and the reference), a rectangle
    marks the sampled region, and the same rectangle is drawn on the other images so the same spot can be compared. The
    wheel changes zoom and Shift+wheel the lens size, only while the pointer is over an image; a small hint says so. The
    lens stays inside the viewport and never takes pointer events. It samples the same `<img>` source (no new fetch).
  - On a touch screen the magnifier is off; an expand button on the card opens the image full screen.
  - The magnifier's state, zoom and lens size are remembered in `localStorage` (one small module in `packages/forms`,
    guarded, with defaults; pure parsing tested).
- **As built:** `media/magnifier.ts` (pure: `fitRect` for `object-contain`, `lensGeometry`, `placeLens`) and
  `media/prefs.ts` (one `localStorage` key `hakemli.desk.display`; `parsePrefs`, `mergePrefs` keeping unknown keys for
  `P2-12`, clamps, wheel steps; every access guarded). `MediaStage` holds the prefs and the `Probe` (what the pointer is
  over); `ImageView` reports the pointer in the picture's own coordinates and draws the rectangle; `LensPanel` is a
  `pointer-events-none` fixed block with a second `<img>` on the same `src`, the place's name and the hint. The wheel
  listener is on the stage, non-passive, and only acts with the magnifier on and the pointer over an image. Touch: no
  toggle, no `Z`, an expand button on each image card opens the input viewer's dialog. In-place zoom is gone, also for
  video. New labels `magnifier`, `magnifierHint`, `expand`.
- **Done when:** lens, zoom and size work and survive a reload; the page still scrolls elsewhere; works with storage
  blocked.

### P2-12 Before/after slider for edits
- **Depends on:** P2-11.
- **Build:**
  - When a task has an image reference and image items, a "Önce/Sonra" toggle (on by default, remembered) turns each
    item card into a wipe: the reference on the left of a divider, the item on the right, in one box with the same fit.
    The divider starts at 50 %, follows the pointer or finger while dragging (vertical page gestures still work), and
    the dividers of all cards move together. While it is on, the reference card is not shown separately; its thumbnail
    stays in the strip. The magnifier works over it.
  - The handle has an accessible name and, while focused, takes `←` and `→` (they must not answer): a new typing-like
    context in `keyToAction` (`@hakemli/core`) with a test. Moving it never answers and never restarts the lock.
- **As built:** `media/wipe.ts` (pure: `clampWipe`, `stepWipe`, `wipeFromPointer`), `WipeView` in `views.tsx` (the item
  under, the reference above it clipped at the divider, both `object-contain` in one box; captions `Önce`/`Sonra`; a
  `role="slider"` handle with `data-wipe-handle` that alone takes pointer capture, `touch-action: pan-y`, stops click and
  pointerdown propagation, and moves with `←` `→` (`Shift` bigger, `Home` `End`)). `MediaStage` holds the divider (reset
  with the task), the toggle (`prefs.beforeAfter`, on by default, shown only with an image reference and image items) next
  to "Büyüteç", and, while on, drops the reference card and appends the reference to the strip's inputs (smallest change:
  no new data flow). The magnifier samples the picture under the pointer by side of the divider; its rectangle uses the
  item's fit. Core: `KeyContext.handle`; `Desk` sets it when the focus is on `[data-wipe-handle]`. New labels
  `beforeAfter`, `before`, `after`, `wipeHandle`.
- **Done when:** on `ref_rating` and `ref_closer` with images the wipe works by mouse, touch and keyboard, arrows on a
  focused handle never answer, and the toggle survives a reload.

### Desk UX pass, second round (P2-13 to P2-16, D-049)

Added by the user on 2026-11-26 after looking at P2-09 to P2-12. Same rules as the first round (presentation and
interaction, one after another in `packages/forms`); P2-13 also fixes one data bug in the desk's rules.

### P2-13 Graded pair mirrored, lock bar, magnifier default, classify words
- **Build:**
  - **Bug:** in a pair shown the other way round, a scale whose ends name the items (`ab_graded`: 1 is "A much
    better", the left item) is stored as pressed, so it is credited to the wrong item. `deskStep` stores
    `min + max - value` when the pair is flipped, for a scale in a pair layout; tested with a flipped and an unflipped
    pair. Check whether results or SQL already mirror it (they should not do it twice) and say so.
  - The lock bar fills at an even pace from 0 for each task (a CSS animation keyed by the task, linear over `minViewMs`,
    no width transition); it is not shown on a task already seen; reduced motion shows it static.
  - The magnifier is on by default (when no setting is stored) on every form with an image; video gets no zoom.
  - `classify`'s default options become "Kullanılabilir" / "Düzeltilmeli" / "Kullanılamaz" (en: "Usable" / "Needs
    fixing" / "Unusable"), question "Bu çıktı hangi sınıfa giriyor?" ("Which class is this output in?").
  - `multi_ref` on `/dev/forms` crashed in `WipeView` (`reference.src` of undefined, `views.tsx`). Reproduce it (on
    first render, after switching forms, after a task change) and fix it with a test; if it cannot be reproduced on the
    current tree, say so and harden the guard.

- **As built:** `mirrorScale` in `state.ts`: `deskStep`'s `score` stores `min + max - value` for a scale when the form's layout is `pair` and the pair is shown `ba` (`context.order`, else `flipped`); `Scale` in `questions.tsx` lights the mirrored cell back, so what is pressed is what is shown (resume and undo show stored answers the same way). `chosenLabel` names only choices, so a scale's confirmation is the plain "sent" (`labels.sent`) and needed no change. Nothing in `packages/db`, `apps/web` or `apps/share` mirrors by `presented` (only `0026_quality` reads it, for side bias on choices; insights `mean` and `distribution` take the stored value), so there is no double mirror; no migration. The lock bar is `@keyframes lock-fill` in `packages/ui/src/theme.css` plus an inline `animation` of `minViewMs` on a `div` keyed by task index and `shownAt`, drawn only while locked; reduced motion drops the animation (the global rule) and leaves it full. `DEFAULT_PREFS.magnifier` is `true` (a non-boolean stored value falls back to it); video unchanged. `classify`: question "Bu çıktı hangi sınıfa giriyor?", options `usable`/`fix`/`unusable` with tones good, neutral, bad; question key `pick` kept; the old `yes`/`maybe`/`no` keys were only defaults (the Review Desk migration and tests pass their own options). `multi_ref`: not reproduced (static renders of every set size and the stage keyed by task are fine, hot reload of `P2-12`'s changed `WipeView` props is the likely cause); `WipeView` is now a wrapper that shows an `ImageView` when `reference` is missing, over an inner `Wipe`, with tests. Later the same day: while the wipe shows, the magnifier follows its own remembered setting `magnifierWipe` (off by default), `magnifier` (on) otherwise.

### P2-14 One look for the answers
- **Depends on:** P2-13.
- **Build:**
  - Choice buttons take their content's width (about 9 to 14 rem), 48 px high, the group centred; the label on the
    left, the key cap at the right end, muted; tone shown by the small triangle of `design/direction.md`.
  - A scale is one joined segmented bar (shared borders, rounded ends, at most about 28 rem, centred), its end words
    under the ends.
  - `ab_graded` (a scale in a pair whose ends name the items): seven rounded squares, larger at the ends and smaller to
    the middle, "A" on the left and "B" on the right, the middle one meaning equal; key digits small under them on
    desktop; 44 px targets on touch.
  - In a pair, the card's foot bar is the one place to choose A or B: it becomes the radio (role, checked state, the
    chosen card outlined in the marker and saying so); the duplicate A/B buttons leave the answer panel, where `tie`
    and `both_bad` stay as smaller secondary buttons.
  - Several questions (rubric, checklist): a centred wrapping flow of two columns, so an odd last question sits centred
    under the others.

- **As built:** `Choice` in `questions.tsx` (flex-wrap, centred, `min-h-12 min-w-36 max-w-56`, label left, muted key cap right, `ToneMark` triangle), `Scale` (joined bar `max-w-md`; with the new `pair` prop, seven squares of 40 to 24 px inside 44 px buttons, "A"/"B" from `labels.media`, new label `equal`, digits `pointer-coarse:hidden`; ends named by `minLabel`/`maxLabel`). `Desk` gives the foot of a choice target `chosen`/`selected` (new label `selected`); `MediaStage` makes those bars `role="radio"` inside a `role="radiogroup"` on the cards' container, named by the question (`footLabel`), its figures `role="none"`; the chosen card has the marker border and bar. `QuestionView` gets `footed` (item options left out of the panel, the rest `aria-pressed` secondary buttons in a `group`) and `pair`. Several questions: centred `flex-wrap`, each `@5xl:basis-[calc(50%-0.25rem)]` when more than two. Changed test: `questions.test.tsx` "marks what was chosen..." matched the label's old class (`text-center`), now `text-left leading-tight`; nothing loosened.

- **Later (2026-11-26):** with more than one question that chooses between the items (`ab_criteria`) each is a row of its own, A, "Eşit", B (`criteriaOptions`), and the cards choose nothing: `cardsChoose` and `criteriaRows` in `state.ts` (`itemTarget` skips such choices, so no foot bar and no `onPick`); with one, as above.

### P2-15 Slider you can type into
- **Depends on:** P2-14.
- **Build:** next to a slider, a number field (typed value, clamped to the range, `Enter` goes on as today) and `−` / `+`
  buttons that move it by 1 (Shift-click by 10). The same on each row of a score per item. Typing a number does not
  answer anything else (the field is a typing context).

- **As built:** `Stepper` in `questions.tsx`, shared by `Slider` and each row of `Scores`: `−` before the range, `+` after it, then the number field and the key caps (the buttons frame the range, so the value reads at the end like the old number did, which the field replaces). The field is `type="text" inputMode="numeric"`, not `type="number"`: no spinner, no wheel changing the answer, no `e` or `.`, and an empty field can mean "no answer yet"; its name is the question's label (a row's, `itemScore`). What is typed stays as typed while focused (5 on the way to 50 must not become the lowest allowed value), is committed on every input through the existing `score` / `scoreItem` events (clamped and rounded by `within`), and `typedScore` (`state.ts`, tested) says what counts: whole digits only. Empty or invalid leaves the answer alone and sets `aria-invalid` with the `border-bad` token (empty is invalid only when there is an answer); blur shows the stored value again. The `−` / `+` buttons send the existing `nudge` (1, Shift 10, first press on an untouched slider places it at the middle, as the key does; a row sends `item` first, as focusing its range does); 36 px, 44 on touch; labels `decrease`, `increase`; the existing click helper drops their focus. `Enter` in the field sends `enter` (the same event the focused slider's `Enter` maps to; the field's own handler, as `Desk` leaves `Enter` in a field to the field); `Esc` blurs the field (`Desk` also keeps `Esc` in a number field from leaving the desk). Digits typed there never reach the desk: the field is not a range, so `inField` counts it as typing. Locked: field and buttons are disabled. The old `<output>` is gone. Tests are rules in `state.test.ts` and markup in `questions.test.tsx`; the field's `Enter` and `Esc` handlers and the focus behaviour are not exercised without a DOM, only in the browser.

### P2-16 Ranking you can see and reorder, with a confirm
- **Depends on:** P2-15.
- **Build:**
  - The targets stay in a horizontal row. Once named, they reorder themselves into the order given (first place on the
    left), the ones not yet named after them, muted. A named target can be dragged sideways to another place (pointer,
    mouse and touch, no new dependency); a focused target moves with `←` `→` while held (a handle-like context in
    `keyToAction`, as P2-12's).
  - A ranking and a best-worst no longer submit on the last press: "Tamam" (and `Enter`) sends (D-049). The cost
    estimate and keys per task count that press.
  - Best-worst keeps its two named ends; the reordering applies to a ranking.

- **As built:** `deskStep`: `pick` only names (focus stays, even on the last press); `Enter` goes through the existing path (submit when last and whole, else on to the next question; half named: as before, focus only); new event `move { question, from, to }` (indexes of the answer list, a ranking only, among the named, locked like an answer, never submits or advances). Core: `keysFor` counts the confirming `Enter` for a ranking (N - 1 + 1) and a best-worst (2 + 1), which count as submitting themselves when last; the keymap is unchanged and the existing `handle` flag is reused (`Desk`'s `onHandle` also matches `[data-rank-target]`), tested with a ranking map. `Named` in `questions.tsx`: one wrapping row, named targets first in the answer's order, the rest muted; pointer events with capture and a 6 px slop (`reorder.ts` `dropAt`, pure and tested, decides the landing place and the indicator line, reading wrapped rows), `touch-action: pan-y`, `←` `→` on a focused named target, focus given back after a move; a best-worst keeps its place order and has no `data-rank-target`. "Tamam" (new label `confirm`, en "Done") with an `Enter` key cap appears once the answer is whole and sends `focus` then `enter`. `namedWord`/`namedMarks` are unchanged: the marks read the answer list, so the stage follows a move. Multi-slider fix (`P2-15`): `Enter` in a row's number field sets a flag and an effect focuses the field of the new `item` (`data-place`); not testable without a DOM. `Enter` (and `Ctrl+Enter`) on a required ranking or best-worst not whole yet sets `problems` for it and keeps the focus (2026-11-26). Tests changed for D-049: the ranking and best-worst cases of `state.test.ts` that expected the last press to send now send on `Enter`, the "moves on to the comment" case stays on the ends until `Enter`, the click cases the same; `questions.test.tsx` expects named targets first; `estimate.test.ts` counts one key more (3, 8, 3, 3, and 5 with a comment).

### Waiting on Phase 1b and the company

| Work | Stands on |
|---|---|
| Phone verification (one number, one account); identity verification (open registration is `P1B-01`, D-046) | Reviewer accounts and consent (`P1B-01`, `P1B-02`); a provider and the lawyer's texts |
| Bank transfer to IBAN; Pluxee balance | Earnings and payout batches (`P1B-05`, `P1B-06`); the accountant's answers; Pluxee sales (H-12) |
| The double-entry ledger | The money rules still open in `open-questions.md` |
| Demographic quotas (segments are `P1B-11`, D-046) | Reviewer profiles (`P1B-02`) |
| Opening public tests and reviewer sign-up on the hosted project (built in `P1B-12`, D-046) | A company named in the notice |

