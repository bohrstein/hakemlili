# Quality and abuse

A system that pays people and lets anonymous visitors vote is attacked from two sides: fake accounts collecting
earnings, and stuffing of public results. Protection is not one gate; every layer has its own.

Principle: **money goes only to a verified person; anonymous participation is measured but never paid.**

## Quality signals

| Signal | How | Phase |
|---|---|---|
| Time on task | The server measures the time between issuing a task and receiving its answer. It cannot see playback (the file does not pass through us), so playback events reported by the browser are checked against this time. As built (`desk_submit`): from the later of the task's issue and the reviewer's previous answer in the study, since a group's tasks are issued at once | 1a (measured), 1b (enforced) |
| Minimum view time | Answers stay locked until `minViewMs` has passed | 1a |
| Gold tasks | Tasks with a known answer mixed into the stream | 1b |
| Consistency repeat | The same pair shown again in the opposite order | 1b |
| Same-side pattern | Always choosing the left (or right) item. Meaningful because side order is random. As built (`P1B-04`): at every twelfth pick of a pair, eleven or twelve of the person's last twelve on one side; a tie is no pick | 1b |
| Speed pattern | Answers far faster than the form's median. As built (`P1B-04`): faster than the form's `minViewMs` or a quarter of the study's frozen estimate, whichever is longer | 1b |
| Agreement | Several reviewers per task; agreement is measured, not enforced | 1b |

As built (`P1B-04`, `0026_quality.sql`): the two signals are raised as flags on answers to panel and link studies,
never on an organization's own study. An open flag holds the answer's earning back from becoming payable; our staff
decide it on `/ops/kalite`: confirmed voids the earning (`quality`), dismissed lets it mature. Gold tasks and
consistency repeats come with `P1B-13`; until then a flag is a reason to look, not a verdict.

### Subjective tasks

A preference question has no right answer, so:

- a gold task for a pair is built on purpose: one output is deliberately broken (wrong prompt, corrupted file);
- disagreeing with the majority is never penalized; only inattention is.

## The four locks on a payout

1. **Verified person.** No payout to an account whose identity has not been seen or verified.
2. **Quality pass.** A response that fails gold or consistency checks earns nothing; the company is not charged for it.
3. **Hold period.** Earnings become payable 7 days after the response, so suspicious patterns surface first.
4. **Human approval.** A payout batch is prepared by one person and approved by another.

## Protection by layer

| Layer | Threat | Measure | Phase |
|---|---|---|---|
| Network | Automated traffic, brute force, scraping | Vercel Firewall rate limits; BotID on sign-up, answer and payout routes | 0 |
| Sign-in | Fake and duplicate accounts | Turnstile on Supabase Auth; disposable email domains refused; invite code for reviewers in 1b; phone verification, one number one account, in 2 | 0-2 |
| Identity | One person paid through several accounts | National ID number and name check for anyone paid, one ID one account; bank account name must match. In 1b identity is seen in person on the first payout day | 1b-2 |
| Anonymous session | Stuffing a public test | No session without Turnstile; limits per IP, per session and per link | 2 |
| Task | Scripted or unwatched answers | The signals above; one response per task per person; the response is written by a database function | 1a-1b |
| Earnings | Farming, collusion | Earnings start as pending; daily cap; probation for new accounts; freeze on suspicion | 1b |
| Company | Stolen card, unsuitable content | First top-up by bank transfer; 3-D Secure for cards; content policy, report button, study suspension | 1b-3 |
| Share link | Guessing, preview bots | 256-bit token, only its hash stored; identical neutral 404 for every invalid case; preview bots not counted | 1a |
| Media | Bulk download | Short-lived signed links; only keys on the study's list are signed; signing rate limit per person | 0 |
| Inside | Tampering with balances | Only functions write money tables; two approvals per payout batch; every admin action in the audit log | 1b |

## Anonymous public tests (Phase 2)

- An anonymous participant earns nothing, which removes most of the incentive to attack.
- What remains is result stuffing. Reports show anonymous answers separately; the company can look only at verified
  reviewers.
- Dense votes from one device or IP cluster are flagged and excluded by default.
- Supabase limits anonymous sign-ins per IP, which would also block a university network. The limit must be raised and
  Turnstile relied on instead.

## Content safety

Reviewers can meet unsuitable content. Each study declares sensitive categories; reviewers opt in per category; every
task has a report button; a reported study can be suspended by ops.
