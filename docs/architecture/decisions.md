# Decision log

One entry per decision that constrains future work. Newest at the bottom. To change a decision, add a new entry that
supersedes it; do not edit history.

Format: **Decision**, **Why**, **Rules out**.

## D-001 Supabase and Vercel
- **Decision:** Postgres, Auth and scheduled jobs on Supabase (Frankfurt); apps on Vercel (`fra1`).
- **Why:** Both existing tools run on them; target infrastructure cost is about 50 USD a month; plain Postgres underneath
  keeps the exit open.
- **Rules out:** A custom backend service in the first phases; heavy media processing.

## D-002 Business rules in the database
- **Decision:** Authorization, assignment, submission and insights are RLS plus SQL functions.
- **Why:** One implementation for web and the later mobile app; a reviewer client cannot be trusted.
- **Rules out:** Authorization logic that exists only in React or in route handlers.

## D-003 No service-role key in deployed apps
- **Decision:** Apps act with the user's session or the anon key and token-checked functions.
- **Why:** A leaked function log or env dump must not bypass RLS.
- **Rules out:** Admin shortcuts in route handlers; background jobs outside Postgres that need elevated database access.

## D-004 Customer media stays in the customer's bucket
- **Decision:** Keyless access: Vercel OIDC -> our broker role -> customer's read-only role -> signed link.
- **Why:** The user's requirement; no customer keys to leak; no storage or egress cost for us.
- **Rules out:** Proxying, copying, transcoding, thumbnails. Blind renaming happens on the customer's side.

## D-005 We sell the service as principal
- **Decision:** company -> us -> reviewer. We invoice the whole amount and pay reviewers as our cost.
- **Why:** Holding a company's money and forwarding it could be a licensed payment service under Law 6493.
- **Rules out:** A marketplace that only takes a commission; cashing out company credit. Needs the lawyer's confirmation.

## D-006 Forms are layout x answer types
- **Decision:** Eight answer types and three layouts generate every preset; no per-form implementations.
- **Why:** Twenty methods to support; the keymap and insights must be generated, not hand-written.
- **Rules out:** A bespoke component or key handler for one preset.

## D-007 A study is one spec document
- **Decision:** Console, and later CLI, API and agents, produce the same JSON or YAML spec and share one validator.
- **Why:** Makes automation cheap and keeps every entry path under the same rules.
- **Rules out:** Console-only features that cannot be expressed in the spec.

## D-008 Three isolated contexts
- **Decision:** App origin, share origin, and sandboxed uploaded reports (opaque origin through CSP `sandbox`).
- **Why:** A script in an uploaded report could otherwise read an anonymous test session or an app session.
- **Rules out:** Serving uploaded HTML from the app origin; mixing public tests and uploaded reports in one origin.
- **To verify:** that the existing report's media layer works under `sandbox` (task `P1A-12`).
- **Verified in part (`P1A-12`, D-036):** under the report policy a report's own script runs and reads no cookie and no
  storage of the share origin, opens no connection, and still shows a picture from the share origin's media path (a
  headless Chrome test); the existing hubx report, uploaded as exported, opens and runs under `sandbox` with no error.
  Its media layer playing clips needs the report prepared by the ops tool and the real bucket: H-17.
- **Changed in part by D-046:** public tests are served from the app origin (`/t/<token>`), which serves no uploaded HTML.

## D-009 Phase 1 is split; four things are deferred
- **Decision:** 1a needs no company (hubx internal use); 1b is the paid pilot. Double-entry ledger, CLI and agent skill,
  advanced insights and the English console move to Phase 2 or to the second company.
- **Why:** The company does not exist yet; Phase 1 was overloaded; a 30-person cash pilot does not need a ledger.
- **Rules out:** Building deferred items early because they look easy.

## D-010 The panel starts small and local
- **Decision:** 30 invited reviewers in İzmir, paid in cash on one payout day a month, identity seen in person.
- **Why:** hubx runs about 5 studies a month, which is about 3.5 hours per person per month at 30 people.
- **Rules out:** Open registration, phone verification and bank payouts before Phase 2.
- **Changed in part by D-046:** open registration for reviewers is built before Phase 2 (local stack; closed on the
  hosted project until the company and the lawyer's texts).

## D-011 Pricing
- **Decision:** 3 TL net per estimated minute; 35% service fee on the gross reward; fee floor 2,500 TL for
  non-subscribers; subscription and a USD list as further revenue.
- **Why:** Reward is about 44% above the hourly net minimum wage; the fee alone is too small to carry the company.
- **Rules out:** Publishing prices externally before the accountant confirms withholding and social-security exposure.

## D-012 Name
- **Decision:** Hakemli. The product name comes from one constant in code.
- **Why:** The user's choice; `.com` was free on 15 November 2026; no identical trademark found in a first screening.
- **Open:** Descriptiveness risk at registration; a trademark attorney must check.

## D-013 Sign-in by one-time code
- **Decision:** Email code, not magic link; invite-only.
- **Why:** Mail security scanners open links and consume them; the same browser requirement confused users before.
- **Rules out:** Passwords; open sign-up before Phase 2.
- **Changed in part by D-046:** invite-only now holds for the console; reviewers may open an account themselves.

## D-014 Development continues in hubx's accounts until the company exists
- **Decision:** Code and data stay in hubx-controlled accounts until code transfer and ownership are written down.
- **Why:** The code belongs to hubx today; hubx management wants the spin-out.
- **Rules out:** Moving hubx data or code to personal or new-company accounts before that agreement.

## D-015 Workspace mechanics
- **Decision:** Packages ship TypeScript source (`exports` points at `src/index.ts`); apps compile them through
  `transpilePackages`. Tooling (TypeScript, ESLint, Vitest) is installed once at the root. `pnpm check` type-checks apps
  with `tsconfig.check.json`, which ignores `.next` and the generated `next-env.d.ts`. Install scripts of dependencies
  do not run. Versions stay on the lines proven by the old apps: Next 15.5, TypeScript 5.9, Vitest 3.2; ESLint is 10.
- **Why:** No build step or watch process per package; one gate that gives the same answer on a clean clone and after a
  route is deleted (stale generated types broke the first version of the check); fewer moving parts for agents.
- **Rules out:** A `dist` build for internal packages; relying on Next's generated global types (`PageProps`,
  `LayoutProps`) in app code, since the check does not see them; upgrading a major version as a side effect of a task.

## D-016 How people join an organization
- **Decision:** An invitation is addressed to an e-mail and carries no secret link. After sign-in,
  `console_claim_memberships()` turns open invitations for the caller's confirmed address into memberships, and joins
  the caller as viewer to organizations that own the address's domain. Organizations and domains are created by us
  through `ops_*` functions. Only an owner makes or unmakes an owner, and the last owner cannot be removed. The audit
  log is append-only and has no foreign key to organizations.
- **Why:** Sign-in by one-time code already proves the address, so a second secret adds risk and nothing else; a domain
  is not proof of ownership, so the console must not set it; an audit trail that a cascade can delete is not one.
- **Rules out:** Invite tokens; trusting the e-mail claim of a token; self-service organization creation before Phase 3;
  deleting or editing audit rows, even from a migration.

## D-017 Purity of core is enforced by lint
- **Decision:** `eslint.config.mjs` bans, inside `packages/core/src` (except `src/node` and tests): React, Next, cloud
  SDKs, Node built-ins, other workspace packages, `Date.now()`, argument-less `new Date()`, `Math.random()`, and the
  globals `window`, `document`, `fetch`, `process`, `Buffer`. The DOM type library stays, for `URLSearchParams`.
  Node-only code (vault, tokens) is the subpath `@hakemli/core/node`.
- **Why:** The same logic must run in the browser, on the server and later in a mobile app, and be testable without I/O.
- **Rules out:** Reading the clock or the environment inside `core`; importing `@hakemli/core/node` from client code.

## D-018 Text: catalogs per app, no locale in the URL
- **Decision:** `next-intl` with one catalog pair per app (`messages/tr.json`, `messages/en.json`), typed keys, and the
  locale taken from a cookie (`hakemli_locale`), Turkish otherwise. A test per app compares keys, empty texts and ICU
  arguments between locales; a lint rule refuses text written in JSX and in read-aloud attributes. Numbers, percentages
  and money outside a sentence are formatted by `core` (`formatMoney` takes integer minor units and never makes a float).
- **Why:** One language is live today and a second arrives with the second company; a `/tr/` prefix on every link would
  be cost with no reader. A cookie keeps every URL shareable between people who read different languages.
- **Rules out:** Locale segments in routes; text in component source, including `packages/ui`, whose components take
  every label as a prop; `toLocaleString()` at call sites.

## D-019 UI kit on the browser's own elements
- **Decision:** `packages/ui` is tokens plus a small set of components built on native `<dialog>`, `<select>` and the
  popover top layer, with `clsx` and `tailwind-merge` as its only helpers. Tailwind's default palette is removed; a test
  fails on any colour written outside the token files and checks the contrast of the tokens. The primary button is amber.
- **Why:** The native elements already do focus trapping, Escape, the phone's picker and stacking, which is most of what
  a headless component library is bought for; fewer dependencies in a product whose desk must stay fast and
  keyboard-first. Removing the palette makes "no colour outside the tokens" a property of the build, not a habit.
- **Rules out:** A component library (Radix, Base UI, shadcn) and a toast library, unless a later need names what the
  native element cannot do; colour literals anywhere; a second accent colour.
- **Known limit:** a toast shown while a modal dialog is open is visible above it but cannot be clicked until the
  dialog closes, because a modal dialog makes everything outside it inert.

## D-020 Connector rules beyond the first design
- **Decision:** (1) A link is never signed with credentials that expire before it does: cached temporary credentials are
  reused only while `remaining > max(300 s, link lifetime) + 60 s`; links default to 900 s and are capped at 2700 s with
  temporary credentials. (2) The `static-dev` source serves only an allow-list of connection ids. (3) A connection needs
  a non-empty prefix, and the customer's role name starts with `hakemli-`, so the broker may assume only
  `role/hakemli-*`. (4) The CloudFormation template creates the role only; CORS is one command the customer runs.
  (5) The connector takes the OIDC token from an injected function and depends on no hosting package. (6) Every AWS call
  and every request of the connection check has a time limit.
- **Why:** (1) a presigned URL dies with its credentials, and "five minutes before expiry" alone would hand out links
  that live five minutes; (2) our own key in front of a customer-typed bucket name is a confused deputy; (3) least
  privilege on both sides; (4) changing CORS on a bucket the stack does not own needs a Lambda in the customer's
  account; (5) changing hosting must not touch the connector; (6) a media request waits on these calls.
- **Rules out:** Whole-bucket connections; a custom endpoint; signing for a connection the source was not given;
  following redirects in the connection check.

## D-021 The look: ink and mark, in two themes
- **Decision:** The visual language is redesigned from scratch and replaces the Review Desk continuation of D-019's
  first form. Paper (light) and room (dark) themes share fourteen semantic tokens; the system's preference picks one
  and `data-theme` on any element overrides it; the desk is always the room. Yellow marks where you are and what you
  chose and is never an action; the primary action is ink; green and red are outcomes only. Bricolage Grotesque for
  titles and figures, Geist for the interface, Geist Mono for data. Phosphor is the one icon family. Console navigation
  runs across the top. The pictures of the unbuilt screens are in `docs/design/` and were made with MarketingX.
- **Why:** The console and the reports are reading surfaces and want paper, while media must be judged on a neutral dark
  surround, so one theme could not serve both. In the first look amber meant both "focus" and "the primary action",
  which made neither clear. A product about people marking outputs had no picture of its own; the marked contact sheet
  gives it one, and every rule above follows from it.
- **Rules out:** A `dark:` branch in a component; a second accent; a yellow button; colour as the only sign of an
  outcome; a sidebar in the console; a second icon family; default Tailwind colours or shadows.
- **Kept from D-019:** no component library; the browser's own dialog, select, radio group and popover; the colour scan
  and contrast tests; the toast-over-dialog limit.

## D-022 Sign-in: a code, a database gate, and closed by default
- **Decision:** Sign-in is a six-digit one-time code by e-mail, entered in the browser, with Turnstile in front of the
  request. New accounts are gated by a `before insert` trigger on `auth.users` that asks `private.email_may_join`.
  The sign-in page gives one neutral answer whatever the address. In `apps/web` every path needs a session unless it is
  listed as public; organization pages answer 404 to non-members and to roles that do not reach them. Security headers,
  with a per-response script nonce, are set in middleware from one pure function in `core`.
- **Why:** A code survives mail scanners that consume links. A trigger holds on every path and every Auth version and
  can be tested in our own database, where an Auth hook cannot; its cost is that Auth reports the refusal as a server
  error, which the page hides and the API does not. Default-closed routing means a new page is private unless someone
  decides otherwise.
- **Rules out:** Magic links; passwords; a service-role key in the app to pre-create accounts; an allow-list of paths
  that need a session; telling a person that an address is not invited.
- **Known limits:** No invitation e-mail is sent in Phase 0 (the inviter passes on the sign-in address). The Auth API
  distinguishes an expected address from an unexpected one. Turnstile and the hosted mail settings are not verified
  until H-03 and H-06 are done.
- **Changed in part by D-046:** the gate also admits the reviewer door and an anonymous session, each behind a switch.

## D-023 Connections and the media route as built
- **Decision:** The database makes each connection's external id and never changes it. A member may read any key under
  their organization's connection prefix; the media route asks `console_media_grant` and redirects to a 900-second link
  behind a 300-second private cache. The connection check runs on our server; its result is stored as the member's
  request reported it and drives nothing. Per-person budgets are in-memory per instance. Customer media is shown with
  plain media elements, never through the image optimiser. The content security policy allows media from
  `https://*.amazonaws.com`.
- **Why:** An external id a customer could choose is one they could copy from another. A grant in the database keeps
  the rule beside the data it protects and lets datasets and desk tasks extend it. Storing a self-reported check is
  harmless because nothing trusts it; trusting it would need a key the app must not hold. In-memory budgets cost
  nothing now and are honest about their reach. The bucket host is known per organization, after the policy is set.
- **Rules out:** Proxying media; long-lived links; a connection without a prefix; authorization from the check status;
  a shared rate limiter before there is traffic.


## D-024 Import in steps, checked twice, from the bucket or the browser
- **Decision:** An import runs in steps. A step reads one byte range of the manifest (at most 1 MiB and 1,000 lines),
  parses it with `packages/core/src/manifest`, and hands rows and problems to the database in one call, which checks
  every row again, writes it and moves the stored cursor. Where to read next is always asked of the database, so a
  retried step continues instead of repeating. A manifest in the bucket is read by our server, one step per request
  (`/api/datasets/:id/imports`, `/api/imports/:id/step`); a file on the person's computer is read by their browser,
  which runs the same steps against the database as that person (source `upload`). Field types are inferred and the
  blind check (a path that contains a variant label of three characters or more) is counted in SQL when the import
  finishes. A manifest is at most 256 MiB. A connection that a dataset uses keeps its place and cannot be removed.
- **Why:** One step fits easily inside the smallest function time limit (a thousand lines take about 0.2 s against a
  local database), lands whole or not at all, and needs no queue or background worker. The second check in the
  database means a browser that runs the steps itself can write nothing a server would refuse, so an upload needs no
  server and no storage of ours. Inference over what the database holds is one query, sees the whole import and not
  only one chunk, and cannot disagree with the type check that follows it. A dataset's keys were written under its
  connection's prefix, so moving the prefix would point every item at the wrong file.
- **Rules out:** Copying an uploaded manifest into our storage; one long request per import; a background job runner
  in Phase 0; inferring types in the browser; editing a connection's place under a dataset (make a new connection and
  dataset instead).
- **Plan changes:** `implementation-plan.md` P0-09 names one `/api/import` route and inference and the blind check in
  `core`; both moved as above. The connection page keeps its "type a path" preview as a check of the connection; items
  are previewed on the dataset page.

## D-025 Forms: fixed own questions, two companions, overrides by position
- **Decision:** A preset fixes its layout and the answer type of its own questions; a form may add after them at most
  one tags question (`multi`) and one comment question (`text`). A study's overrides are matched to the preset's own
  questions by position, replace the fields they name, and replace options whole; in a preset with criteria they are
  the criteria. Presets carry default labels in Turkish and English as data in `core`. Default seconds per preset are
  written down as assumptions until the timing baseline replaces them. Only the fourteen Phase 1a presets exist.
- **Why:** The old Review Desk form (a verdict, free tags, a note) must be expressible, and those two companions are what
  every evaluation tool adds beside its main answer; allowing any type anywhere would make presets meaningless and
  keymaps unpredictable. Matching by position lets the spec in `studies.md` rename a question (`key: better`) without
  restating its options. Labels are the study's text, not the interface's, so they belong with the preset, not in a
  message catalog.
- **Rules out:** Mixing answer types beyond the companions inside one preset; merging option lists item by item; presets
  of later phases in code before their phase.

## D-026 The desk keyboard keeps the old habits that do not clash
- **Decision:** Beyond the keys `forms.md` named, the desk reserves `J` `K` (next, previous) in every layout, `Shift`+`J`
  and, in a single layout, `Shift`+`→` for the next task not answered, `0` to clear the focused answer, `I` for the
  inputs, `G` for the board, `,` `.` for frames and `[` `]` for speed, as the old desks did, and `X` to switch to the
  other item of a pair (added with `P1A-03`: an audio pair is heard in turn). Nine letters are reserved
  (`J K R M Z U I G X`); a multi label takes a letter from its own text or key, and a form where a label cannot is
  invalid. `U` is undo and `D` judges nothing; auto-advance is the form's setting, not a key.
- **Why:** hubx's reviewers have these keys in their hands, and the ones kept collide with nothing the new forms need. A
  key from the label is one a reviewer can guess; a key from nowhere is one they must look up, so a label without a
  free letter is better renamed than silently given one. Digits answer every choice so that one rule covers every form.
- **Rules out:** Per-form key handlers; keys from Turkish-only letters (a reviewer on another layout could not press
  them); a reviewer toggle for auto-advance.

## D-027 The desk's media viewers
- **Decision:** Videos use the browser's own controls, loop, and in a pair play in step with the sound of one side,
  switched with `X`. A sound's waveform is drawn from the file's bytes, decoded in the browser; an audio pair is heard
  in turn. Markdown is rendered with `react-markdown`, without raw HTML and without images. A text pair highlights the
  words only one side has in neutral grey. Text parts and waveforms read files with `fetch`, so the content security
  policy allows S3 hosts in `connect-src` as well as for images and media. Viewers take every word as a prop from
  the app's catalog. A development gallery (`/dev/desk`) shows each viewer with synthetic samples in
  `apps/web/public/dev-media`.
- **Why:** The browser's controls already work with a keyboard, a screen reader and touch; the desk's keys drive the
  same element. Two soundtracks at once help nobody compare, and hearing two sounds in turn from the same moment is
  how audio is compared (ABX). Markdown from a model can carry HTML and image links; rendering neither keeps a judged
  text from running anything or calling an address. Yellow already means "chosen", so a difference cannot be yellow.
  Without `connect-src` the first real bucket would have shown every text part and waveform as failed.
- **Rules out:** Converting media; a custom video control bar before there is a reason; markdown with HTML; reading a
  customer's file through our server to draw it.

## D-028 The desk as a pure state machine
- **Decision:** What the desk does with an event (a key, a click, a swipe) is `deskStep(state, event, context)`, a pure
  function returning the next state and the effects to perform (submit, undo, a locked answer). The desk component
  renders the state and performs the effects; in preview it performs none of the writes. Undo takes back the last
  submitted answer and returns to that task. Answers are stored against the item; a flipped pair is translated at the
  edge. The view lock applies to a task's first showing only.
- **Why:** The simplicity rules are the product's promise, and a pure function can be tested exhaustively without a
  browser or a DOM library (`testing.md`); the component stays a thin view that the browser check covers. Returning
  effects instead of calling the database keeps preview mode a one-line difference and makes undo testable.
- **Rules out:** Key handlers in components; a desk that writes as it goes; locking a task again when a reviewer comes
  back to it.

## D-029 Slices: one md5 on both sides, ranked by case, frozen as a list
- **Decision:** A slice's selection exists twice, `selectSlice` in `core/src/slices` and `private.slice_select` in
  `0005_slices.sql`, and a test runs both over the same items for many definitions and seeds. Both use md5: a sample
  ranks items by `md5(seed:case)` (the item's id when it has no case), then by id; ids compare by their UTF-8 bytes
  (`COLLATE "C"`). `perVariant` takes `size` from each variant. `ids` overrides every other key. Freezing writes the list
  with each item's place; a frozen slice is never edited, an empty one is never frozen, and the key from `slice_items`
  to `items` is checked at commit so one item cannot be deleted from under a slice while a dataset or organization can
  go whole. The definition is validated by the same rules on both sides (`parseSliceDefinition`,
  `private.slice_definition_problem`), tested case by case.
- **Why:** md5 is built into Postgres and small to write in TypeScript, so neither side needs an extension or a port of
  the other's hash; `fnv1a` would have needed a SQL function in a loop. Ranking by case keeps the two outputs of one
  prompt together, which a pair study needs, and gives every variant the same cases. Byte order is the only order that
  does not depend on the database's collation; a test changes the column's collation to prove it. A list, not a
  definition, is what a study points at, so later imports cannot change what was reviewed.
- **Rules out:** Random sampling without a seed; ordering by the database's collation; editing a frozen slice (make a
  new one); `restrict` on the item key, which made a dataset with a frozen slice impossible to remove. Also: a modal
  that opens with the focus on its close button (the shared `Dialog` now focuses its first field), and a table whose
  screen-reader-only header widened the page on a phone (the shared `Table` frame is `relative`).

## D-030 Studies: core resolves, the database checks and publishes the same way
- **Decision:** A study is saved as two documents: the spec as written and the form as core's `validateSpec` resolved
  it in the study's language. The database checks both again (`private.study_spec_problem`, the spec rules but the
  form's; `private.form_problem`, the form's shape, complete as `parseForm` returns it) and accepts exactly what core
  accepts, tested case by case. Publishing happens in the database: it freezes the slice (a definition becomes a slice
  named after the study), makes the tasks (`private.study_plan`) and deals the groups (`private.study_deal`) the way
  core's `planTasks` and `planGroups` do, tested study by study. Tasks are ordered by `md5(seed:key)`; the deal is the
  Review Desk dealer with md5's first 32 bits and byte order (`dealGroups` takes the order as an option now). A pair
  with `compare` puts the first variant in slot a; `all_pairs` puts the smaller by bytes. Cases that cannot pair are
  counted by reason, ambiguous before missing a partner. After publishing, triggers refuse a change to what decides
  the items and the form, any task or group added or changed, and any move outside the lifecycle; keys from studies to
  slices and forms, and from tasks to items, are checked at commit. The spec gains `language` and `seed`.
- **Why:** The presets and their labels live in core (D-025); writing them again in SQL would make two sources of
  truth. Resolving in core and checking the shape in SQL keeps one, and the database still refuses whatever a caller
  sends around the console. Publishing in one database transaction means a half-made study cannot exist. A preset's
  own rules and the keymap stay in core: they guide the editor, and a form that breaks them is still one the desk can
  show and answers can be checked against. A study needs its language to resolve a preset's labels, and its seed to
  order tasks without a grouping; both were missing from the spec.
- **Rules out:** Generating tasks in the browser and inserting them; a published study whose items or form change (make
  a new one); `fnv1a` for anything the database must reproduce. Also: autovacuum in the scratch test cluster, whose
  `analyze` during a test's uncommitted import made one test's plan quadratic.
- **Approved:** by the user on 2026-11-15: the two spec keys, the split check of the form, a definition frozen as a
  slice named after the study, and a paused study closed without resuming (the same state again changing nothing).

## D-031 The desk's data path: issued work, measured time, one rule for answers
- **Decision:** A task reaches a reviewer as an assignment, with a side order the database chooses at random and keeps
  (`a`, `ab`, `ba`). Taking a group issues all its tasks at once; without groups the queue issues tasks as asked, each
  to at most responses-per-task people, an issued task unanswered for 30 minutes counting as free again. Shared mode
  has one holder per group and one group per holder (`groups.claimed_by`, taken with `for update skip locked`);
  independent mode admits as many holders as responses per task, counted after the group's row is locked, and holding
  is having its assignments. Time on task is measured by the database from the later of the issue and the reviewer's
  previous answer in the study. Answers are checked by `private.answers_check`, the rules of core's `validateAnswers`
  (free tags lowered by ICU's root locale, as JavaScript does), tested answer by answer, and written once more as rows:
  one per question, one per label of a multi, with the chosen slot's item. Shared mode keeps every decision and
  withdrawal in `response_history`; undo takes back only one's own decision and brings back the one before. The desk
  functions send slots, parts, shown inputs, the reference and the fields the dataset marks shown, never a variant, a
  case, an item's id or a hidden field. Pause stops issuing; close stops answering.
- **Why:** Issuing whole groups lets a group run without a round trip per task and makes holding a group a fact in the
  data; the 30-minute window keeps an abandoned queue task from blocking a study. Measuring from the previous answer
  makes the time mean "time on this screen" even when twenty tasks were issued together. One rule for answers on both
  sides means the desk's check and the database's never disagree. Every write of a shared decision kept is what lets
  a team see who changed what.
- **Rules out:** Trusting the browser's side order, duration or author; answers stored only as a document; a holder's
  claim that expires by itself (a stale shared group is given back by hand, for now); enforcing the minimum view time
  on the server (Phase 1b).
- **Approved:** by the user on 2026-11-15.

## D-032 The study editor edits the spec, and previews the real desk
- **Decision:** The console's study editor edits one document, the spec, and that is what is saved, copied ("copy as
  spec", JSON with keys in the order of `studies.md`) and pasted back. A form is edited whole and written into the spec
  as its preset and what differs from it in the study's language (`formOverrides` in core); the result is resolved back
  and compared, and when overrides cannot say the form (a preset field removed) the full definition is written instead.
  A pasted spec keeps its form as written until someone edits it. A new study starts on the first dataset with items, all
  its items, a plain rating, the interface's language, the internal team with one independent answer per task and the
  date as its seed, and is named after its dataset and form until someone writes a name. When a dataset is chosen and no
  form has been, the editor takes `suggestForm`: the two variants with the most items, if a dry run of an A/B pairing
  finds cases they share, make `ab_tie` (`ref_closer` with a reference input); otherwise `ref_rating` or `rating`. The
  preview is the real `Desk` in preview mode on the first tasks the database plans (`console_study_preview`), sent as
  the desk will receive them; inside the page it takes the keyboard only while focused, full screen it takes the window
  and Escape leaves (`onExit`, only when the desk has nothing of its own to close). A chosen tile is the marker
  (`Tiles`, a new base component on the browser's radio buttons). Duplicating copies the spec as written.
- **Why:** One document means the console, a pasted copy and later the CLI and API can never disagree about what a
  study is, and "the saved spec reproduces the study" holds by construction (tried by publishing a pasted copy and
  comparing tasks). Writing overrides keeps the spec as short and readable as the example in `studies.md`; proving them
  by resolving back costs one call and removes the risk of a spec that quietly means another form. Asking the database
  for the preview tasks is the only way to show the pairs a study will really make on a dataset of any size (items page
  50 at a time by id, which splits cases), and its desk-shaped answer means the preview can show nothing the desk would
  not. A desk that listened to the whole page would answer a task with every arrow key and digit typed beside it.
- **Rules out:** A wizard or step numbers; a second representation of the study kept beside the spec; building preview
  tasks in the browser; YAML before a dependency is worth it; a yellow publish button or an `Enter` key that publishes.
- **Approved:** by the user on 2026-11-15.

## D-033 The desk's screens stand on the desk functions alone
- **Decision:** A study's desk is three pages under `/d/[study]`: the board, a group run (`g/<n>`) and the queue of a
  study without groups (`q`), in the room, for any member of its organization. The pages and their components read
  only through the `desk_*` functions (a test refuses any other import from the database package) and their media
  through the media route under the task (`task:<id>`, `desk_media_grant` per key). The board draws a group as a strip
  of cells: the answer to the form's first question by its tone, the reviewer's own in independent mode, the live
  decisions in shared mode (`desk_board` sends them; core's `boardCells` reads the tone). "Continue" is `desk_claim`
  without a group: the reviewer's unfinished group, else the first free one. A run loads its whole group, takes the
  desk up where it was (`initial`: answers shown, only one's own undoable, the first unanswered task on screen), writes
  each answer as it is given and, when the database refuses one, says so and reads the queue again. A paused study
  continues a held group without taking it again. The queue hands out tasks 20 at a time.
- **Why:** The blind rule (AGENTS rule 5) is kept by construction when the room cannot reach anything but functions
  that never send a variant or a hidden field. Letting the database pick "continue" keeps the board, the run and a
  later CLI from disagreeing about where a reviewer is. Taking the desk up from the database's answers, not from the
  browser's memory, is what makes a reload or another device land on the same task.
- **Rules out:** A desk page calling a console function; a strip that shows a colleague's answers in independent mode;
  keeping the reviewer's place in the browser.
- **Approved:** by the user on 2026-11-15.

## D-034 The insight query counts; core does the statistics
- **Decision:** `console_insight` answers one question, one measure, up to two dimensions and filters with counts per
  group (shares, means, label frequencies, pair outcomes, the answers behind a number), and core's `insightRows`
  turns them into the page's numbers: Wilson intervals, a mean's interval, win rates with a tie or "both bad" as half
  a point for each side, the win matrix, and Bradley-Terry strengths (Hunter's MM, summing to 1) with a seeded
  bootstrap interval. A pair is broken down by fields (of slot a's item), import and reviewer, never by variant; a
  list field counts once per element, an empty one as null.
- **Why:** Bradley-Terry and a bootstrap do not belong in SQL, and two implementations of a Wilson interval would
  drift; counting where the rows are and computing where the tests are keeps one source for each. Seeding the
  bootstrap makes a frozen report and the live page agree. Counting a draw as half a point is what a reader expects
  from a "win rate", and the counts behind it are kept, so a page can still show ties apart.
- **Rules out:** Statistics written in SQL; a pair grouped by its own variants; a bootstrap that changes on reload.
- **Approved:** by the user on 2026-11-15.

## D-035 Results are one card per question, and every number opens its answers
- **Decision:** A published study's results live at `/c/[org]/studies/[id]/results`, a tab beside its overview, for
  every member. One card per question of the form, in its order: a headline figure with its interval and n (the
  variant preferred most for a pair's choice, the option or label chosen most, the mean, or the count of texts), then
  one split bar (a pair: first variant's wins, draws counting a tie or "both bad", second variant's wins; a choice of
  up to three options: each option), or a ranking for more than two variants, or a bar per option, label or scale
  value. One breakdown control (the dataset's dimension fields, variant for single items, import, reviewer) and the
  filters live in the address (`?by=...&filters={...}`), so a view is a link. With a breakdown each card shows a table
  of groups with n, the headline's number and its difference from the whole as a small bar, green when better and
  red when worse (more of an answer the form marks bad is worse). Every bar and row opens the answers behind it: the
  items' first output through the media route, their variants, the answer and who gave it, at most 200 per group. A
  number from fewer than 30 responses says "directional". Each card exports what it shows as CSV and JSON, built in
  the browser from the rows on screen (a text question's CSV is its answers, one per line).
- **Why:** The design asks for the headline, one split bar and a breakdown table, not a grid of charts; the parity
  checklist asks for share by field, tag counts, failure categories and exports. Building the exports from the rows the
  page drew is what keeps their totals equal to the screen's. Keeping the view in the address lets a link carry it and
  a later frozen report (`P1A-13`) start from it.
- **Rules out:** Exports computed again on the server; a breakdown per card; a statistic computed in the page instead
  of core (a key a group never got takes core's interval for 0 of n).
- **Approved:** by the user on 2026-11-15.

## D-036 Reports are sealed by the web server and opened by the share server in an opaque origin
- **Decision:** An editor uploads one HTML file in the console with a title, a slug and the connection its media comes
  from. The browser gzips it (a function takes about 4.5 MB); the web server unpacks it (at most 25 MB), hashes its
  inline scripts, finds the bucket objects it names (every key-shaped string ending in a media extension under the
  connection's prefix, `reportMediaKeys`), seals it with the vault key bound to "<organization>/<slug>", and publishes
  it as the caller (`console_report_publish`, editors and up, the same slug replacing the report while its links keep
  working). A link's secret is made by the web server, shown once, and only its sha256 goes to the database
  (`console_link_create`, 1 to 90 days). The share server holds no session: it calls `share_open` and `share_media_ok`
  with the anonymous key, opens the document with the same vault key, and serves it with a policy of its own: its
  scripts by hash, pictures and media from the share origin and the report's buckets, `connect-src 'none'`, and
  `sandbox allow-scripts` without `allow-same-origin`. A media request signs one key on the report's list through the
  connector, for a live link, at most 600 a minute per link. Unknown, malformed, expired and revoked links get the same
  404 page, byte for byte, in the visitor's language; link previews get a neutral page and count no opening.
- **Why:** The vault key and the signing credentials stay on servers; the database holds nothing that opens a report or
  a link. Scanning the document for keys works for any report format, so the one existing report needs no special
  code in the product (its preparation stays an ops step). The opaque origin is what D-008 asks for: a report's script
  cannot read the share origin's cookies or storage (proved in Chrome, `apps/share/lib/__tests__/csp.local.test.ts`).
- **Accepted:** `share_media_ok` returns the connection (bucket, region, prefix, role ARN, external id) to whoever holds
  a live link, since the share server signs with it. Bucket, region and key are visible in every signed link anyway;
  the role ARN and external id let no one but our broker role assume the customer's role.
- **Rules out:** Sealing or hashing secrets in the browser; a service-role key in the share app; a report served from
  the app origin or without `sandbox`; telling a revoked link from an unknown one; a key the report does not name.
- **Approved:** by the user on 2026-11-15.

## D-037 A frozen snapshot keeps the counts and is drawn by the share server
- **Decision:** Freezing a results view stores the database's counts for every question under that view, with the
  questions' words and the view's names (core's `ResultsSnapshot`), sealed as a report of kind `snapshot` belonging to
  its study; the share server draws it with core's rows and summary functions and the live page's seed, in plain HTML
  under a policy with no script. A view by reviewer is refused, and a list keeps only its count. Links work as for any
  report. `console_report_publish` takes the kind (a snapshot names a study and has no connection, key or script) and
  `share_open` says which kind it opens.
- **Why:** Keeping counts, not a picture of the page, keeps the frozen page in the product's look and lets it be drawn
  in the visitor's language, while the same functions and seed make it agree with what the editor saw. The counts alone
  are what the done line asks for: later answers cannot reach a sealed document. Reviewers' addresses and free texts
  are personal data and stay inside the company.
- **Rules out:** Freezing by re-running queries when the link opens; a snapshot that names reviewers or carries their
  texts; scripts on a snapshot page.
- **Approved:** by the user on 2026-11-15.

## D-038 The old Review Desk is migrated as closed studies, by a plan the operator applies
- **Decision:** `tools/migrate-review-desk` reads the old exports (reviews, groups, picks) into one plan per study:
  reviews of generated clips as a `binary` study with free tags and notes and the old A-Z groups as groups 1-26,
  reviews of failed attempts as a `classify` study (▲ justified, ▼ unjustified), UGC picks as a `classify` study in
  shared mode. The operator applies it with the service role key from their own shell through `ops_migrate_study`,
  which writes each study whole in one transaction (its form, a frozen slice of its items, tasks in the plan's order,
  the groups as dealt, every judged decision as its reviewer's response at its old time, checked against the form like
  a desk answer) and closes it. A review without a verdict is not migrated, as it was not judged; time on task is
  stored as 0 and marked `client = {"migrated": "review-desk"}`. The counts the database must show are computed from
  the plan and, separately, from the exported rows; they must agree before anything is written, and the report sets
  the exports' counts beside `ops_migrate_counts`.
- **Why:** The old decisions keep their authors and times only if something other than the desk writes them, and that
  must be ours alone (service role). Writing a study whole means a failure leaves nothing half-migrated. Counting twice
  catches a mapping mistake before it reaches the database, and counting back catches one after.
- **Rules out:** Replaying old decisions through the desk as today's answers; open migrated studies that would take new
  answers; addresses in the repository or in the report.
- **Approved:** by the user on 2026-11-15. Superseded the same day by D-039: the old data is not migrated.

## D-039 The old Review Desk is left behind, not migrated
- **Decision:** The user's call on 2026-11-15: hubx starts fresh in Hakemli. Nothing of the old Review Desk is
  exported or migrated, and its exports are no longer asked for: H-15 is dropped and the cutover (H-18) is only the
  day hubx starts working in Hakemli. The preset seconds stay estimates until live medians replace them (a preset with
  30 responses), instead of a baseline from the old exports (`P0-11`). The migration tool and `ops_migrate_*` (`P1A-14`)
  stay in the tree, unused, until the user decides whether to remove them.
- **Why:** The old app's history is not needed to run studies in the new one, and dropping it removes two human steps.
- **Approved:** by the user on 2026-11-15.

## D-040 One dataset may hold files of several buckets and clouds; Google Cloud Storage comes in Phase 1a
- **Decision:** The user's call on 2026-11-15. A dataset keeps its own connection, and a manifest path relative to it
  still lands there; a path may also be a full address (`s3://bucket/key`, `gs://bucket/key`) that another connection
  of the organization covers (the deepest folder wins). Every file part stores its connection (`item_parts.connection_id`),
  and media is signed with the part's connection: the console asks under it, the desk names it as `source`. The study
  check warns when the compared variants' files lie in different connections. Google Cloud Storage connections move
  from Phase 3 into Phase 1a (`P1A-17`); Azure stays later.
- **Why:** hubx keeps outputs in AWS, GCP (most of them) and Azure, sometimes one model's in one bucket and another's
  in another, and an A/B study must compare them. Resolving an address to a connection the company already set up keeps
  one read-only grant per bucket and folder, as before. The warning is there because a signed link shows its bucket, so
  sides from two buckets could be told apart.
- **Rules out:** Copying files into one bucket for a study; a connection per item; a link that hides its bucket (we never
  proxy customer media).
- **Approved:** by the user on 2026-11-15.

## D-041 Google Cloud Storage: one reader account of ours, and a marker file in place of an external id
- **Decision:** A Google Cloud Storage connection is a bucket and a folder (no region, no role). The customer grants our
  one reader service account Storage Object Viewer on the bucket, and puts an empty marker file named after the
  connection's external id in its folder (`<folder>/.hakemli-<external id>`). The connector reads and signs nothing for
  the connection until that file is there (checked once per ten minutes per connection); the check reports its absence as
  `ownership_missing`. We hold no key of the reader: on a laptop it is impersonated from the operator's own gcloud login
  (`HAKEMLI_GCS_SOURCE=adc`), in production through workload identity federation with the hosting platform's OIDC token
  (`oidc-federation`). Links are V4 signed by the reader's key, which Google holds (IAM `signBlob`). Google is reached
  with plain https calls of our own, not Google's client libraries.
- **Why:** Google has no external id. One reader account read by every customer would let an organization that types a
  stranger's bucket name read that bucket's files (a confused deputy, as with `static-dev`); only someone who writes to
  the bucket can put the marker there, so it ties the folder to one connection as the external id does for AWS. A
  reader account per customer would do the same, but would need ours created at runtime with administrator rights.
  Plain https calls keep every error closed and every token out of logs, as the S3 side does.
- **Trade-off:** Storage Object Viewer is granted on the whole bucket (listing is a bucket permission), so our reader
  could read the bucket beyond the folder; the connector itself signs and reads only under the folder. A customer who
  wants it narrower can add an IAM condition on their side.
- **Rules out:** Service account key files, HMAC keys, a proxy for customer media.
- **Approved:** by the user on 2026-11-15 ("tamamdır" to the question).

## D-042 The part of Phase 2 that needs no company starts before Phase 1b
- **Decision:** The user's call on 2026-11-15 ("finish Phase 2"). Phase 2's work that depends on neither the company nor
  Phase 1b's reviewer accounts and money tables is built now, as `P2-01` to `P2-08` of `plan/implementation-plan.md`: the
  `slider`, `rank` and `best_worst` answer types, the `set` layout and its presets, the Phase 2 insights, the phone-first
  desk, and the CLI and agent skill. The rest of Phase 2 waits: open registration with phone and identity verification,
  bank and Pluxee payouts, the ledger, quotas and reviewer segments stand on Phase 1b (accounts, consent, earnings) and
  on the advisers' answers; anonymous public tests are built last and opened only once a company can be named as the
  data controller. This lifts the roadmap's "do not pull forward" for the Phase 2 rows named here, and for nothing else.
- **Why:** hubx's own team can use more forms and better results now, and an agent path costs little once the spec has
  held in the console. Money, identity and public data collection need the company and its advisers, as before.
- **Approved:** by the user on 2026-11-15.
- **Changed in part by D-046:** reviewer segments and anonymous public tests are built now, with Phase 1b's reviewer side.

## D-043 A set is N named variants of a case, shown in an order drawn per reviewer
- **Decision:** The `set` layout shows N items of one case, 3 to 8. The form says how many (`size`); the study names
  the variants in order (`pairing.compare: [v1 .. vN]`, as many as the form's size), and a case gives one task with
  variant i in slot i (slots `a` to `h`). `all_pairs` stays a pair's. The order on screen is drawn per reviewer when
  the task is issued and kept (`assignments.presented`, the slot letters shuffled). An answer names an item by its slot,
  never by its place: on the desk a digit picks the item at that place, and the database writes the answer against that
  slot's item. A pick's result is the share of each compared variant, the ones nobody picked included; a set is never
  broken down by variant. A set has no draw (`tie`, `both_bad`).
- **Why:** As in a pair, a place on screen must say nothing about the variant, and the analysis must not depend on
  place. Naming the variants keeps the spec the one source, as `compare` does for a pair, and fixes slot to variant, so
  results need no further table. A case missing one of the named variants is left out and counted: a set of fewer items
  is another question.
- **Rules out:** Sets of whatever variants a case happens to have; answers stored against places; a draw in a set (a
  study that needs one asks a second question); `all_pairs` for a set.
- **Approved:** by the user on 2026-11-16, after it was built as the design of `P2-02` under D-042. The same day the
  user approved a hidden reference named among a set's variants (`pairing.hidden_reference`, `P2-04`).

## D-044 Organization keys are checked in the database and act as a member of their own
- **Decision:** An owner or an admin makes a key for the organization (Settings > API keys) with a name, a role
  (`editor` or `viewer`) and a number of calls a day (1 to 100,000; 1,000 by default). A key is `hk_` and 64 hex
  characters, shown once; the database keeps its sha256 and its first characters (`hk_` and 8) to tell keys apart. Each
  key has a member id of its own, which is no person in `auth.users`: `private.is_member` and `private.has_role` count a
  live key of the organization as a member with the key's role, so every policy and function answers a key as it answers
  a person of that role. A call is `api_call(key, function, arguments)`. It opens the key (`api_open`, the one definer:
  live, budget left, the call counted and the key stamped), checks the function against a fixed list of console
  functions (`api_functions`), runs it as the key's member under the `authenticated` role, and puts the caller's role
  and claims back. A call that fails rolls back with its count. The web app's `/api/v1` hands a bearer key to
  `api_call` with the database's public key and no session, and limits calls per address. Making and revoking a key go
  to the audit log; what a key changes is written with the key's member id as the actor. A revoked key stops at once
  and for good.
- **Why:** The database already decides every permission. A key that is a member there gets the answer a person of its
  role gets, in its own organization, and nothing in another, without a second permission system in the web server. No
  new secret lives in the apps (the server holds nothing that bypasses RLS) and the database holds only hashes. A key
  has no address and no sign-in, so it never becomes a person, and the shared Supabase project gains no users.
- **Rules out:** Keys checked in the web server with a service key; keys as Supabase users with a password or a token;
  an owner or admin key (a key manages no members, keys or organization: a key cannot make a key); functions outside
  the list (members, invitations, keys, reports, share links and the desk stay with people); one key for several
  organizations.
- **Approved:** by the user on 2026-11-16 (the recommended way, to the question).

## D-045 The look is the analysis theme
- **Decision:** The visual language of D-021 is replaced by one taken from artificialanalysis.ai, at the user's request:
  white paper and black ink with hairline borders and no shadows on sheets; titles in a serif at its regular weight;
  navigation and view switches as pills on a grey track, the current one black; tabs as a grey track with the current
  tab lifted white; buttons black (`primary`), violet (`accent`, one promoted action), white with a hairline
  (`secondary`) and grey (`soft`); 8 px corners on cards, fields and tables; square badges in capitals; a small square
  before a section title. One violet (`#8842fd`) is the marker: what you chose. Six data colours (violet, yellow,
  orange, mint, magenta, lime) paint chart series and title squares; a plum accent labels news. The tokens grow from
  fourteen to twenty-two (`accent`, `data-1` to `data-6`, `on-data`); the components `Card`, `Badge`,
  `SectionTitle` and `DataSquare` are added. The reference's faces (Victor Serif, Suisse Intl) are licensed; Newsreader
  and Geist stand in for them. Three of its colours are darkened so every text colour reads at 4.5:1 or more: secondary
  text, red and green. It has no dark theme; the room (the desk, always) is drawn from the same greys. A person may pick
  their own theme in the account menu (the `hk_theme` cookie, written by the server as `data-theme`). The logo follows
  the reference's form, a black pill with a mark and the name in a serif, but is our own: the user chose one of twelve
  vector concepts made with MarketingX (2026-11-24), and it is drawn in two new tokens, `brand` and `on-brand`.
- **Why:** Hakemli is read like that site is: results of models, shares, intervals, a winner. A black-and-white
  interface lets the data colours be the first thing the eye finds; serif titles and pills give it a calm, editorial
  order. The tokens, the theme switch and the contrast tests of D-021 carry over, so the change is values and
  component styles, not a new system.
- **Rules out:** Copying any file, face, logo, icon or picture of the reference; colour on the interface outside the
  marker, the outcomes, the accent and the data colours; a data colour as the only sign of what it stands for; a `dark:`
  branch (unchanged from D-021).
- **Kept from D-021:** the two themes and the desk as the room; one variable as the theme switch; the colour scan and
  contrast tests; green and red as outcomes only; the mark, the motif and the photograph; the browser's own controls.
- **Approved:** asked for by the user on 2026-11-23 ("this site's theme ... as our design system").

## D-046 The reviewer side is built before the company
- **Decision:** The user's call on 2026-11-24. The reviewer side of Phase 1b, with two items pulled from Phase 2, is
  built now on the local stack, as `P1B-01` to `P1B-13` of `plan/implementation-plan.md`. The user's four answers:
  - **Accounts.** Anyone may open a reviewer account with an e-mail code and answer open studies. Paid studies go
    only to a panel, joined with a code the company gives or on approval by Hakemli's own staff. Nobody takes a task
    before their profile and the current consents are in.
  - **Answering without an account.** Allowed through a study's public link. Those answers are kept apart in results
    and are never paid; at the start the person may give an age range and a gender.
  - **Profile.** Birth year (shown as an age range), gender, province, education and occupation, all self-declared. A
    company sees them only as groups of five people or more, never a person.
  - **Money.** Only the earnings record for now: `pending`, `payable` seven days after the answer when no quality flag
    is open, `void`. A payout batch, cash and IBAN are not built; `paid` is kept for them.
- **How it is built:**
  - **The desk machinery stays as it is.** `assignments`, `responses`, the queue, submit, undo and the media grant are
    unchanged; access opens at one place, `private.desk_study`, which today admits members of an internal study. It
    also admits a ready, active member of the study's panel, and a visitor who opened the study's public link.
  - **A person without an account is a Supabase anonymous session,** so every rule keyed on `auth.uid()` holds for
    them. An anonymous person can later attach an e-mail and keep their history, and can never take paid work.
  - **Public tests are served from the app origin (`/t/<token>`), not the share origin.** D-008 kept uploaded HTML
    away from sessions; the app origin serves no uploaded HTML, and the desk, the media route and the queue are reused
    whole.
  - **The sign-up gate learns two doors.** It also admits an account asking for the reviewer door
    (`raw_user_meta_data.door = 'reviewer'`) and an anonymous session, each only while a switch in
    `hakemli_settings` is open (`reviewer_signup`, `public_tests`). Both are closed unless set; the local stack opens
    them. The console's sign-in stays by invitation.
  - **An answer carries its segment.** When an answer is written, the answering person's bands and kind (member,
    reviewer, anonymous) are copied to `response_segments`, a table no client reads. Results group by them only in
    groups of five people or more; a breakdown by reviewer address is refused for panel and public studies, and a
    panel names its people by a code.
  - **A paid study freezes its reward per task** in the spec, worked out from the estimated time at 3 TL a minute
    (D-011).
  - **Two new function prefixes:** `reviewer_` for the reviewer app and `staff_` for Hakemli's own staff (`/ops`).
- **Why:** The user wants to see and test the whole loop (sign up, answer, earn, results by age and gender) before the
  company and the advisers are in place. Building it on the existing desk keeps one code path for every audience, and
  the switches keep the hosted project closed until the notice can name a data controller.
- **Not live until:** the company (H-10) and the lawyer's texts (notice, explicit consent, reviewer agreement,
  transfer abroad, retention); the accountant before any payout; Turnstile (H-06); the hosted Auth settings for
  anonymous sign-in and its per-address limit (H-03, H-09). The consent texts in the app are drafts, marked as such,
  version `draft-1`.
- **Changes:** D-010 (open registration before Phase 2), D-013 and D-022 (invite-only accounts: now for the console
  only), D-042 (segments and anonymous tests no longer wait), and the place of public tests in D-008.
- **Approved:** by the user on 2026-11-24 (the plan and its four answers).

## D-047 A published study opens on its results
- **Decision:** `/c/[org]/studies/[id]` shows a published study's results; what the study is (figures, the questions,
  the spec folded away) moves to `/[id]/details`, and `/[id]/results` redirects with its view. One header serves both:
  name, status, form, dataset, audience, answers so far against the tasks times the answers per task (the first
  question's count, the same query the results ask), the one action that matters (the desk for an internal study, the
  links for a link study, else the preview) and the rest as small buttons. A link study's links open in a dialog.
- **Why:** People open a study to see how it is going; the form and the spec took the first screen and were read rarely
  (user feedback, 2026-11-24).
- **Changes:** the overview of `P1A-07` and the tab of `P1A-11` (D-035).
- **Approved:** by the user on 2026-11-24.

## D-048 A click on an item chooses it
- **Decision:** On the desk, where a choice picks between the items (a pair's `a`/`b`, a set's `best_of_n`), clicking
  an item's card answers it, exactly as its key does: with one required question it submits and the next task opens.
  Undo and a short confirmation take a wrong click back. A click no longer zooms an image; a magnifier (`Z` or a
  toggle) does that. Display settings of the desk (magnifier, zoom, lens size, before/after) are kept in the browser's
  `localStorage`, not on the server.
- **Why:** Reviewers expect to click the output they prefer; the answers sat in a panel away from the items, and the
  click zoomed instead (user feedback, 2026-11-26). Display settings are a convenience per browser and need no data.
- **Changes:** `P1A-04`'s click-to-zoom and the "one question, one key" rule now covers a click as well. Tasks
  `P2-09` to `P2-12`.
- **Approved:** by the user on 2026-11-26; immediate submit on click to be discussed with the team later.

## D-049 A ranking waits for a confirm; a graded pair is stored against the item
- **Decision:** A ranking and a best-worst no longer submit on their last press; "Tamam" or `Enter` sends. A scale in a
  pair whose ends name the items (`ab_graded`) is stored as the reviewer meant it about the items: in a pair shown the
  other way round the value is mirrored (`min + max - value`).
- **Why:** Ordering several items needs a moment to check before it is sent (user feedback, 2026-11-26). The graded
  value was stored by screen side, so a flipped pair credited the wrong item.
- **Changes:** simplicity rule 2 no longer covers `rank` and `best_worst`; `P2-03`'s "the last press goes on". Tasks
  `P2-13` to `P2-16`.
- **Approved:** by the user on 2026-11-26.

## D-050 Fewer forms, a layered study page, a connection set up one step at a time
- **Decision:** The study editor offers seven presets: `binary`, `rating` (five points), `ab`, `ab_tie`, `ref_closer`
  (named "Önce / Sonra"), `best_of_n` and `ranking` (`OFFERED_PRESETS`). The rest are hidden from the picker, not
  removed, and nothing is suggested that is not offered: three variants that share cases suggest a `ranking` of them,
  two suggest `ab_tie` (or `ref_closer` with a reference), anything else `rating`; the reference rating is no longer
  suggested. The page is three layers that open and close (name and data, form, who answers), the desk preview and the
  summary last, with the estimated time as its first figure. A form's questions are folded under "Detaylar"; no free
  comment is added there. The response mode, answers per task, groups and seed are not set on the page; a spec that
  names them keeps them. The spec as JSON is not copied, pasted or shown in the console: the command line and agents
  use it. A connection's page is a sequence: the setup steps in the customer's cloud (S3: role, CORS, role address;
  Google Cloud: grant, marker, CORS), each opening once the one before is done, then the check, then a file preview.
  A setup step is done when the person presses "Yaptım, devam" (kept in their browser), when its value is saved (the
  role address) or when the last check got past it. A failed check names its cause and fix in one or two sentences and
  links back to the step that fixes it.
- **Why:** The user's review of the study and connection pages (notes of 2026-11-23, decided 2026-11-28): too many
  forms that repeat each other, too much text, and a setup that showed everything at once.
- **Changes:** `P1A-07`'s "three choices on one page" and its copy and paste of a spec; the presets of D-025 and D-042 stay in
  code but leave the picker. Choosing specific members as the audience, and removing the hidden presets for good, are
  to be discussed (`docs/plan/status.md`, "Follow-ups").
- **Approved:** by the user on 2026-11-28.

## D-051 The console and staff ops get a blue-slate skin; the desk stays the room
- **Decision:** The company console (`/c/[org]`) and staff ops (`/ops`) wear a second skin, `data-skin="console"` on
  their frame, in the spirit of the Tokyo Night editor theme and modelled structurally on a reference app the team
  likes: a "night" (dark) and a matching "day" (light) palette of blue-slate neutrals, one blue for selection, links and
  the primary action, borders instead of shadows on cards, 4 px control corners (6 px panels, 8 px dialogs), and titles
  in the interface face at weight 600 instead of the serif. The theme still follows the system unless the person chose
  one (`hk_theme`, `ThemeChoice`); a skin is the second axis, so there are four looks: paper and room (the default),
  day and night (console). Four tokens are added for the console's navigation: `chrome` (sidebar), `select` (selected
  row), `wash` (hover) and `nav` (selection, link and active text); each has a value in every skin. In the console
  the marker and the primary action are the same blue, selection is blue, the news label is purple, and cards and lifted tabs have no shadow (overlays keep a subtle one). The console's neutrals
  carry a colour of their own, in a narrow band (hue 215 to 250 degrees, at most 45 % saturated), and a test holds
  them to it; paper and room neutrals stay grey under the unchanged test. The sidebar that this skin is made for
  follows in the same decision (see "Sidebar" below).
- **Sidebar:** Console and ops navigation is a left sidebar (shared shell, `apps/web/components/shell/`): the
  organization switcher and a collapse button, Studies, Reports and Panel, then two expandable groups (Data: datasets,
  connections; Settings: members and, for owners and admins, API keys), and at the foot the switch to the reviewer app
  and the account menu. Collapsed it is a 52 px icon rail (only the expand button in its head) (labels become tooltips and stay as accessible names; a group
  icon widens the sidebar and opens the group). A 52 px top bar, as tall as the sidebar's head so their lines meet, shows the trail (organization, group, page). Below `md`
  the sidebar is a native `<dialog>` drawer opened from the top bar. Whether it is collapsed and which groups are open
  is the `hk_sidebar` cookie (`e` or `c`, then `:` and group ids joined by `.`, e.g. `c:data.settings`; parsed strictly
  in `lib/sidebar.ts`), read by the layout so the first paint is right. The in-page tabs of Data and Settings are gone.
- **Why:** The user's request (2026-12-01): the console is a work surface people sit in all day, and the white-and-black
  look of D-045, made for reading results, reads as stark there. The desk is not affected: media must be judged on a
  neutral surround, so the desk, its preview inside the console and the `/dev` galleries are always the grey room.
- **Rules out:** A coloured desk; a skin for the reviewer home, the share app or the login (they keep D-045); `dark:`
  classes (the skin is tokens only, so no component branches on it); blue-tinted neutrals outside the console.
- **Kept from D-045:** the six data colours (their hues are the same in every skin),
  colour never the only sign, hairline borders, the focus ring in ink, the contrast floors (every claim is tested in all
  four looks), the paper and room themselves, serif titles everywhere but the console, and `rounded-lg` as a class
  (only its value changes under the skin).
- **Mechanism:** `packages/ui/src/theme.css`. The default block (`:root, [data-theme], [data-skin='room']`) holds the
  paper and room values; `[data-skin='console']` follows it and holds day and night, mixed by the same `--hk-dark`
  switch. A desk root carries `data-theme="dark"` and `data-skin="room"`, so its tokens are recomputed there whatever
  skin is around it. Corners and title type are variables the utilities read (`--radius-*`, `--hk-radius-panel`,
  `--hk-font-title`, `--hk-title-weight`).
- **Changes:** `docs/design/direction.md` (themes), `docs/engineering/conventions.md` ("UI": rules 1 and 3, tokens,
  corners, titles). Contrast of `dim` and of the day `good` and `bad` was adjusted from the first proposal so every
  floor holds.
- **Approved:** by the user on 2026-12-01, with "inspired by Tokyo Night" and the team's reference app.
- **Amendment, status tones and legibility (2026-12-01):** The user found the night theme hard to read (white text,
  blue everywhere, tables dense) and asked for red, green and similar colours in rows without leaving the palette.
  (1) Text is separated from the blue: night `ink` `#e6e9f2`, `muted` `#9ca3c4`, `line` `#363c55`, `canvas` `#171922`,
  `surface` `#1e2130`; day `ink` `#1e2235`, `muted` `#5a6283`; a test holds ink at least 1.6 times as contrasty as
  muted on a sheet in the console. (2) The rule "green and red are outcomes and nothing else" is replaced, for every
  skin: `good`, `bad`, `warn` and `info` are the *state of a thing* (outcome, health, attention, in progress), always
  with a word or glyph, never decoration; blue is selection, focus, links and the one primary action; data colours are
  chart series. `warn` and `info` are new tokens in all four looks (paper `#8a5a00`, `#0b5f8a`; room `#e0b060`,
  `#7cc8f0`; day `#8a5a12`, `#0b6b8a`; night `#e0af68`, `#7dcfff`). Hue bands are tested (green 80 to 150, red around
  0, amber 25 to 55, cyan 185 to 205; at least 30 degrees between tones; `info` at least 15 degrees from `nav`, the
  blue). The console `accent` (the news label) is now purple (day `#6b3fb3`, night `#bb9af7`), because amber is
  `warn`; paper and room keep theirs. (3) New `Status` (dot and word) and `Badge` tones `warn` and `info`; `TR` takes
  `tone` (`bad` or `warn`, a 6 % tint) and hover is `fill` at 60 %, the keyboard row a full `fill`. In the console a
  table header is `muted` on `line-strong` and links in cells are ink, blue with underline on hover (`CELL_LINK`);
  paper and room keep ink headers through `--hk-th-ink` and `--hk-th-rule`. (4) Mapping: study published good,
  paused warn, draft and closed neutral; import running info, done good, failed bad (row tinted); connection works
  good, failed bad (row tinted), unchecked neutral; share link live good, expired and revoked neutral; slice frozen
  good, draft neutral; panel member active good, requested info; expired member invitation warn; ops quality flags warn.

## D-052 Share link tokens are stored as plaintext so editors can resend them
- **Decision:** `public.share_links.token` now stores the plaintext token (migration 0029). The SHA-256 hash stays alongside it; `share_open` and `private.live_link` continue to use the hash unchanged. `console_reports` returns the token in its JSON so the console can build a copy link. The `token_hash` column remains hidden from members (not in the grant); `token` is readable by any member of the owning org (the existing RLS policy applies).
- **Why:** Editors lost access to a link the moment the creation dialog was closed. Resending meant issuing a new link, which added noise to the recipient list. The user asked for a copy button on the recipient row (2026-12-01).
- **Trade-off accepted:** A service-role database leak now also exposes live tokens. Mitigation: links expire in at most 90 days and can be revoked immediately. Links created before migration 0029 have no stored token; their token is permanently irrecoverable.
- **Rules out:** Reverting to hash-only storage without another migration.
- **Approved:** by the user on 2026-12-01.

## D-053 Panel invite codes are stored as plaintext so admins can copy the join link at any time
- **Decision:** `public.panel_invites.code` now stores the plaintext invite code (migration 0030), following the same pattern as D-052 for share-link tokens. The SHA-256 hash stays in place; `reviewer_panel_join` continues to verify via the hash. `console_panel` returns the code so the console can show it in the invite list and offer a "Copy link" button. The `hash` column remains hidden; `code` is readable by any authenticated member of the owning org (existing RLS applies).
- **Why:** Admins lost access to an invite code the moment the creation dialog was closed. The only workaround was revoking the code and creating a new one. The user asked for the full code and a copy-link button in the invite table (2026-12-08).
- **Trade-off accepted:** A service-role database leak now also exposes live invite codes. Mitigation: invite codes can be revoked immediately and optionally expire. Codes created before migration 0030 have no stored plaintext; the UI falls back to showing the prefix with an ellipsis.
- **Rules out:** Reverting to hash-only storage without another migration.
- **Approved:** by the user on 2026-12-08.
