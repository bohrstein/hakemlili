# Surfaces

Four places, one desk. The company sees in preview exactly what a reviewer sees, because it is the same component.

## The surfaces

| | Console | Desk | Reviewer home | Share page | Ops |
|---|---|---|---|---|---|
| Path | `apps/web`, `/c/[org]/...` | `apps/web`, `/d/[study]/...` | `apps/web`, `/r/...` | `apps/share` | `apps/web`, `/ops/...` |
| Who | Company members | Whoever holds an assignment | Panel reviewers | Link holders | Us |
| Phase | 0 | 1a | 1b (built early, D-046) | 1a (reports); public tests are on the app origin, `/t/...` (D-046) | 1b |
| Device | Desktop first | Desktop and keyboard in 1a; phone first in 2 | Phone first | Both | Desktop |
| Language | Turkish; English with the second company | Language of the study | Turkish | Language of the study | Turkish |
| Sees | Data, forms, results, budget | Only the assigned task | Own tasks and earnings | Only that report or test | Quality queue and panel requests (`P1B-04`); payouts later |
| Never sees | Reviewer identity (segments only) | Variant, others' answers, budget | Other reviewers, company budget | Anything else | Customer media beyond what a check needs |

## Console navigation

The console is navigated from a left sidebar (D-051). Studies, Reports and Panel are rows; Data and Settings are expandable groups whose pages (Datasets, Connections; Members, API keys) are reached from them, so their pages carry no tabs of their own. The switch to the reviewer app and the account menu sit at the foot of the sidebar.

| Section | Route | Contents | Phase |
|---|---|---|---|
| Home | `/c/[org]` | Running studies, things needing attention (until then the address opens Data > Datasets) | 1a |
| Data | `/c/[org]/data` | Two pages: Datasets (opens here; a dataset has four tabs: items, fields, slices, imports) and Connections. Slices arrived in 1a (`P1A-05`) | 0 |
| Studies | `/c/[org]/studies` | List (filtered by state), new study (`/new`, `?from=<study>` to duplicate), and per study (`/[id]`): a draft opens in the editor; a published study opens on its results (D-047) under one header with its answers so far, the way to its desk or its links, preview, pause, close, duplicate and copy as JSON; its definition (`/[id]/details`): figures, what reviewers are asked and the spec folded away (`P1A-07`); the results (`P1A-11`, the old `/[id]/results` redirects): a card per question, one breakdown and the filters in the address, the answers behind every number, CSV and JSON; editors freeze the view into a report (`P1A-13`). Progress, Quality and Responses come later | 1a |
| Reports | `/c/[org]/reports` | Frozen results, uploaded HTML reports, share links. As built (`P1A-12`, `P1A-13`): frozen results views, labelled with their study, and upload an HTML report (title, slug, media connection), a link per recipient (1 to 90 days; its address shown at creation and retrievable from the recipient row at any time for links made after migration 0029), state, opens and last opening per link, revoke, take down. Any member sees them; editors and up act | 1a |
| Panel | `/c/[org]/panel` | The company's own reviewers and invite codes. As built (`P1B-03`): panels with how many people each has; a panel's people by code (`R-` and four characters, never an address), its codes by prefix, a new code shown once with its link `/r/katil/<code>`, revoke, take a person out | 1b |
| Billing | `/c/[org]/billing` | Balance, holds, movements, invoices | 1b |
| Settings | `/c/[org]/settings` | Two pages: Members (roles and invitations; every member sees it) and API keys (owners and admins only; `P2-07`, D-044): the organization's keys with role, today's calls of the day's limit, last use and who made them; make a key (name, role, calls a day; its value shown once), revoke one. The audit log screen later (the log is kept from Phase 0) | 0 |

## Roles in a company

| Capability | owner | admin | editor | viewer |
|---|---|---|---|---|
| Read datasets, studies, results | yes | yes | yes | yes |
| Take internal studies on the desk | yes | yes | yes | yes |
| Create and edit connections, datasets, slices, studies | yes | yes | yes | no |
| Publish, pause, close a study | yes | yes | yes | no |
| Create and revoke share links | yes | yes | yes | no |
| Manage members | yes | yes | no | no |
| Make and revoke API keys (a key gets editor or viewer) | yes | yes | no | no |
| Billing; delete the organization | yes | no | no | no |

A user can belong to several organizations and can also be a panel reviewer. The shell shows one switch between "company"
and "reviewer" modes; data never mixes.

## How the difference is managed

- **One desk package.** Form definition, rendering, keymap and answer validation live in `packages/forms` and
  `packages/core`. The desk runs in three places: assigned tasks, console preview, and (Phase 2) public tests.
- **Separate chrome, shared tokens.** Console and reviewer home are different route groups with their own navigation
  and density. Colours, type and base components come from `packages/ui`.
- **Authorization in the database.** Two families of functions: `console_*` for members, `desk_*` for task takers.
  A reviewer session cannot call `console_*`. Blind fields are not in any `desk_*` result. An organization key reaches
  a list of `console_*` functions through `api_call`, as a member of its role (D-044); never a `desk_*` function.
- **Preview.** Every study has "Preview as reviewer". It renders the real desk on real items and writes nothing.
  As built (`P1A-07`): the database plans the first tasks of the spec on screen (`console_study_preview`, at most 20,
  the editor asks for 12) and sends each as the desk will receive it, without variant, case or hidden field. In the
  editor the desk sits under the form and follows it as it is edited; it takes the keyboard only while it has the focus.
  `P` opens it full screen (the only way on a phone) and Escape closes it. A published study is previewed on its frozen
  slice.

## The desk of a study

As built (`P1A-09`, D-033), in the room (always dark), for any member of the study's organization:

| Route | Contents |
|---|---|
| `/d/[study]` | The board: a strip of cells per group (the reviewer's own answers in independent mode, the live decisions in shared mode), who holds each group, "continue" (the reviewer's unfinished group, else the first free one), give back. A letter opens its group, the arrows move, `Enter` opens. A study without groups shows its progress and the way into its queue |
| `/d/[study]/g/[n]` | A group run: the group is taken (or continued), the desk opens on the first task without an answer, every answer is written as it is given. `G` or `Esc` goes back to the board; the end offers the next group |
| `/d/[study]/q` | The queue of a study without groups: tasks are handed out in batches of 20; the end offers the next batch |

The desk's pages and components read through the `desk_*` functions only (a test refuses any other import from the
database package), and its media through the media route under the task.

## Desk rules that every surface inherits

See `forms.md` for the full list. The essentials: one task is one screen; one required question means one key press
submits; the keymap is generated from the form and shown on screen.

## Sign-in

- Email one-time code (not a magic link: mail scanners consume links). No passwords.
- A user can sign in only if invited to an organization or matched by an organization's email domain.
- Turnstile on the sign-in form from Phase 0.
- Panel reviewers register with an invite code (Phase 1b); open registration with phone verification comes in Phase 2.

## Reviewer app (D-046)

As built (`P1B-01`): `/r/giris` is the reviewer door, public, the same code sign-in as the console's with the reviewer
door asked for; anyone may open an account there while `reviewer_signup` is open. Every other page of `/r` needs an
account (an anonymous session of a public test is sent to the door) and sits in the reviewer frame: phone first, with
Görevler (`/r`), Kazanç (`/r/kazanc`) and Profil (`/r/profil`) at the bottom on a phone and as pills in the header from a
tablet up. A visitor without a session who asks for a page of `/r` is sent to its door, not the console's. The home page
sends a member to their organization and anyone else to `/r`. The account menu is the one switch between the two modes:
"Reviewer uygulaması" in the console, "Şirket konsolu" in the reviewer app for a member. Signing out from the reviewer
app lands on its door. The reviewer app reads through `reviewer_*` functions only (`app/__tests__/routes.test.ts`).

As built (`P1B-03`): `/r` lists the published studies of the panels the person is in, with the tasks left for them, and
the way into each one's desk (a person who is not ready sees them but cannot start); then their panels with their code
and state, and a field for a code. `/r/katil/<code>` shows the code and joins its panel when asked; every code that
opens nothing gets one answer. A panel study is taken on the same desk as an internal one.

## Ops (our staff)

As built (`P1B-04`): `/ops` is for Hakemli's own staff (`private.staff`, added by the service role); anyone else signed
in gets a 404, as for an organization they are not in, and a visitor without a session is sent to sign in. Desktop, two
places as pills: Kalite (`/ops/kalite`), the open quality flags oldest first with the signal, the study and its
organization, the reviewer's address and the earning, each dismissed or confirmed (confirming asks first: it voids the
earning); Panel başvuruları (`/ops/paneller`), the people waiting to join a panel that asks for approval, with their
address, readiness and profile bands, each approved or rejected. Every decision is audited in the organization it
touches. The pages read through `staff_*` functions only (`app/__tests__/routes.test.ts`). Payout batches and balances
come with `P1B-06`.

## Public link (D-046)

As built (`P1B-12`): `/t/<token>` needs no session. It names the study, who asks and how long it takes, says that one
must be over 18 and that answering without an account is not paid, and lets the visitor in with their account (the
reviewer door, back to the link) or without one (an anonymous session, behind Turnstile where it is set up). An
anonymous visitor may then give an age range and a gender, or skip; the desk is the same desk. On the study's board an
anonymous visitor is offered to keep their answers by taking an address: the reviewer door then confirms the address
with a code (`updateUser` and `email_change`), and they stay the same person. Every token that opens nothing gets one
page. In the console a link study's header opens its links in a dialog, which lists them (prefix, how many opened, the cap), makes one (shown
once, as the full address) and revokes one; the editor offers "Bağlantı" as an audience.
