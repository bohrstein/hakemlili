# Cutover from the old Review Desk and eval-share

The day hubx stops using the two old apps and works in Hakemli only (task `P1A-14`). Every step that touches the old
systems, a hosted project or a real address is a person's (AGENTS.md, rules 9 and 10); an agent prepares and checks.

**Since D-039 the old data is not migrated.** The cutover is the first table below (the hosted project, deploys and the
real bucket), uploading the report and the team's first real study; the export and migration steps ("On the day", 2
to 5) are kept only in case that decision changes.

## Before the day

| Done | Step | Who | Notes |
|---|---|---|---|
| [ ] | The hosted project, its migrations and sign-in (H-03, H-06, H-09) and the two Vercel projects (H-04) exist | Operator | `setup.md` |
| [ ] | `HAKEMLI_VAULT_KEY` is set in both Vercel projects, the same value | Operator | `vercel env add`, never in chat |
| [ ] | hubx's organization exists (H-14) and its connection to the bucket passes the check | Operator | |
| [ ] | hubx's clips are imported as one dataset, external ids equal to the old video ids (`P0-10`, needs H-08) | Operator | The migration finds items by external id |
| [ ] | The real-bucket check passes (H-17), with the prepared report playing a clip through a share link | Operator | Proves media in the desk and on the share origin |
| [ ] | Code transfer is written down (H-01), if anything leaves hubx's accounts | hubx | Does not block a cutover inside hubx's accounts |
| [ ] | The cutover day is chosen and announced; from that day the old apps take no new work | hubx | |

## On the day

1. **Stop new work in the old apps.** Tell the team; nobody reviews or picks in the old Review Desk after this moment.
   Nothing in the old project is changed by us (AGENTS.md, rule 9).
2. **Export, read-only, into a folder outside the repository** (the files hold reviewers' addresses):
   - reviews: the old Insights page, "Export JSON"; for first-save times, the SQL editor:
     `select video_id, reviewer, verdict, focus_points, notes, v.status, r.created_at, r.updated_at from reviews r join videos v on v.id = r.video_id`
     exported as CSV;
   - groups: `select letter, position, video_id from review_group_items order by letter, position` as CSV;
   - picks: each UGC stack's "Export JSON", or `select video_id, pick, picked_by, picked_at from ugc_picks` as CSV;
   - UGC groups, if they should come along: `select number, position, video_id from ugc_group_items order by number, position`.
3. **Make the plan** (no network):
   ```bash
   pnpm --filter @hakemli/migrate-review-desk migrate plan ~/cutover/reviews.csv ~/cutover/groups.csv ~/cutover/picks.json --out ~/cutover/plan.json
   ```
   It prints each study's tasks, groups and responses, how many reviewers must be members, and what was left out
   (reviews without a verdict were not judged in the old app either). It refuses a path inside the repository.
4. **Invite every reviewer it names** to hubx's organization in the console (Settings, Members), and wait until they
   have signed in once: a response is written for a member only.
5. **Apply it** with the service role key in your own shell:
   ```bash
   export SUPABASE_URL=https://<project>.supabase.co
   read -s SUPABASE_SERVICE_ROLE_KEY && export SUPABASE_SERVICE_ROLE_KEY
   pnpm --filter @hakemli/migrate-review-desk migrate apply ~/cutover/plan.json --org <org id> --dataset <dataset id> --report ~/cutover/report.md
   ```
   Each study is written whole or not at all, then counted back. The report sets every count of the exports beside the
   database's; it holds no address and can be kept with these notes. The command fails unless every count is equal.
   Running it again refuses a study already written (its slug); `--prefix` on `plan` gives a trial run its own slugs.
6. **Reports:** upload the prepared hubx report in the console (Reports), make a link per current recipient, and
   send the new links. The old eval-share links stop when the old deployment is retired; until then the operator may
   revoke them with eval-share's own `pnpm share revoke`.
7. **Look in the console:** the three migrated studies are closed and show their results; the review study's board
   shows the old groups.

## After the day

| Done | Step | Who |
|---|---|---|
| [ ] | hubx's team sets up an A/B study without help, finishes it with its own team, and shares the result by link | hubx |
| [ ] | The old Review Desk and eval-share are used read-only, then retired; their repositories stay as reference | hubx |
| [ ] | The count report is kept; `status.md` records the cutover | Operator |

## What the migration writes

| Old | New study (slug) | Form | Mode |
|---|---|---|---|
| Reviews of generated clips, the A-Z groups | `review-desk-incelemeler` | `binary` + free tags (the old focus points) + notes | independent, groups 1-26 |
| Reviews of failed attempts | `review-desk-basarisizlar` | `classify`: justified (▲), unjustified (▼) + tags + notes | independent |
| UGC picks | `review-desk-ugc-secimler` | `classify`: sure, maybe, no | shared, one decision per clip |

Every response keeps its reviewer and its old time; time on task was not recorded and is stored as 0, with
`client = {"migrated": "review-desk"}` so timing medians can leave it out. Each study is closed once written.
