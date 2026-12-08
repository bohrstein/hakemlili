# Data model

A draft to build from, not a finished schema. The migration that creates a table is the source of truth; when a
migration differs from this document, update the document in the same change.

Conventions for every table unless noted: `id uuid primary key default gen_random_uuid()`, `created_at timestamptz not
null default now()`, `org_id uuid not null references organizations` on tenant tables, RLS enabled. Timestamps are
`timestamptz`. Money is `bigint` minor units with a `currency` column.

## Phase 0: tenancy

| Table | Key columns | Notes |
|---|---|---|
| `organizations` | `slug` unique, `name` | A tenant |
| `org_members` | `org_id`, `user_id`, `role` in (`owner`,`admin`,`editor`,`viewer`); pk (`org_id`,`user_id`) | `user_id` references `auth.users` |
| `org_invites` | `org_id`, `email`, `role`, `invited_by`, `expires_at` (14 days), `accepted_at`; unique (`org_id`,`email`) | Addressed to an e-mail, lower case. No secret link: signing in proves the address |
| `org_domains` | pk (`org_id`,`domain`) | Anyone signing in with an address on the domain joins as viewer. Set by us, not from the console |
| `audit_log` | `org_id`, `actor_id`, `action`, `target`, `detail jsonb`, `at` | Append-only: a trigger refuses update, delete and truncate even for the owner. No foreign key, so it outlives the organization. Written only by `private.audit` |

## Phase 0: data

| Table | Key columns | Notes |
|---|---|---|
| `connections` | `org_id`, `name` unique per org, `provider` (`s3`, `gcs`), `bucket`, `region`, `prefix` (required), `role_arn`, `external_id`, `last_check jsonb`, `checked_at` | Migration `0003`; `gcs` in `0013` (D-041). The bucket follows its cloud's names; S3 has a region, Google Cloud Storage none; a role is S3's only. A connection stays in its cloud. `external_id` is made by the database (`hk_` and 32 hex digits) and never changes; for Google Cloud Storage it names the marker file. `last_check` keeps only the step names and the reason code of the last check. No secret is stored |
| `datasets` | `connection_id` (composite key with `org_id`, no cascade), `slug` unique per org, `name` | Migration `0004`. The slug is folded from the name (`video-ciktilari`, then `-2`). A connection a dataset uses keeps its bucket, region and prefix and cannot be removed |
| `imports` | `dataset_id`, `label`, `source` (`bucket`, `upload`), `source_ref`, `source_size` (at most 256 MiB), `status` (`running`, `done`, `failed`), `cursor jsonb`, `counts jsonb`, `started_at`, `updated_at`, `finished_at` | `label` is the UI's "parti". `source_ref` is the manifest's key in the bucket or the uploaded file's name. `cursor` is where the next step reads (`bytes`, `lines`, `skipping`). One running import per dataset; one silent for 15 minutes is closed by the next |
| `import_problems` | `import_id`, `line`, `code`, `at` | The first 1,000 problems of an import, by manifest line number and closed code (`packages/core` `PROBLEM_CODES` and `type_mismatch`) |
| `dataset_fields` | pk (`dataset_id`,`key`); `type` (`text`, `number`, `boolean`, `category`, `list`, `date`), `visibility` (`hidden`,`shown`), `confirmed`, `distinct_count`, `is_dimension`, `label` | Inferred at the end of the import that first brings a key, then confirmed by an editor |
| `items` | `dataset_id`, `import_id`, `external_id`, `case_key`, `variant`, `fields jsonb` | Unique (`dataset_id`,`external_id`); index (`dataset_id`,`case_key`); GIN on `fields`. `import_id` is the last import that wrote the item |
| `item_parts` | `item_id`, `slot` (`output`,`input`), `position` (0 to 31), `role`, `modality`, `storage_key`, `connection_id`, `text_content` (at most 20,000 characters), `text_format`, `mime` | Exactly one of `storage_key`, `text_content`; a file has its connection, a text none (migration `0012`, D-040). For a relative manifest path, the dataset's connection and its prefix, a slash and the path; for a full address, the connection that covers it and the address's key. The key to `connections` is checked at commit: a connection a file is in is not removed, and keeps its bucket, region and folder. Replaced whole when the item is imported again |

## Phase 1a: slices, forms, studies

| Table | Key columns | Notes |
|---|---|---|
| `slices` | `dataset_id`, `name` (1 to 80 characters, unique per dataset), `definition jsonb`, `item_count`, `frozen_at`, `created_by` | Migration `0005`. A draft has neither `item_count` nor `frozen_at`; a frozen slice has both and never changes. Removed with its dataset |
| `slice_items` | pk (`slice_id`,`item_id`); `position` (from 1, unique per slice) | Written at freeze, in the selection's order. The key to `items` is checked at commit (`deferrable initially deferred`): one item of a frozen slice cannot be deleted, a whole dataset or organization can |
| `forms` | `preset`, `version`, `definition jsonb`, `definition_hash`; unique (`org_id`,`definition_hash`) | Migration `0006`. The form as core resolved it, complete. Immutable: a change is a new row, the same form saved twice is one row. `definition_hash` is sha256 of the definition as jsonb prints it |
| `studies` | `dataset_id`, `slice_id`, `form_id`, `slug` (unique per organization), `name`, `language`, `status` (`draft`, `published`, `paused`, `closed`), `audience jsonb`, `response_mode`, `responses_per_task`, `grouping jsonb`, `pairing jsonb`, `seed`, `spec jsonb`, `task_count`, `group_count`, `published_at`, `closed_at` | `spec` is the document as authored; the other columns are its values with defaults. `slice_id` is set at save for a named slice, at publish for a definition; the key to the slice includes the dataset. Keys to the slice and the form are checked at commit. After publishing, a trigger refuses any change to what decides the items and the form, and any move outside the lifecycle |
| `tasks` | `study_id`, `seq` (from 1), `layout` (`single`, `pair`, `set` since 0015); unique (`study_id`,`seq`) | Added only while the study is a draft (by publishing); never changed |
| `task_items` | pk (`task_id`,`slot`); `item_id` | `slot` 0 is `a`, 1 is `b`, up to 7 (`h`) in a set (0015). Same rules as `tasks`; the key to `items` is checked at commit |
| `groups` | pk (`study_id`,`number`); `size`, `claimed_by`, `claimed_at` | Added only while the study is a draft; claims arrive with the desk (`P1A-08`) |
| `group_tasks` | pk (`study_id`,`number`,`position`); `task_id` unique | Same rules as `tasks` |
| `assignments` | `study_id`, `task_id`, `user_id`, `presented` (`a`, `ab`, `ba`, or a set's slot letters in the order shown, `cab`), `issued_at`, `status` (`issued`, `answered`), `answered_at` | Migration `0007`. Unique (`task_id`,`user_id`). `presented` is the order the database chose at random when it issued the task (`private.shown_order`; a set's since 0015) |
| `responses` | `study_id`, `task_id`, `user_id`, `assignment_id`, `form_id`, `shared`, `answers jsonb`, `duration_ms`, `client jsonb`, `created_at`, `updated_at` | Unique (`task_id`,`user_id`); in shared mode also unique (`task_id`): one live row per task, whose author is whoever decided last. `answers` as checked and tidied; `client` at most 4 KB, never trusted |
| `response_history` | `study_id`, `task_id`, `response_id`, `user_id`, `answers jsonb` (null for a withdrawal), `at` | Shared mode: every decision and withdrawal, in order. Never changed, except that a key becomes null when its response is withdrawn for good or its author's account is removed |
| `answers` | `study_id`, `task_id`, `response_id`, `question_key`, `item_id`, `value_key`, `value_num`, `value_text` | One row per answered question, one per label of a multi. `item_id`: the task's item in a single layout, the chosen slot's item in a pair or a set, else null. A ranking writes a row per item with its place in `value_num`; a best-worst two rows, `value_key` `best` and `worst` (0016); a score per item a row per item with its score (0017). Index (`study_id`,`question_key`) |

## Phase 1a: reports and sharing

| Table | Key columns | Notes |
|---|---|---|
| `reports` | `study_id` nullable, `kind` (`html`,`snapshot`), `slug`, `title`, `sealed text`, `script_hashes text[]`, `published_at` | `sealed` is the encrypted document |
| `report_media` | pk (`report_id`,`storage_key`); `connection_id` | The only keys a link may load |
| `share_links` | `report_id`, `token_hash` unique, `recipient`, `expires_at`, `revoked_at`, `opens`, `first_opened_at`, `last_opened_at` | Hash only; never the token |

As built (`0009_reports.sql`, D-036): every row has `org_id`; `reports` also keeps `size_bytes` and `published_by` and is
unique per (`org_id`, `slug`); `share_links` keeps `created_by`. Members read the rows, but not `reports.sealed` nor
`share_links.token_hash` (column grants). A connection a report shows media from cannot be removed (the key is checked at
commit).

## Phase 2: organization keys

| Table | Key columns | Notes |
|---|---|---|
| `org_keys` | `org_id`, `name`, `role` (`editor`,`viewer`), `member_id` unique, `hash` unique, `prefix`, `daily_limit`, `created_by`, `created_at`, `last_used_at`, `revoked_at` | The key's sha256 and first characters, never the key. `member_id` is the key's own member, with no row in `auth.users` (D-044) |
| `org_key_days` | pk (`key_id`,`day`); `org_id`, `calls` | Calls per key and UTC day, for the budget |

As built (`0019_org_keys.sql`): owners and admins read both tables; only the functions below write them.

## Phase 1b: the reviewer side (D-046)

Tables of a person, not of an organization, have no `org_id`; the schema test lists each with its reason. As built
(`0020_reviewers.sql`): the sign-up gate also admits an account asking for the reviewer door
(`raw_user_meta_data.door = 'reviewer'`) while `reviewer_signup` is open and an anonymous session while `public_tests` is
open, and runs again when an anonymous session takes an address (only through the reviewer door);
`reviewer_whoami()` gives the caller's confirmed address, whether the session is anonymous (from the account row, not the
token) and whether they belong to an organization; `ops_setting_set(key, value)` is ours. As built (`0021_profiles.sql`):
`reviewer_profiles`, `consents` and `reviewer_requests` (a delete request, for ops once retention rules exist), each read
only by its person; `private.current_consents()` names the current version of each text (core's `CURRENT_CONSENTS`, a
test keeps them equal); `private.reviewer_ready(user)` is an account, a whole profile and a live acceptance of each
current text; `reviewer_profile()`, `reviewer_profile_save(...)` (refused until the consent to the profile is live; an
adult of at most a hundred), `reviewer_consent_accept(kind, version)` (the current version only),
`reviewer_consent_withdraw(kind)` (the consent to the profile deletes the profile with it), `reviewer_request_delete()`;
`reviewer_whoami()` gains `ready`. As built (`0022_panels.sql`, extended `0030`): `panels`, `panel_members` (read only by the person
who is one; the console reads them through `console_panel`, by code) and `panel_invites` (a code's sha256, prefix, and
plaintext code for copy-link; `XXXXX-XXXXX`, 50 bits; plaintext stored from `0030` onward); `studies.audience` is copied from the spec by a trigger and checked
(`private.audience_ok`: internal, or a panel of the study's organization by slug); a panel study is a queue (no groups,
no shared mode), in core and in `study_spec_problem`; `private.desk_study` admits a ready, active member of the study's
panel; `console_panels`, `console_panel_create`, `console_panel`, `console_panel_invite_create`,
`console_panel_invite_revoke`, `console_panel_member_remove` (editors and up change; any member reads; all audited);
`reviewer_panel_join(code)` (one answer for any code that opens nothing), `reviewer_panels()`, `reviewer_tasks()`;
`ops_panel_member_approve` for the service role (our staff decide on `/ops` since `P1B-04`). As built (`0023_earnings.sql`): a panel study's spec carries
`reward` (`per_task_minor`, whole kuruş up to 1,000 TL, `TRY`) and `estimate` (`seconds_per_task`), written by core's
`withPanelTerms` from the form at 3 TL a minute (the console and the command line both save through it); no other study
may carry them. `earnings` is written by a trigger on `responses` (one row per answer to a panel study, pending for seven
days) and goes with an undone answer; `private.earnings_mature(user)` turns due rows payable when they are read;
`reviewer_earnings()`; `reviewer_tasks()` with each study's reward; `console_study_spend(study)` (reward, answers,
spent, planned; no reviewer named). As built (`0024_segments.sql`): `response_segments` is written by a trigger on
`responses` (participant `member`, `reviewer` or `anonymous`; a reviewer's age range at the time of the answer, from
`private.age_band`, core's `ageBand`, and gender, province, education and occupation), backfilled for earlier answers,
read by no client; withdrawing the consent to the profile clears the bands of past answers. `console_insight` takes
`segment:age|gender|city|education|occupation|participant` as dimensions and filters, leaves out every group with fewer
than five people whenever a segment is used, says how many groups it left out (`hidden`), and refuses a breakdown or
filter by reviewer, and names no reviewer in a list, for a study that is not the organization's own. As built
(`0025_public_tests.sql`): the audience `{kind: link}` (a queue, with a frozen estimate and no reward); `study_links`
(a 32-character token, 160 bits, shown once, kept as its sha256 and first six characters; an optional cap of tasks a
person, kept by a trigger on `assignments`); `link_visitors` (who opened a link, with an anonymous visitor's optional
age range and gender, which become their answers' segment); `desk_link_peek(token)` (the one function a visitor without
a session may call besides the share and key functions), `desk_link_open(token)`, `desk_link_traits(...)`,
`console_study_link_create`, `console_study_link_revoke`, `console_study_links`; `desk_study`'s link branch (a visitor,
while a link is live). The sign-up gate also takes the address an anonymous session is confirming (`email_change`),
which is how Auth does it. The audience check of 0022 is added `not valid`, so applying the migrations again over a
database with link studies works. As built (`0026_quality.sql`): `quality_events` is written by a trigger on
`responses` for a panel or link study: `too_fast` below the larger of the form's `minViewMs` and a quarter of the
frozen estimate, as the desk measures time; `same_side` at every twelfth pick of a pair (a tie or "both bad" is no
pick) when eleven or twelve of the person's last twelve were on one side of the screen (from `assignments.presented`).
No client reads a flag. `private.earnings_mature` holds back an earning under an open or confirmed flag. Our staff are
`private.staff` (`ops_staff_add(email)`, service role); `staff_whoami`, `staff_quality_queue`,
`staff_quality_decide(event, confirmed|dismissed)` (confirmed voids the earning with `quality`),
`staff_panel_requests`, `staff_panel_decide(panel, code, approve|reject)`; each decision audited in the organization it
touches. A reviewer
reads only their own rows; a company reads none of them and sees reviewers only as groups of five or more.

| Table | Key columns | Notes | Task |
|---|---|---|---|
| `private.settings` | pk `key`; `value`, `updated_at` | Switches of ours: `reviewer_signup`, `public_tests` (`open` or `closed`, closed unless set). In the private schema: no client reaches it. Set by `ops_setting_set` | `P1B-01` |
| `reviewer_profiles` | pk `user_id`; `birth_year`, `gender`, `city` (plate code), `education`, `occupation`, `created_at`, `updated_at` | Self-declared; the person's own row | `P1B-02` |
| `reviewer_requests` | `user_id`, `kind` (`delete`), `created_at`, `done_at` | What a person asked of us about their data | `P1B-02` |
| `consents` | `user_id`, `kind` (`terms`,`privacy`,`demographics`), `version`, `accepted_at`, `withdrawn_at` | One row per acceptance; a withdrawal is stamped, never deleted | `P1B-02` |
| `panels` | `org_id`, `slug`, `name`, `join_mode` (`code`,`request`), `created_by` | An organization's own panel | `P1B-03` |
| `panel_members` | `org_id`, `panel_id`, `user_id`, `code` (`R-` and four characters, unique per panel), `state` (`requested`,`active`,`removed`), `joined_at` | The company sees the code, never the address | `P1B-03` |
| `panel_invites` | `org_id`, `panel_id`, `hash` unique, `prefix`, `code` nullable plaintext (added `0030`), `max_uses`, `uses`, `expires_at`, `revoked_at` | Hash for join verification; plaintext code for admin copy-link (new rows only; old rows have `code null`) | `P1B-03` |
| `earnings` | `response_id` unique (cascades with the answer), `user_id`, `org_id`, `study_id`, `amount_minor` bigint, `currency`, `state` (`pending`,`payable`,`paid`,`void`), `payable_at`, `void_reason` (`quality`,`study_withdrawn`), `payout_id` | Written by a trigger on `responses` for a panel study; read by the person only; `paid` and `payout_id` wait for payouts | `P1B-05` |
| `response_segments` | pk `response_id`; `org_id`, `study_id`, `participant` (`member`,`reviewer`,`anonymous`), `age`, `gender`, `city`, `education`, `occupation` | Copied when the answer is written; no client reads it | `P1B-11` |
| `study_links` | `org_id`, `study_id`, `hash` unique, `prefix`, `per_person_cap`, `revoked_at` | A public link's sha256 | `P1B-12` |
| `link_visitors` | pk (`study_id`,`user_id`); `org_id`, `age`, `gender`, `opened_at` | Who opened a public link; the optional traits | `P1B-12` |
| `quality_events` | `response_id` (one per kind), `org_id`, `study_id`, `user_id`, `kind` (`too_fast`,`same_side`), `detail`, `state` (`open`,`confirmed`,`dismissed`), `decided_by`, `decided_at` | Raised by a trigger on `responses`, decided by staff; no client reads it | `P1B-04` |
| `private.staff` | pk `user_id`; `added_at` | Hakemli's own people, added by the service role; in the private schema | `P1B-04` |

## Later phases (outline only)

| Phase | Tables |
|---|---|
| 1b (with payouts and billing) | `reviewer_identities` (encrypted), `payout_batches`, `payouts`, `tax_documents`, `plans`, `subscriptions`, `invoices` |
| 2 | `ledger_accounts`, `ledger_entries`, `risk_signals`, `holds`, `payout_methods` |
| 3 | `credit_topups`, `invoice_lines`, `webhooks`, connector tables for other clouds |

## Row-level security

| Who | Can |
|---|---|
| Member (any role) | Select rows of their organizations |
| Editor and above | Insert and update through `console_*` functions; a few tables allow direct writes by policy |
| Desk user | Nothing directly. `desk_*` functions return their own tasks and write their own responses |
| Anonymous | Nothing directly. `share_*` functions, token-checked; `api_*` functions, key-checked |
| Organization key | What a member of the key's role may, through `api_call` and the functions on its list (D-044) |
| Service role | Not used by any deployed app |

Helpers (schema `private`, `security definer`, `stable`, `search_path = ''`):

- `private.is_member(org uuid) returns boolean`
- `private.has_role(org uuid, min_role text) returns boolean`. Both count a live organization key as a member with its
  role (0019)
- `private.verified_email() returns text`: the caller's confirmed address from `auth.users`; the e-mail inside a token is
  not trusted for membership
- `private.email_may_join(email) returns boolean`: holds an open invitation or is on an organization's domain (not
  callable by clients)
- `private.signup_gate()`: a trigger on `auth.users`, before insert. It refuses a new account unless
  `email_may_join` expects the address (migration `0002`). Whatever creates the row goes through it
- `private.audit(org, action, target, detail)`: the only writer of `audit_log`

## Function catalogue (Phase 0 and 1a)

| Function | Does |
|---|---|
| `console_whoami()` | The caller's user, confirmed e-mail, organizations and roles |
| `console_claim_memberships()` | Called once after sign-in: open invitations and domain matches become memberships |
| `console_members(org)` | Members with e-mail and role, for any member |
| `console_invites(org)` | Invitations nobody has used yet, expired ones included; admins and owners |
| `console_invite(org, email, role)`, `console_invite_revoke(org, email)` | Admins and owners; roles admin, editor, viewer |
| `console_member_set_role(org, user, role)`, `console_member_remove(org, user)` | Admins and owners; only an owner changes an owner; the last owner stays; a member may leave |
| `ops_org_create(slug, name, owner_email)`, `ops_org_add_domain(org, domain)` | Ours: service role or the SQL editor only |
| `console_connections(org)`, `console_connection(id)` | Connections of an organization, or one with its organization; any member |
| `console_connection_save(org, id, name, bucket, region, prefix, role_arn, provider = 's3')` | Create (`id` null) or change; editors and up. A changed bucket, region or prefix forgets the last check; a connection any file is in keeps them (0012); the cloud never changes, and Google Cloud Storage's region is not kept (0013) |
| `console_connection_checked(id, result jsonb)` | Record a check result; editors and up; unknown names refused, free text dropped |
| `console_connection_remove(id)` | Editors and up |
| `console_datasets(org)`, `console_dataset(id)`, `console_dataset_create(org, connection, name)` | Datasets with item counts and the last import; create on a connection of the same organization (editors and up) |
| `console_import_begin(dataset, label, source, source_ref, source_size)` | Open an import; editors and up; one running per dataset (`55006`), a silent one older than 15 minutes is closed first |
| `console_import_items(import, rows jsonb, problems jsonb, cursor jsonb)` | One step: at most 1,000 rows and 1,000 problems, and a cursor that moves forward and stays inside the source. Checks every row again, resolves each file's connection from its path (relative, or an address a connection covers: else `no_source`, 0012), upserts items, replaces their parts, records problems and type mismatches; returns the counts |
| `console_import_finish(import)`, `console_import_fail(import)` | Close an import: infer the types of fields it brought, refresh distinct counts and breakdowns, count paths that name a variant (`blind`); or mark it failed |
| `console_import(id)`, `console_imports(dataset)`, `console_import_problems(import)` | An import with its cursor, the imports of a dataset, the problems an import kept; any member |
| `console_fields(dataset)`, `console_fields_confirm(dataset, fields jsonb)` | The fields of a dataset; set type, visibility and label (editors and up) |
| `console_items(dataset, after, limit)` | A page of items with their parts, in `external_id` order; any member; at most 50 |
| `console_slices(dataset)`, `console_slice_items(slice, after, limit)` | The slices of a dataset; a page of a frozen slice's items in its order (at most 200); any member |
| `console_slice_preview(dataset, definition)` | What a definition selects now: the count, the first ten ids, how many listed ids do not exist; any member; `22023` for a definition `core` would refuse |
| `console_slice_save(dataset, id, name, definition)`, `console_slice_freeze(slice)`, `console_slice_remove(slice)` | Create (`id` null) or change a draft, freeze it (returns the count; `55006` once frozen, `22023` when it selects nothing), remove it; editors and up |
| `console_field_values(dataset, key)`, `console_dataset_variants(dataset)` | The 50 most common values of a field (a list field by element) and the variants, each with its item count, for building a slice; any member |
| `console_study_validate(org, spec, form)` | The dry run: items, tasks, groups, what was left out, warnings (hidden fields shown, unknown fields, blind paths, compared variants from different connections); a dataset or slice not there as a problem; `22023` for a spec or form core would refuse. Any member |
| `console_study_save(org, id, spec, form)` | Create (`id` null) or change a draft; the spec as written, the form as core resolved it. `P0002` unknown dataset or slice; `22023` a draft slice or a form of another preset; `55006` once published. Editors and up |
| `console_study_publish(study)` | Freeze the slice (a definition becomes a slice named after the study), make the tasks, deal the groups; returns the counts. `22023` when there is no task. Editors and up. The tasks of all three layouts come from one planner, `private.study_tasks` (0015), which the dry run and the preview use too; a set's `compare` must name as many variants as its form's `size` (`private.set_pairing_mismatch`) |
| `console_study_set_status(study, status)` | Pause, resume (`published`), close; the same state again changes nothing; `55006` outside the lifecycle. Editors and up |
| `console_study_preview(org, spec, form, limit)` | The first tasks (1 to 20) a spec makes on the organization's items, as the desk will show them (no variant, case, item id or hidden field), for the console's preview. Same checks and problems as the dry run. Any member. Migration `0007` |
| `console_studies(org)`, `console_study(id)` | The studies of an organization; one study with its form, slice and spec. Any member |
| `console_insight(query jsonb)` | The insight query (`../product/insights.md`): counts per group for one question, one measure, up to two dimensions and filters. Any member; `22023` for a query core would refuse or a measure that does not suit the question. Migration `0008`, with an index on `answers (response_id, question_key)` A mean comes with its median, and a `slider`'s distribution is counted in tens (0014). A set's pick is counted by the picked item's variant, and a set refuses `variant` as a dimension or filter, as a pair does (0015). Measures `rank` and `best_worst` count per variant how often it was named where, and `win_rate` takes a ranking apart into the duels of every two variants (0016). Measure `scores` gives each variant's scores and, when the study's spec names `pairing.hidden_reference`, each other variant against it (0017). Measures `agreement` (the coincidence matrix for Krippendorff's alpha) and `cooccurrence` (a multi's labels picked together) (0018) |
| `console_media_grant(connection, keys[])` | Which of these keys may this member read? The connection to sign with and the keys under its prefix; null for a connection the caller cannot see. One to a hundred keys. The console asks under each part's own connection (`source` in `console_items`, 0012); the desk's grant is per task (`desk_media_grant`) |
| `desk_board(study)` | The study and its form, the labels of the fields the desk shows, the caller's progress, and per group its size, how far it is, who holds it (addresses of the organization's own members), when the caller last answered in it, and its cells: per position the answer to the form's first question, the caller's own in independent mode and the live decision in shared mode. Any taker |
| `desk_claim(study, group default null)`, `desk_release(study, group)` | Take a group of a published study (the given one, or the caller's unfinished one, or the first free one; null when none) and be issued its tasks; or give it back. Shared mode: one holder per group, one group per holder. Independent mode: as many holders as responses per task; giving back takes back only what was not answered |
| `desk_queue(study, group, after, limit)` | The caller's tasks (at most 50): slots, output parts, the inputs the form shows, the reference, the shown fields, the side order, the caller's answers or the live decision. Never a variant, case, item id or hidden field. Without groups it issues new tasks while published (each to at most responses-per-task people; issued and unanswered for 30 minutes counts as free) |
| `desk_submit(task, answers jsonb, client jsonb)`, `desk_undo(task)` | Write or replace the caller's response (shared: take over the live decision and add it to the history), checked against the form, time measured here; or take it back (shared: only one's own, bringing back the one before). Published or paused |
| `desk_media_grant(task, key, source)` | The part's connection and the key when the key is a part the desk shows of a task issued to the caller, in connection `source` when given (0012); no key otherwise, or when two such parts share the key in two connections and `source` is not given; null without access. Same shape as `console_media_grant` |
| `share_open(token)`, `share_media_ok(token, key)` | A visitor's calls, with the anonymous key: the report a live link opens (organization, slug, kind, sealed document, script hashes, its media's buckets), counting the opening; and the connection to sign one of its listed keys through. Null for any other secret; the secret's shape is checked before its hash |
| `console_report_publish(org, slug, title, sealed, script_hashes, size, connection, keys, study default null, kind default 'html')`, `console_report_remove(report)` | Publish or replace a sealed report with the keys it shows under one connection, or take it down with its links. A `snapshot` (0010) names a study of the organization and has no connection, key or script. Editors and up |
| `console_link_create(report, token_hash, recipient, days)`, `console_link_revoke(link)` | A link from the hash of a secret the web server made, for 1 to 90 days; revoke it (again changes nothing). Editors and up |
| `ops_migrate_study(org, dataset, plan)`, `ops_migrate_counts(study)` | Ours, service role only (0011): write a migrated study whole (form, frozen slice, tasks in the plan's order, the old groups, every old decision as its reviewer's response at its old time, checked against the form), then close it; count what it holds for the migration's report |
| `console_key_create(org, name, role, daily_limit default 1000)`, `console_keys(org)`, `console_key_revoke(key)` | Owners and admins, never a key: make a key (its value returned once), list them with today's calls and who made them, revoke one (again changes nothing). Migration `0019` |
| `api_open(key)`, `api_functions()`, `api_call(key, function, args jsonb)` | Callable with the anonymous key, checked by the key (D-044): what a key is (counts a call), the list of functions a key may call, and one call of a listed function as the key's member. `28000` not a live key, `HK429` over the day's calls, `42501` off the list, `22023` arguments that are not an object, or not exactly the function's inputs |
| `console_reports(org)` | An organization's reports with their kind and study name, media count, connection and links (who, until when, opens, who made it). Never the document or a hash. Any member |

## Invariants (each needs a test)

1. No row is readable by a member of another organization.
2. A desk result never contains `variant` or a `hidden` field when the study is blind (every study in Phase 1a is: the
   desk functions send neither, nor a case or an item's id).
3. A published study's `task_items` and `form_id` never change, and no task or group is added to it.
4. In independent mode there is at most one response per (`task`, `user`); in shared mode at most one live response per
   task.
5. `responses.user_id`, `created_at` and `duration_ms` are set by the database, whatever the browser sends.
6. The same spec and seed generate the same tasks and the same groups, in the database and in the TypeScript reference.
7. A group is claimed by at most one user at a time in shared mode; concurrent claims never return the same group.
8. Re-importing an `external_id` updates the item; it never duplicates.
9. A share token is never stored; an expired or revoked link returns nothing.
10. Running every migration twice changes nothing.
11. An organization always has at least one owner, also when two changes happen at once.
12. `audit_log` rows are never changed or removed.
13. Membership is granted from the confirmed address in `auth.users`, never from the e-mail claim of a token.
14. No account exists for an address that held no open invitation and no organization domain when it was created.
15. A member is granted only keys under the prefix of a connection of their own organization.
16. A connection's external id is made by the database, is unique, and never changes.
17. Every row of an import is checked by the database, whatever the importer sent; a rejected row writes nothing.
18. A connection that a dataset uses keeps its bucket, region and prefix and cannot be removed.
19. A frozen slice's list of items never changes: not by an edit, a later import, or the deletion of one item.
20. The database and the TypeScript reference select the same items, in the same order, for the same definition.
21. A study moves only along its lifecycle: draft, published and paused back and forth, closed for good.
22. The database accepts a spec and a form exactly when core does (a form only complete, as core resolves it).

The typed wrappers of the `console_*` functions are in `packages/db/src/console.ts`, `connections.ts`, `datasets.ts`, `slices.ts`, `studies.ts` and `desk.ts`; the step-wise importer is `importer.ts`. Each checks the shape of the
answer with zod and turns a refusal into a `DbError` with a closed code (`forbidden`, `invalid`, `conflict`,
`not_found`, `last_owner`, `in_use`, `signed_out`, `unexpected`, `unavailable`); the database's own message is never passed on.
