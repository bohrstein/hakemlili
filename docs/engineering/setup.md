# Setup

## Prerequisites

The quick start in `README.md` lists the tools with their install commands. In short:

- Node 22 (`.nvmrc`) and pnpm 10 (pinned in `package.json`; `corepack enable` gives the right one). A shell that is
  not interactive does not load nvm: put Node 22's `bin` folder first on its `PATH`.
- PostgreSQL 15 or newer binaries (`initdb`, `pg_ctl`) for the database tests: on the `PATH`, or in the folder
  `HAKEMLI_PG_BIN` names.
- Docker and the Supabase CLI, for the local stack below.
- Only for real media: an AWS SSO profile with read access to a development bucket, or a gcloud login (below).

## First run

```bash
pnpm install
pnpm check      # typecheck, lint and every test; database tests start their own scratch Postgres
```

Then the local stack below, which also writes the apps' `.env.local` files. Set a value by hand only for what the stack
does not give (a real bucket, below): copy the app's `.env.example` to `.env.local` and fill in the names you need.
Never commit a value.

## A local stack

To sign in and use the console on a laptop without the hosted project, run Supabase locally. It needs Docker and the
Supabase CLI; it holds no real data and sends no real mail.

```bash
pnpm local:start      # supabase start, without the services we do not use
pnpm local:migrate
pnpm local:org karaca "Karaca Medya" owner@example.com
pnpm local:env
pnpm dev
```

- The stack is described by `supabase/config.toml`: API on `:55421`, database on `:55422`, caught mail at
  <http://127.0.0.1:55424>. The ports are ours so it can run beside another project's stack.
- `pnpm local:env` (`scripts/local-env.sh`) writes the stack's address and public key, both origins and one fresh
  vault key into `apps/web/.env.local` and `apps/share/.env.local`, leaving any variable already set alone. Or put them
  in by hand: `supabase status` prints the address and the key (the local stack's public one). Leave
  `NEXT_PUBLIC_TURNSTILE_SITE_KEY` empty: the form then shows no captcha.
- Sign in at <http://localhost:3030> with the owner address, read the six-digit code in the mail catcher, enter it.
  An address nobody invited gets the same page and no mail.
- `pnpm local:stop` (`supabase stop`) ends it and keeps its data; `supabase stop --no-backup` also empties it.

### Try Phase 1a locally

From nothing to a study shared by link, with the made-up data in `samples/` and no bucket:

```bash
pnpm install
pnpm local:start
pnpm local:migrate
pnpm local:org deneme "Deneme Şirketi" owner@example.com
pnpm local:switches open
pnpm local:env
pnpm dev
```

1. Open <http://localhost:3030>, enter `owner@example.com`, read the code at <http://127.0.0.1:55424>, enter it.
   A reviewer joins at <http://localhost:3030/r/giris> with any address while the switches are open
   (`pnpm local:switches open`; D-046), and a study's public link (`/t/<token>`) is answered without an account (the
   local Auth service allows anonymous sign-in, `supabase/config.toml`; after changing that file, `pnpm local:stop` and
   `pnpm local:start`). The hosted project keeps both switches closed. Our own staff screens (`/ops`: the quality queue
   and panel requests, `P1B-04`) open for an address that has signed in once and is then made staff with
   `pnpm local:staff <e-mail>`; on the hosted project, `select public.ops_staff_add('<e-mail>')` in the SQL editor.
2. **Veri → Bağlantılar:** add a connection (any bucket name, region and folder: nothing is read from it for text).
3. **Veri → Veri setleri:** create a dataset on it, then **İçe aktar → Bilgisayarımda** and pick
   `samples/destek-yanitlari.jsonl`. Confirm the fields on the **Alanlar** tab.
4. **Çalışmalar → Yeni çalışma:** choose the dataset; the form suggests an A/B of `model-a` and `model-b`. Preview with
   `P`, then publish.
5. **Görev ekranını aç:** answer with the keys (`1`, `2`, ...). A second person: invite them under **Ayarlar → Üyeler**, sign in
   as them in a private window with the code from the mail catcher, and take the same study.
6. **Sonuçlar:** break the results down by `topic`, open the answers behind a bar, download CSV, then **Rapor olarak
   kaydet** and make a link. Open the link (<http://localhost:3031/r/...>) in a private window.
7. **Raporlar:** see the frozen view and its link's opens; revoke it and open it again.

`supabase stop` keeps the data for next time; `supabase stop --no-backup` empties it.

### The same data on every laptop

So that everyone building a screen sees the same thing, one command fills an empty local stack with made-up data:

```bash
pnpm local:start
pnpm local:migrate
pnpm local:env
pnpm local:seed
pnpm dev
```

`pnpm local:seed` (`packages/db/scripts/seed.ts`) makes the organization `demo` and everything in it through the
functions the apps call, acting as each person, so the data is as real as a person's own clicking would make it. It
opens the reviewer sign-up and public-test switches too (`pnpm local:switches open`). It takes a few seconds and prints
what to sign in with. Nothing in it is real: no customer, no person, no file in a bucket, no model's name.

| What | Where |
|---|---|
| People of the company | `owner@example.com`, `admin@example.com`, `editor@example.com`, `viewer@example.com` |
| Our staff, for `/ops` | `ekip@example.com`: the quality queue holds two open flags (too fast, same side), the panel requests three people |
| Reviewers ready to work | `reviewer01@example.com` to `reviewer20@example.com`, on the İzmir panel; the last four have tasks left to answer |
| Reviewers on the way in | `new.reviewer@example.com` (nothing yet), `consented.reviewer@example.com` (consents, no profile), `withdrawn.reviewer@example.com` (withdrew the consent to the profile) |
| Dataset | "Destek yanıtları", from `samples/destek-yanitlari.jsonl`: text only, so no bucket is needed |
| Studies | One in every state (draft, published, paused, closed) and for every audience: the team, the İzmir panel (paid, frozen reward, 20 reviewers), and a public link (answered by eight visitors with no account and three reviewers) |
| Results | By age and gender with groups of five people or more, and groups too small to show (18-24 and 45-54, the two other genders) |
| Earnings | Pending, payable (seven days past, shown payable when the reviewer opens Kazanç) and void for quality |

Sign in at the web origin with any of the addresses and read the code at <http://127.0.0.1:55424>. The codes of the two
panels (`/r/katil/<code>`) and the public link (`/t/<token>`) are printed once, when the seed runs: only their hashes
are stored, so to get new ones make them in the console (**Panel**, and the study's **Bağlantı**).

- It is for a stack with no `demo` yet; run again, it changes nothing. A person who has tried the product already
  keeps their account (`owner@example.com` from "Try Phase 1a locally" is the same account, now also in `demo`).
- To start from nothing, empty the stack (`supabase stop --no-backup`), then run the five commands again. The seed
  never deletes anything.
- The answers are the same on every laptop except for which side of the screen the database shows an item on, which
  is its own coin toss; nobody who is not meant to be flagged is flagged.
- Real media is not in it. A dataset on a real bucket needs the bucket and a manifest that stay outside this
  repository ("A real bucket on a laptop", below); share the manifest through your own private channel.
- A test (`packages/db/scripts/__tests__/seed.test.ts`) runs the seed on a database of its own, so a migration that
  breaks it fails the gate.

### A real bucket on a laptop

The console reads a real development bucket through your own AWS SSO login; nothing is stored.

```bash
aws sso login --profile <your profile>
```

Then add to `apps/web/.env.local` and restart `pnpm dev`:

```
HAKEMLI_BUCKET_SOURCE=sso-profile
HAKEMLI_AWS_SSO_PROFILE=<your profile>
```

In the console, add a connection with the development bucket, its region and a folder that holds files. Its page goes
one step at a time (D-050): through your SSO login no role and no role address are needed, so press "Yaptım, devam" on
each setup step (the CORS one after adding the rule), then run the check and preview an image and a video by path. Without a CORS rule for `http://localhost:3030` the check stops at CORS;
images and video still open. Without `HAKEMLI_BUCKET_SOURCE` the check fails by name and the preview answers 503.

Then the datasets: put a small manifest in that folder whose paths name real files (an image, a video, an audio file
and an inline text), create a dataset on the connection, import the manifest "In the bucket" by its path under the
folder, and open the items. Every part should show; the server log has one line per failed step and nothing else.

### A Google Cloud Storage bucket on a laptop

Google Cloud Storage is read through our reader service account, impersonated from your own gcloud login (D-041); no
key file exists anywhere. Once our Google Cloud project and the reader exist and you may act as it (H-19):

```bash
gcloud auth application-default login
```

Then add to `apps/web/.env.local` (and `apps/share/.env.local` for report links) and restart `pnpm dev`:

```
HAKEMLI_GCS_SOURCE=adc
HAKEMLI_GCS_READER=<the reader's address>
```

In the console, add a connection with the cloud "Google Cloud Storage", the bucket and a folder that holds files. On
its page, run the three commands for the bucket (grant the reader, put the marker file, add the CORS rule for
`http://localhost:3030`), pressing "Yaptım, devam" after each, then run the check and preview a file. Without the marker the check stops at "Marker file";
without `HAKEMLI_GCS_SOURCE` it says bucket access is not set up. S3 keeps working beside it with its own variables. A
manifest may then mix `gs://<bucket>/<folder>/...` addresses with S3 paths in one dataset (D-040).

## Environment variables

Names only. Values are typed by the human into `.env.local` or into the hosting provider's prompt.

| Variable | App | Meaning |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | web | Public by design; RLS protects the data |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | web | Turnstile widget. The secret is configured inside Supabase Auth |
| `HAKEMLI_APP_ORIGIN`, `HAKEMLI_SHARE_ORIGIN` | web, share | Absolute origins, used for links, CORS checks and CSP |
| `HAKEMLI_BUCKET_SOURCE` | web, share | S3's credential source: `oidc-broker`, `sso-profile` or `static-dev`. No default; this or `HAKEMLI_GCS_SOURCE` (or both) must be set |
| `HAKEMLI_GCS_SOURCE` | web, share | Google Cloud Storage's way in: `adc` (a laptop: your gcloud login) or `oidc-federation` (production). Without it Google Cloud Storage connections fail by name |
| `HAKEMLI_GCS_READER` | web, share | Our reader service account's address; also shown to customers in the setup command |
| `HAKEMLI_GCP_WIF_AUDIENCE` | web, share | `oidc-federation` only: `//iam.googleapis.com/projects/<number>/locations/global/workloadIdentityPools/<pool>/providers/<provider>` |
| `HAKEMLI_GCP_ADC_FILE` | local only | `adc` only, optional: where gcloud's login file is, when not in gcloud's own place |
| `HAKEMLI_AWS_REGION` | web, share | Region for STS (`oidc-broker`) |
| `HAKEMLI_BROKER_ROLE_ARN` | web, share | Production credential source (`oidc-broker`) |
| `HAKEMLI_AWS_SSO_PROFILE` | local only | Laptop credential source |
| `HAKEMLI_AWS_ACCESS_KEY_ID`, `HAKEMLI_AWS_SECRET_ACCESS_KEY` | interim | The `static-dev` source; removed when the broker role exists |
| `HAKEMLI_STATIC_DEV_CONNECTIONS` | interim | Comma-separated connection ids the `static-dev` source may serve; every other connection is refused |
| `HAKEMLI_LOCAL_BUCKET`, `HAKEMLI_LOCAL_REGION`, `HAKEMLI_LOCAL_PREFIX` | local tests | A development bucket, its region and a prefix with at least one object, for `pnpm --filter @hakemli/connectors test:local` (also needs `HAKEMLI_AWS_SSO_PROFILE`) |
| `HAKEMLI_SUPABASE_URL`, `HAKEMLI_SUPABASE_ANON_KEY` | share | Server-side only; the share app has no client Supabase code and calls only `share_open` and `share_media_ok` with the anonymous key |
| `HAKEMLI_CHROME` | local tests | Chrome for `pnpm --filter @hakemli/share test:local` (the report sandbox in a real browser); defaults to the macOS path |
| `HAKEMLI_VAULT_KEY` | web, share | 32 random bytes, base64 (`openssl rand -base64 32`). The web server seals an uploaded report with it, the share server opens one; the same value in both, server only. Enter it through `vercel env add` prompts, never in chat. Changing it makes every published report unopenable until it is uploaded again |
| `HAKEMLI_TEST_DATABASE_URL` | tests | Points database tests at an existing Postgres instead of the scratch one |
| `HAKEMLI_PG_BIN` | tests | The folder with `initdb` and `pg_ctl` when they are not on the PATH |
| `HAKEMLI_LOCAL_DATABASE_URL` | local only | The local Supabase database for `pnpm --filter @hakemli/db local:migrate` and `local:org`; a non-local address is refused |

Never name a variable `AWS_*`: Vercel reserves those.

## Human-only steps

Agents prepare these and ask; they do not perform them. Status is tracked in `../plan/status.md`.

| Id | Step | Needed by | Notes |
|---|---|---|---|
| H-01 | Write down code transfer and ownership with hubx management | Moving any hubx code or data out of hubx accounts | Does not block development inside hubx accounts |
| H-02 | Buy the domains: one for the app, one for share | First deploy | `hakemli.com` was free on 15 November 2026 |
| H-03 | Create the Supabase project in Frankfurt and set up Auth (steps below) | Real sign-in | Until the company exists, inside hubx's Supabase organization |
| H-04 | Create Vercel projects `web` and `share` in `fra1`; enter environment variables | First deploy | Paid plan; Hobby forbids commercial use |
| H-05 | AWS: an account that will persist; OIDC provider and broker role | `P0-07` going to production | Needs IAM admin rights; the developer SSO role could not create IAM users before. Files: `infra/broker-trust.json` and `infra/broker-permissions.json` (fill the placeholders, verify against the Vercel page named in `../architecture/bucket-access.md`); customers get `infra/customer-role.cfn.yaml` and `infra/bucket-cors.json` |
| H-06 | Create the Turnstile site and keys (steps below) | Real sign-in | |
| H-07 | Verify a sending domain with the SMTP provider | `P0-06` beyond the team's own addresses | |
| H-08 | Run the factory export that produces the rows for the manifest converter | `P0-10` | Read-only on the factory side |
| H-09 | Apply migrations to the hosted project | Every schema change | Paste each file of `packages/db/migrations`, in order, into the SQL editor and run it. Every file can be run again safely |
| H-10 | Found the company; first meeting with the accountant and the lawyer | Phase 1b | Questions in `../plan/open-questions.md` |
| H-11 | Trademark attorney review of the name | Before any brand spend | |
| H-12 | Call Pluxee sales | Phase 2 payout stage | |
| H-13 | Recruit 30 reviewers in İzmir | Phase 1b | Invite codes, in-person onboarding |
| H-14 | Create the first organization: `select public.ops_org_create('<slug>', '<name>', '<owner e-mail>');` and, if wanted, `ops_org_add_domain` | `P0-06` | In the SQL editor, after the migrations are applied. The owner joins by signing in |
| H-15 | Export the old Review Desk's reviews and UGC picks for the timing baseline (steps below) | `P0-11` | Read-only: two buttons in the old app, or one `select` in its SQL editor. The files hold reviewers' addresses: keep them outside this repository |
| H-18 | The cutover from the old Review Desk and eval-share (`cutover.md`): pick the day, export, invite the reviewers, apply the migration with the service role key, and run one real study in Hakemli | `P1A-14` | Needs H-03, H-04, H-08, H-09, H-14 and H-17 first; H-01 if anything leaves hubx's accounts |
| H-19 | Google Cloud: a project that will stay, our reader service account, and permission for the operator to act as it (steps below) | `P1A-17` on a laptop | No role on any project for the reader itself: customers grant it on their buckets |
| H-20 | Google Cloud: a workload identity pool and provider for Vercel, allowed to act as the reader (steps below) | `P1A-17` in production | After H-04 and H-19 |

### H-19 and H-20: our side of Google Cloud Storage

Names in angle brackets are yours to choose; nothing here is a secret. H-19, once:

```bash
gcloud projects create <project-id>
gcloud services enable iamcredentials.googleapis.com sts.googleapis.com iam.googleapis.com --project=<project-id>
gcloud iam service-accounts create hakemli-reader --project=<project-id> --display-name="Hakemli reader"
gcloud iam service-accounts add-iam-policy-binding hakemli-reader@<project-id>.iam.gserviceaccount.com \
  --member=user:<your Google account> --role=roles/iam.serviceAccountTokenCreator
```

`HAKEMLI_GCS_READER` is then `hakemli-reader@<project-id>.iam.gserviceaccount.com`. The reader gets no role in our
project; a customer grants it Storage Object Viewer on their bucket. Never create a key for it.

H-20, for production: a workload identity pool whose OIDC provider is Vercel's issuer for the team
(`https://oidc.vercel.com/<team>`, audience `https://vercel.com/<team>`), with an attribute condition that admits only
the production environments of the web and share projects, and the role `roles/iam.serviceAccountTokenCreator` on the
reader for those two subjects. `HAKEMLI_GCP_WIF_AUDIENCE` is the provider's full name. Vercel documents the Google Cloud
side in "Connect to Google Cloud Platform"; read it before applying, as the AWS steps say for theirs.

### H-15: the exports for the timing baseline

The old app makes both files itself; nothing in it changes.

1. Sign in to the deployed Review Desk. On **Insights**, press **Export JSON**: `reviews-<date>.json`.
2. Open the UGC stacks page (`/ugc/stack`). For each of sure, maybe and no, press **JSON** beside "All … in this
   stack": three `ugc-<stack>-<date>.json` files.
3. Optional, and better: the app's review export has only the last save of each clip. The first save makes a clip
   that was edited later count at the right time. In the old project's SQL editor run this read-only query and
   download the result as CSV:

   ```sql
   select r.reviewer, r.video_id, v.status, r.verdict, r.focus_points, r.notes, r.created_at, r.updated_at
   from public.reviews r join public.videos v on v.id = r.video_id;
   ```

4. Put the files in one folder outside this repository (for example `~/Downloads/hakemli-timing/`) and run, from the
   repository:

   ```bash
   pnpm --filter @hakemli/timing-baseline baseline ~/Downloads/hakemli-timing/*
   ```

   It writes `docs/plan/timing-baseline.md` and prints one line per file. It refuses files inside the repository.
   An agent may run this step on files you put there; it must not make the exports itself (AGENTS.md, rule 9).

### H-03, H-06, H-09, H-14 in order: from nothing to a first sign-in

1. **Project (H-03).** Create a Supabase project in the Frankfurt region. Copy its URL and its `anon` public key into
   the `web` project's environment as `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. The service-role
   key is never given to an app.
2. **Migrations (H-09).** In the SQL editor run each file of `packages/db/migrations` in order (`0001_tenancy.sql` to
   the last one).
3. **Auth settings (H-03).** Under Authentication:
   - Sign-in providers: Email on; "Confirm email" on; leave "Allow new users to sign up" on (the database gate decides
     who gets an account).
   - Email OTP length 6, expiry 600 seconds.
   - Email templates: paste the body of `infra/email/sign-in-code.html` into both "Confirm signup" and "Magic Link",
     with the subject "Hakemli giriş kodunuz". The template must show `{{ .Token }}` and no link.
   - URL configuration: Site URL is the app origin.
   - SMTP (H-07): a provider of your own before inviting anyone outside the team; the built-in sender is limited to a
     few mails an hour and to the project's own members.
4. **Turnstile (H-06).** In Cloudflare create a Turnstile widget for the app's host name. Put the site key into the
   `web` environment as `NEXT_PUBLIC_TURNSTILE_SITE_KEY`. In Supabase, Authentication > Attack protection, enable
   captcha, choose Turnstile and enter the secret key there (it goes nowhere else).
5. **First organization (H-14).** In the SQL editor:
   `select public.ops_org_create('<slug>', '<name>', '<owner e-mail>');`
   The owner then signs in with that address and becomes the owner. To let everyone on a company domain in as viewers:
   `select public.ops_org_add_domain('<organization id>', '<domain>');`
6. **Check.** Sign in with the owner address; try an address nobody invited (same page, no mail, no account); look at
   the response headers of the sign-in page.

## Accounts and ownership

Until H-01 and H-10 are done, every account (Supabase, Vercel, AWS, domains) is opened inside hubx's organizations or in
a way that can be transferred. The AWS account that holds the broker role must be the permanent one from the start:
customers' trust policies name its account id.
