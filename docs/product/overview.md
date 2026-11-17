# Product overview

## What Hakemli is

A company that builds or uses generative models needs people to look at the outputs: is this video good, which of
these two images is better, where does this voice sound wrong. Today that work happens in spreadsheets, ad hoc tools, or
crowd platforms that require uploading the data.

Hakemli gives that company three things in one product:

1. **A tool.** Connect a cloud bucket, build a study in three choices, let people answer on a keyboard-first desk, read
   insights, share a report by private link. The media never leaves the company's bucket.
2. **A panel.** Identity-verified local reviewers who are paid per task. Starts with 30 invited people in İzmir.
3. **A way to publish.** Private links to frozen results or to a custom HTML report; later, public tests.

"Hakemli" is Turkish for "refereed": judged by independent referees. A reviewer is a *hakem*.

## The one concept: a study

```
data (a slice of a dataset)  x  form (what the reviewer does)  x  audience (who sees it)  ->  publish (who sees results)
```

Everything in the product hangs off this. Details: `studies.md`, `forms.md`, `content-model.md`.

## Who uses it

| Person | Where | What they do |
|---|---|---|
| Company owner, admin, editor | Console | Connect data, build studies, read insights, share reports, manage budget |
| Company viewer | Console | Read results; take internal studies |
| Internal reviewer (any company member) | Desk | Answer tasks of internal studies, unpaid |
| Panel reviewer | Reviewer home and desk | Answer tasks of panel studies, paid (Phase 1b) |
| Link holder | Share page | Read one report, or later take one public test; no account |
| Operator (us) | Ops | Payout batches, quality queue, balances (Phase 1b) |

## Audiences

| Audience | Who | Account | Paid | Phase |
|---|---|---|---|---|
| Internal | The company's own members | Company account | No | 1a |
| Closed panel | Invited reviewers: ours, or the company's own | Reviewer account | Yes | 1b |
| Private link, public test | Anyone with the link | None (anonymous session) | Never | 2 |
| Open pool | Reviewers on the platform, targeted by age, gender, location | Verified reviewer | Yes | 3 |

## Positioning

We are not the cheapest vote. Global crowd platforms sell a simple pairwise answer for roughly a thirteenth of our
price. What we sell:

- reviewers whose identity is verified and who are local to a market (Türkiye first);
- closed panels for content that must stay confidential;
- tasks richer than a single vote: rubrics, reasons, marking;
- a tool that works on the company's data where it already lives.

First target customers: teams producing content or ads for the Turkish market with generative models; later, foreign
model companies that need Turkish-language evaluation.

A cautionary case: Yupp paid consumers to compare AI answers and sold the preference data to labs. It launched in
June 2025 and, per the sources we found, shut down in March 2026. "Compare and earn" alone is not a business.

## Decisions already taken

Do not reopen these without the user. Reasons are in `../architecture/decisions.md`.

| Topic | Decision |
|---|---|
| Name | Hakemli. "Review Desk" may survive as the in-product name of the console |
| First customer | hubx, which also sponsors the spin-out |
| Company | A separate company, wanted by hubx management; not founded yet |
| Money flow | hubx -> us -> reviewer. We sell the service as principal and pay reviewers ourselves |
| First market | Türkiye, İzmir only at first; panel starts at 30 invited people |
| Reviewer pay | From the first day of the paid panel. Cash in person first, then bank transfer (IBAN), then Pluxee |
| Reward | 3 TL net per estimated minute |
| Service fee | 35% of the gross reward, with a floor per study for non-subscribers |
| Revenue | Three sources together: fee floor, tool subscription, USD price list for foreign customers |
| hubx volume | About 5 studies a month |
| Public tests | Allowed without an account; never paid; bot protection on every layer |
| Phase 1 scope | Split into 1a (no company needed) and 1b (paid pilot). Ledger, CLI, agent skill, advanced insights deferred |
| Backend | Supabase and Vercel; customer media stays in customer buckets |

## What we are not building

- Live chat arenas where models answer in real time. We evaluate stored outputs.
- Media processing (transcoding, thumbnails). Files play as the customer stored them.
- A free-form form builder in the first phases. Companies pick and adjust presets.
- A labeling tool for training data. The unit of value is a judgment on an output, not an annotation dataset.
