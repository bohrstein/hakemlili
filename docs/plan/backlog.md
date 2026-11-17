# Backlog: feature candidates

Researched against other tools in November 2026. None of these is scheduled unless a phase in `roadmap.md` names it.
The first six are the ones recommended to adopt first.

## Recommended first

| Feature | What it does | Seen in | Suggested phase |
|---|---|---|---|
| Sample-size helper | While building a study, answers "how many responses do I need" for a chosen precision, with the price | PickFu | 1b |
| Training and exam task | A reviewer practices a form type and passes a short exam before real tasks | Toloka | 1b |
| Model scorecard | A ranking per criterion that updates as new model versions arrive, with a version timeline | Rapidata, Prolific HUMAINE, Arena | 2 |
| Early stopping | A study stops itself when the result is clear; the remaining budget is released | Sequential testing | 2 |
| Dynamic overlap | A few reviewers per item first; more only where they disagree | Toloka | 2 |
| AI summary | A short summary of findings and of free-text themes above the numbers, never instead of them | PickFu, System1 | 2 |

## Lower cost

| Feature | What it does | Seen in | Suggested phase |
|---|---|---|---|
| Smart pairing | With many variants, ask more about pairs whose order is uncertain | Active ranking methods | 3 |
| AI pre-screen with human calibration | An AI judge sees everything; people see only what it is unsure about; agreement is reported | LLM-judge tooling | 3 |

## Reviewer quality and supply

| Feature | What it does | Seen in | Suggested phase |
|---|---|---|---|
| Authenticity check | Detects AI-written free text and automated environments | Prolific | 2 |
| Skill score | Past accuracy per task type; companies can select on it | Prolific, Toloka | 3 |
| Expert pools | Small verified panels (designers, advertisers, voice artists, native speakers) at their own price | Prolific | 3 |
| Screening questions | A company filters the audience with its own question | PickFu, Prolific | 3 |
| Reason question | An optional one-line "why" after a choice; later AI-generated follow-ups | PickFu | 2 |

## For ad creative

| Feature | What it does | Seen in | Suggested phase |
|---|---|---|---|
| Ad criteria preset | A rubric for attention, credibility, purchase intent, brand recall | Ad-testing tools | 2 |
| Frame and moment marking | The reviewer marks the second where something is wrong. This is the `mark` answer type; video being the main use, it could move earlier | Prolific | 2-3 |
| In-feed test | The video plays inside a mock social feed; we measure the second the reviewer scrolls away | Our own idea; not confirmed elsewhere | 3 |

## Growth and revenue

| Feature | What it does | Seen in | Suggested phase |
|---|---|---|---|
| Foreign sales | The Turkish panel sold on a USD list. A service-export income deduction may apply; the accountant must confirm | Strategy | 3 |
| Public ranking | A regular Hakemli ranking for Türkiye (for example video models): marketing and reviewer acquisition | Arena, Rapidata, HUMAINE | 3 |
| Preference data export | Results downloadable as preference pairs for model training | Rapidata | 3 |
| Easy data path | A team that cannot set up a bucket role uploads files or gives a list of links. Storage cost is ours, so it is paid | Most competitors | 3 |

## Not doing

- Live chat arena: needs real-time model calls.
- "Compare and earn" for consumers as the business itself: see the Yupp note in `../product/overview.md`.
