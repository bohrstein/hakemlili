# Architecture overview

## Components

```
 browser: company        browser: reviewer        browser: link holder
        |                        |                         |
        v                        v                         v
 +--------------------------------------+      +------------------------+
 | apps/web  (Vercel)                   |      | apps/share  (Vercel)   |
 |  /c console   /d desk   /r   /ops    |      |  /r/<token> reports    |
 |  /api/media   /api/imports           |      |  later: public tests   |
 +-----------+--------------+-----------+      +-----------+------------+
             | user session |  Vercel OIDC                 | anon key + token
             v              v                              v
 +------------------------+   +------------------+   +------------------------+
 | Supabase               |   | broker role      |   | Supabase (same project)|
 |  Auth, Postgres + RLS  |   | our AWS account  |   |  share_* functions     |
 |  SQL functions, Cron   |   +--------+---------+   +------------------------+
 +------------------------+            | AssumeRole + ExternalId
                                       v
                             +-------------------------+
                             | customer's read-only    |
                             | role -> customer bucket |
                             +-------------------------+
                                       ^
        browser fetches media directly | with a signed link (<= 1 hour)
```

- **Data** lives in one Supabase project (Frankfurt). Business rules and authorization live in Postgres: row-level
  security plus SQL functions. A later mobile app calls the same functions.
- **Media** lives in the customer's bucket. `apps/web` checks permission, signs a link, redirects. Bytes go from the
  bucket to the browser.
- **No deployed app holds a service-role key.** Browser and server code act with the user's session; anonymous share
  pages use the anon key and token-checked functions; scheduled work runs inside Postgres.

## Origins

| Origin | Serves | Why separate |
|---|---|---|
| App (for example `hakemli.com`) | Console, desk, reviewer home, ops | Holds user sessions |
| Share (for example `hakemli.app`) | Report links; public tests on their own hostname in Phase 2 | A link page must never see an app session |
| Uploaded HTML reports | Served by `apps/share` with a `sandbox` Content-Security-Policy, which gives the document an opaque origin | A customer's script must not reach any session or storage |

Domains are not bought yet; names in this table are examples.

## Request paths

| Path | Steps |
|---|---|
| Console read | Browser -> Supabase with the user's session -> RLS-protected select or a `console_*` function |
| Take a task | Desk -> `desk_queue` returns tasks with visible fields only -> desk asks `/api/media` for links -> browser loads media from the bucket -> `desk_submit` writes the response; the database stamps author, time and duration |
| Media link | `/api/media` checks the session, asks the database whether this user may read this key in this context, obtains temporary credentials (OIDC -> broker -> customer role), signs, redirects with `Cache-Control: private, max-age=300` |
| Import | From the bucket: the console opens an import (`/api/datasets/<id>/imports`) and asks `/api/imports/<id>/step` until done; each step, a Vercel function because AWS credentials exist only there, reads one range of the manifest and calls `console_import_items`. From the person's computer: the browser reads the file and runs the same steps against the database itself. Either way the database checks every row again (D-024) |
| Share link | `apps/share` hashes the token, calls `share_open`, decrypts the sealed report, serves it with a per-report CSP |

## Where code runs

| Work | Runs in | Reason |
|---|---|---|
| Authorization, assignment, submission, insights | Postgres functions | One implementation for web and later mobile |
| Bucket listing, reading a manifest in the bucket, link signing | Vercel functions in `apps/web` | The only place with AWS credentials. An uploaded manifest is read in the browser and never reaches us |
| Scheduled jobs: rollups, quality scores, report freezing | Supabase Cron and Queues | No key outside the database |
| Pure logic: forms, keymaps, dealing, stats, validation | `packages/core`, both in browser and server | Testable without I/O |

## Environments

| Environment | Database | Buckets | Notes |
|---|---|---|---|
| Local | Scratch Postgres for tests; a personal Supabase project or `supabase start` for the app | A dev bucket through an AWS SSO profile or a static dev key | Never production data |
| Preview (Vercel) | A staging Supabase project once money is involved; before that, none | Cannot assume the broker role: its trust policy accepts only production | No secrets in preview |
| Production | The production Supabase project | Customer roles through the broker | Region `fra1` on Vercel, Frankfurt on Supabase |

## Stack

Use the versions already proven in Review Desk; upgrade on purpose, not by accident.

| Piece | Version | Notes |
|---|---|---|
| Node | 22 | `.nvmrc` |
| pnpm | 10 | Workspaces |
| TypeScript | 5.9, strict | No `any` without a comment saying why. TypeScript 7 exists; the lint tooling does not support it yet |
| ESLint | 10, flat config | `typescript-eslint`, the Next plugin, React hooks rules, package-boundary bans |
| Next.js | 15.5 | App Router |
| React | 19 | One copy for the whole workspace |
| Tailwind CSS | 4.3 | Tokens in `packages/ui/src/theme.css`; the default colour palette is removed |
| TanStack Query | 5 | Client data |
| zod | 3.25 | Every external input is parsed |
| Vitest | 3.2 | `jsdom` only where a test needs it |
| Supabase | `supabase-js` 2, `@supabase/ssr` 0.6 | |
| AWS SDK | v3 (`client-s3`, `s3-request-presigner`, `client-sts`, `credential-providers`) | Server only, in `packages/connectors` |
| i18n | `next-intl` 4 | Turkish first; no locale in the URL |
| UI helpers | `clsx`, `tailwind-merge`, `@phosphor-icons/react` | Class names and the one icon family. No component library: dialog, select, segmented control and toast use the browser's own elements |
| Fonts | Bricolage Grotesque, Geist, Geist Mono | Through `next/font`; the look is in `../design/direction.md` |

## Observability

Error tracking and product analytics use free tiers at first (decision on vendors is open). Every money or permission
change writes to `audit_log`. Vercel function logs must never contain signed URLs, tokens or personal data.
