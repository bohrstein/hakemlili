# Money

Numbers in this document are starting hypotheses approved by the user unless marked otherwise. Tax and legal points are
unverified until the accountant and the lawyer answer (`../plan/open-questions.md`). The earnings record is built before
the company (D-046, `P1B-05`): a panel study freezes a reward per task from its estimate at 3 TL a minute
(`packages/core/src/studies/reward.ts`), and every answer to it earns that reward, pending for seven days, then payable.
Paying out, invoices and the price shown to a company are not built.

## Structure

Money flows one way: **company -> us -> reviewer**. We sell an evaluation service as principal and invoice the whole
amount; the reviewer is our provider and their payment is our cost. We do not hold money on anyone's behalf: holding a
company's money and passing it to reviewers could count as a licensed payment service (Law 6493). Prepaid credit can be
spent only on Hakemli and is never cashed out.

## Price of a paid study

```
net reward   = estimated minutes per task x 3 TL x responses
gross reward = net reward / 0.80            (if 20% withholding applies)
service fee  = max(35% x gross reward, fee floor)      floor applies to non-subscribers only
price        = gross reward + service fee    (+ 20% VAT on the invoice)
```

Worked example, an A/B test with 500 pairs and 5 reviewers per pair: 2,500 responses at 30 seconds = 1,250 minutes.

| Line | Amount |
|---|---|
| Net reward to reviewers | 3,750.00 TL |
| Withholding, if it applies | 937.50 TL |
| Service fee, 35% of 4,687.50 | 1,640.63 TL |
| Price before VAT | 6,328.13 TL (about 2.53 TL per response) |
| With the floor (non-subscriber) | 7,187.50 TL |

Rules:

- The company sees the estimated total and the per-response price before publishing. No later extras.
- A response that fails quality checks is not charged; a replacement is collected.
- The reviewer sees estimated time and reward before taking a task. The reward per task is fixed.
- Amounts are integers in kuruş with a currency code on every row.

## Three revenue sources

| Source | Rule | Hypothesis | From |
|---|---|---|---|
| Fee floor | The service fee of a panel study is at least the floor. Subscribers are exempt | 2,500 TL | 1b |
| Subscription | The tool itself (console, internal review, insights, sharing) for a monthly fee, panel or not | "Ekip" plan, about 100 USD in TL | 1b by manual invoice; self-serve in 3 |
| Foreign sales | The same panel on a USD price list. Reviewers still earn TL | Fee 60%, floor 50 USD, subscription 99 USD | 3 |

Plans: **Deneme** (free: one workspace, 3 members, one internal study at a time), **Ekip** (unlimited internal studies,
own closed panel, private links, custom HTML reports, exports), **Kurumsal** (SSO, audit export, other clouds, managed
studies; by quote).

## One month at hubx's volume

Five studies a month, each assumed to be the size of the example.

| Line | Per month |
|---|---|
| Responses | 12,500 |
| Reviewer work | about 104 hours |
| Paid to reviewers, net | 18,750 TL |
| Withholding, if it applies | 4,687.50 TL |
| Service fee | 8,203.13 TL |
| Subscription | about 5,000 TL |
| Infrastructure | about 2,500 TL |
| Left before labour and advisers | about 10,700 TL |

Consequences: a 30-person panel is enough (about 3.5 hours and 625 TL per person per month); one payout day a month;
hubx alone covers infrastructure but not labour, so a paying second company is the condition for Phase 3.

## Reviewer earnings in the pilot (Phase 1b)

A simple table, not a ledger:

| Column | Meaning |
|---|---|
| `reviewer_id`, `study_id`, `response_id` | What was earned for |
| `amount_minor`, `currency` | Net reward |
| `state` | `pending` -> `payable` (7 days after the response, if quality passed) -> `paid`; or `void` |
| `payout_id` | Set when paid |

A payout batch lists payable earnings per reviewer for one payout day, prints a signature sheet, and is marked delivered
row by row. Each payment is documented (expense note with name, national ID, address, signature).

## Payout stages

| Stage | Method | Phase |
|---|---|---|
| 1 | Cash in person on payout day. No minimum: everything payable is paid | 1b |
| 2 | Bank transfer to IBAN; the account holder's name must match the identity. Never collect card numbers | 2 |
| 2 | Pluxee gift balance, loaded by a bulk list. No public API found; sales must confirm | 2 |
| 3 | Abroad, through a provider chosen then | 4 |

## The ledger (Phase 2, before outside customers' money arrives)

Double entry, one source of truth for every balance.

- Accounts: company balance, company hold, reviewer pending, reviewer payable, service-and-tax reserve, tax payable,
  revenue, payout costs.
- An approved response moves the price from the company's hold to the reviewer's pending and to the reserve. Withholding
  is computed when the payment document is issued, not per response.
- Rows are never deleted or edited; a mistake is fixed by a reversing entry.
- Only database functions write. A nightly reconciliation must sum to zero and find no negative balance, or no payout
  batch can be created.

## Not decided or not verified

Whether withholding applies and at what rate; social-security exposure for regular reviewers; when to invoice (on top-up
or on use); tax treatment of Pluxee payouts; whether prepaid credit and paying a company's own panel are fine under
Law 6493; whether the service-export income deduction covers this business. All tracked in `../plan/open-questions.md`.
