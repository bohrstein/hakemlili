# apps/web: guide for agents

The Next.js 15 app (App Router) that holds every screen of Hakemli except report links. The root `AGENTS.md` still
holds; this file is what is specific here. Rules: `docs/engineering/conventions.md` ("React and Next", "UI", "Text and
i18n"), `docs/product/surfaces.md` (routes and roles), `docs/architecture/security.md`. It points at them and does not
repeat them.

## The areas

| Route | Who | Page asks for |
|---|---|---|
| `/c/[org]/...` | A company's members: data, studies, results, reports, panel, settings | `requireOrg(slug, { min })` |
| `/d/[study]/...` | Anyone who takes a study: the desk | `requireUser()` |
| `/r/...` | Reviewers (D-046): home, profile, earnings, join a panel; its door `/r/giris` is public | `requireReviewer()` |
| `/t/[token]` | A study's public link, with or without an account (D-046). On this origin, not on the share app | nothing |
| `/ops/...` | Our own staff: the quality queue and panel requests | `requireStaff()` |
| `/api/v1/...` | The key API: a key in the header, never a session | `apiDeps()` |
| `/dev/ui`, `/dev/forms`, `/dev/desk` | Development tools; a production build answers 404 | |

`middleware.ts` runs first: it keeps a session fresh and puts the security headers and a nonce on every answer.
Everything is closed unless `lib/paths.ts` lists it as public (`PUBLIC`). `lib/session.ts` holds the `require*` helpers.

## Rules that bite here

1. **A new route or page is a decision, and `app/__tests__/routes.test.ts` makes you take it.** Route handlers (methods,
   `fromOurOwnPage` for anything that acts with our credentials, `force-dynamic`), console pages (the least role) and the
   desk, reviewer, public-test and staff pages each have a table in it, and the last four also a list of what they may
   import from `@hakemli/db`. A page asks for access itself, even when its layout already does. Add to a list only when
   the page really fits it: the reviewer pages never call a `console_*` function, the desk never reads a variant.
2. **The database is called through the typed wrappers of `@hakemli/db` only**: `serverSupabase()` on the server,
   `browserSupabase()` inside a TanStack Query hook. A `DbError` is shown as ``t(`errors.${code}`)``.
3. **Every sentence is in a catalog**: `messages/tr.json` and `messages/en.json`, with the same keys and arguments
   (`i18n/__tests__/catalogs.test.ts`). Turkish is complete, English may be rough. Keys are typed, and a lint rule
   refuses text in JSX. Turkish words follow `docs/product/glossary.md`. There is no locale in the URL. `/dev/*` is
   exempt and in English.
4. **The look is tokens and `@hakemli/ui`.** No colour written by hand, no `dark:` class, no `lucide`, no `next/image`
   for a customer's file. Customer media is a plain `<img>`, `<video>` or `<audio>` pointed at `/api/media`; the bytes
   never pass through this server. Read `packages/ui/AGENTS.md` before touching a base component.
5. **Forms** are `method="post"`. A key is bound with `lib/useKey.ts` and shown with `kbd`. A filter is in the URL.
6. **Everything on a screen is looked at in the browser**, at desktop and at 375 by 812, in both themes, before you call
   it done. Pages are not covered by snapshot tests.

## Running it on a laptop

`pnpm local:start`, `pnpm local:migrate`, `pnpm local:env`, `pnpm local:seed`, `pnpm dev` (`docs/engineering/setup.md`,
"A local stack"). The web app is on 3030 and the share app on 3031: both origins are written into `.env.local`, so the
ports stay. Auth sends a person to the configured origin, so **sign in on `http://localhost:3030`**: the same page on
`127.0.0.1` loses the session. The sign-in code is in the mail catcher at <http://127.0.0.1:55424>. Values live in
`.env.local` (ignored); `.env.example` lists names only.
