# Security

Read this before changing authentication, any SQL function, the media route or `apps/share`.

## What we protect

| Asset | Worst case | Main defence |
|---|---|---|
| Customer media, often unreleased | Leak to the public or to another customer | Media never stored by us; signing limited to a study's own keys; short-lived links |
| Tenant data | One company reads another's | `org_id` on every row, RLS, isolation tests |
| Blind integrity | A reviewer learns which model made an output | Hidden fields never sent to the desk; path and watermark checks |
| Reviewer identity and bank data (Phase 1b+) | Exposure of national ID numbers or IBANs | Separate encrypted table, readable only by payout functions |
| Money (Phase 1b+) | Paying fake work; editing balances | Four locks; only functions write; two approvals |
| Result integrity | Stuffed or scripted answers | Quality signals; verified identities; anonymous answers kept apart |

## Tenancy and authorization

- Every tenant table has `org_id not null` and RLS enabled, with policies written against `private.is_member(org_id)`
  and `private.has_role(org_id, role)`.
- Browser-callable functions are in schema `public` and named by audience: `console_*`, `desk_*`, `share_*`, `ops_*`,
  `api_*` for organization keys (below), `reviewer_*` for the reviewer app and `staff_*` for Hakemli's own staff
  (D-046).
  Helpers live in schema `private`, which the API does not expose.
- Default to `security invoker`, so RLS applies. Use `security definer` only when a function must cross RLS on purpose
  (claiming a group, checking a share token, deciding a media permission). Such a function sets `search_path = ''`,
  checks authorization in its first statements, and has `execute` revoked from `public` and granted to named roles.
- A reviewer has no table grants at all. Everything they do goes through `desk_*` functions that return only what is
  theirs.
- The database, not the browser, writes who answered, when, and how long it took.
- Membership comes from the confirmed address in `auth.users`. An invitation is addressed to an e-mail and has no secret
  link; `console_claim_memberships()` turns it into a membership after sign-in. The e-mail claim inside a token is never
  trusted for this.
- Organizations and their e-mail domains are created by us (`ops_*` functions), not from the console.
- What a browser may send the database is checked by the database, whatever checked it before. An import's rows are
  validated again in SQL (`console_import_items`), so a browser running an upload itself can write nothing our server
  would refuse (D-024).

## Sign-in

- A person signs in with a one-time code sent to their address. There are no passwords and no links in the e-mail
  (`infra/email/sign-in-code.html`): a mail scanner would open a link and use it up.
- **Who gets an account.** A trigger on `auth.users` refuses a new account unless the address holds an open invitation
  or is on an organization's domain (`0002_sign_in.sql`). It is a trigger, not an Auth hook, so it holds whichever path
  creates the row, on any version or plan of the Auth service, and the test database runs it.
- **What the page says.** The same sentence for an invited and an uninvited address ("if this address is invited, a
  code arrives"). What it cannot hide: the Auth API itself answers a new, uninvited address with a server error, and
  that API is public by design. The captcha and the service's rate limits make probing it slow; it reveals only that
  an address is expected by some organization.
- After the code is accepted, `/auth/complete` calls `console_claim_memberships()` once and goes on to where the
  person was heading. `next` is accepted only as a path on this site.
- Everything in `apps/web` needs a session unless `isPublicPath` lists it (the sign-in pages; the key API, which takes
  a key instead; the building tools on a development server). A page of an organization the person is not in, or one their role does not reach, answers 404,
  the same as an address that does not exist.
- Sign-out is a form post. It is accepted only from our own pages, judged by `Sec-Fetch-Site`: under our referrer
  policy a browser writes `Origin: null` even on a same-origin post, so `Origin` cannot be the test.

## Organization keys

For the command line and coding agents (D-044, `P2-07`).

- An owner or an admin makes a key in Settings > API keys: a name, `editor` or `viewer`, and calls a day. The key is
  shown once; the database keeps its sha256 and its prefix (`hk_` and 8 characters). A key cannot make a key, and has
  no owner or admin role.
- A key is checked in the database, never in the web server. `api_call(key, function, arguments)` opens the key
  (`api_open`, `security definer`: live, budget left, counted), checks the function against `api_functions()`, a fixed
  list of console functions, refuses an argument the function does not name, and runs it under `authenticated` as the
  key's own member id. `private.is_member` and `private.has_role` count a live key as a member with its role, so RLS and
  every function's own check apply as to a person. The caller's role and claims are put back after the call.
- Codes: `28000` not a live key (malformed, unknown or revoked: one answer for all), `HK429` the day's calls are spent
  (UTC), `42501` a function off the list, `22023` arguments that are not an object, leave out one of the function's
  inputs or name one it does not take.
- `/api/v1/rpc/:fn` and `/api/v1/whoami` read the key from `Authorization: Bearer` and nothing else: no cookie, no
  session, the database's public key (`apiDeps`). A browser never adds that header by itself, so another site's page
  has no credential to borrow, and without CORS headers it cannot read an answer: the routes need no same-site check. Calls are limited per address in each instance (300 a minute), bodies to 1 MB. A log
  line holds the key's prefix, the function and the outcome, never the key or an argument.
- A failed call is rolled back with its count; the per-address limit is what bounds failing calls.
- What a key writes is in the audit log under its member id; making and revoking keys under the person who did it.

## Secrets

- Never in the repository, never in chat, never in logs. Humans type them into `read -s` or a provider prompt.
- Deployed apps hold: the Supabase URL and anon key (public by design), the report vault key, Turnstile keys, and
  nothing that bypasses RLS. AWS access is by OIDC, not by stored keys (the interim `static-dev` source is the one
  exception: it serves only the connection ids on its allow-list and is removed when the broker role exists, H-05).
- Environment variable names start with `HAKEMLI_`; never `AWS_*`, which Vercel reserves.

## Origins, headers, uploaded HTML

- The app origin and the share origin are different registrable domains.
- An uploaded HTML report is untrusted code. It is stored sealed (gzip then AES-256-GCM, bound to its organization and
  slug), served only through a share link, with: a CSP that lists the report's own inline script hashes, `connect-src
  'none'`, media only from the share origin and the bucket origin, and the `sandbox` directive so the document runs in an
  opaque origin. As built (`apps/share/lib/csp.ts`, D-036): `sandbox allow-scripts` without `allow-same-origin`; the
  share origin is named next to `'self'`, which a sandboxed document may not match; the share middleware leaves the
  policy of `/r/<token>` and its media path to the route and sets every other header. A Chrome test proves the report's
  script reads no cookie and no storage of the share origin (`csp.local.test.ts`).
- Every response: `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `frame-ancestors 'none'`;
  share pages add `Cache-Control: private, no-store` and `X-Robots-Tag: noindex`.
- The headers are built once, by `securityHeaders` in `packages/core`, and set by each app's middleware on every
  answer, redirects included. The content security policy starts from `'self'`: scripts run only with the nonce of that
  response (and what such a script loads), the page may call only the Supabase project and the storage hosts, frame only the captcha, and
  nothing may frame it. A setting that is not a bare origin is refused, so configuration cannot add a directive.
  The development server alone gets `'unsafe-eval'` and a websocket. Images, media and fetches may also go to
  `https://*.amazonaws.com` and `https://storage.googleapis.com`, where a signed link to a customer's bucket lands (a
  text part or a waveform reads the file's bytes with `fetch`); this lets an injected image or request reach any S3 host
  or Google Cloud Storage, which is accepted because no script runs without the nonce. A share page names only the hosts
  of its report's buckets.
- Public without an account: the sign-in pages and `/connect/` (the customer's template, which holds nothing of
  anyone's), and the development gallery's synthetic samples under `/dev-media/`. Everything else needs a session.

## Share links

- A token is 32 random bytes in base64url (43 characters). It is stored as plaintext in `share_links.token` (D-052)
  alongside its SHA-256 hash so editors can retrieve and resend a link at any time. Reading the table as an org member
  (via RLS) therefore yields working tokens; a service-role database leak exposes live links for their remaining
  lifetime (at most 90 days). Links created before migration 0029 have no stored token and cannot be recovered.
- A link has an expiry (at most 90 days), can be revoked, and counts opens.
- Unknown, malformed, expired and revoked tokens all get the same neutral 404.
- Link-preview bots get a neutral page with no title and are not counted as opens.
- A link can load only media on its report's allowlist.
- The token is made by the web server and sent to the database in one RPC call; the hash is computed in SQL.
  The share server calls the database only through `share_open` and `share_media_ok`, with the anonymous key; it never
  reads the token column. A link signs at most 600 media objects a minute.

## Personal data

- Collect the minimum. Phase 1a holds only member emails.
- Reviewer demographics (birth year shown as an age range, gender, province, education, occupation) are self-declared,
  used only in aggregate, never shown below five people (D-046). They are copied to `response_segments` when an answer
  is written; no client reads that table, and `console_insight` suppresses any group, or any filter, below five people.
  A breakdown by reviewer address is refused for panel and public studies; a panel names its people by a code.
- A person answering a public link without an account is an anonymous session: no address, never paid, kept apart in
  results. The optional age range and gender they give are the only things known about them.
- Reviewer sign-up and public tests are behind switches (`hakemli_settings`), closed unless set: the hosted project keeps
  them closed until the notice can name a data controller (D-046).
- National ID numbers and IBANs (Phase 1b+) live in a separate table, encrypted at the column level, never returned to
  the console, never logged.
- Data sits in Frankfurt. Under Turkish law that is a transfer abroad and needs the standard-contract step; the
  identity of the data controller must appear in the notice shown to reviewers. Both are open with the lawyer.
- Retention and deletion rules are not written yet (`../plan/open-questions.md`).

## Abuse

See `../product/quality-and-abuse.md` for the layer-by-layer table.

## Checklist for a change

- New table: `org_id`, RLS on, policies, grants, an isolation test.
- New function: right schema and prefix, invoker unless justified, `search_path = ''` if definer, authorization test,
  explicit grants.
- New route: session check first, input parsed with zod, rate limited, no secrets or URLs in logs.
- Anything shown to a desk or share client: confirm no hidden field or variant is in the payload, with a test.

Much of this is checked by tests, so a change that forgets it fails the gate:

| Rule | Test |
|---|---|
| Every public table has RLS on, a select policy, and `org_id` (or a listed reason); API roles hold select only, a visitor nothing | `packages/db/migrations/__tests__/migrations.test.ts`, "the schema as a whole" |
| Every public function is named `console_`, `desk_`, `share_`, `ops_` or `api_`, pins `search_path`, and no visitor may call it; `ops_` is ours only | same |
| A `security definer` function exists only with a written reason in the test's list | same |
| `private` is closed to visitors; members may call only the helpers policies use | same |
| Every public table is named in an isolation test; every public function in a test or a typed wrapper | same |
| Every route handler is listed with its methods; those that act with our credentials or end a session refuse other sites first | `apps/web/app/__tests__/routes.test.ts`; the share app's in `apps/share/app/__tests__/routes.test.ts` (dynamic, through `lib/share.ts` only) |
| A visitor may call only `share_open`, `share_media_ok` and the three `api_` functions, which take a key | `migrations.test.ts`, "the schema as a whole" |
| A key does what its role does in its organization and nothing in another; dead, spent and off-list calls are refused; the caller's role comes back | `packages/db/migrations/__tests__/0019_org_keys.test.ts` |
| The key API reads no session and logs no key or argument | `apps/web/app/__tests__/routes.test.ts`, `apps/web/lib/__tests__/apiRoute.test.ts` |
| An uploaded report runs in an opaque origin: its script reads no cookie and no storage of the share origin | `apps/share/lib/__tests__/csp.test.ts` (the policy), `csp.local.test.ts` (in Chrome) |
| A frozen snapshot holds no reviewer and no text answer | `packages/core/src/insights/__tests__/snapshot.test.ts`, `apps/web/lib/__tests__/snapshotRoute.test.ts` |
| Log lines drop a value that looks like a link, carries a query or names a bucket host (routes log ids and closed codes only, never a key) | `apps/web/lib/__tests__/log.test.ts`, and each route's test |

Accepted on purpose, after the Phase 0 review (`../plan/status.md`):

- `GET /auth/complete` claims open invitations. It changes state on a GET, but it is idempotent and does only what
  signing in does; another site that sends a person there makes them join what they were invited to join.
- `POST /api/media/sign` does not ask for our own page: it only reads, another site cannot read its answer, and the
  session cookie is not sent on a cross-site post.
- The sign-in and sign-out routes have no budget of ours; Supabase Auth limits code requests.
- Budgets live in each server instance's memory, and calls straight to the database's functions have none. An
  organization can load only its own data that way; a shared limiter comes with traffic.
- After the Phase 1a review: `share_media_ok` hands the connection (bucket, region, prefix, role ARN, external id) to
  whoever holds a live link, since the share server signs with it (D-036). The share routes' visitor budget counts the
  address the platform puts first in `x-forwarded-for`; where none is given, only the per-link budget applies.
