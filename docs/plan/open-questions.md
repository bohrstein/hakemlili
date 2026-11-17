# Open questions

Things we do not know yet. Nothing here is a task for an agent; each line names who can answer. When an answer arrives,
move the fact into the document that owns it and delete the line here.

## Accountant

- Does withholding apply to reviewer payments, at what rate, and with which document? Sources mostly say 20% with an
  expense note; one example says 10%.
- Does regular work by the same reviewer stay "occasional", and does it create a social-security obligation?
- Is the invoice issued when credit is topped up or at month end on use?
- How are Pluxee or gift-card payouts taxed?
- Is e-invoice registration required from the start?
- Does the service-export income deduction (reported as 100% in 2026) cover this service, and does the VAT exemption
  apply to foreign customers?
- Which company type, and what does founding cost and take?

## Lawyer

- Is selling as principal enough to stay outside Law 6493?
- Are prepaid credit (spendable only on Hakemli, not cashed out) and refunds of unused credit acceptable?
- May we pay a company's own panel, or does that make us an intermediary?
- Reviewer agreement: status of the reviewer, confidentiality, content exposure.
- Personal data: privacy notice, explicit consent, transfer abroad (data in Frankfurt), registry obligations,
  commercial-message rules.
- The written arrangement with hubx: code transfer or licence, ownership, moving data.

## Trademark attorney

- Can "Hakemli" be registered on its own, given that it describes a quality?
- Does filing it with a logo reduce that risk?
- Which classes (software, research services)?
- Can an individual file now and assign to the company later?

## Vendors

- **Pluxee:** Can gift balance be given to people who are not employees? Bulk file or API? Minimum and commission? How
  is the recipient matched? How is it invoiced?
- **Bank or payment institution:** Fee, limits and API for bulk IBAN transfers. PayTR documents IBAN transfer endpoints;
  ask whether they may be used for this.
- **Identity check provider** for national ID and name verification (Phase 2): which, and at what cost.
- **SMS provider** for phone verification (Phase 2).
- **Error tracking and analytics:** which vendors, within free tiers.

## Processes not written yet (needed before Phase 1b)

- Reviewer appeal: how a rejected response is contested and who decides.
- Refund to a company: a study that turns out low quality or is stopped halfway.
- Data retention and deletion: what is removed when a reviewer leaves, what tax law requires us to keep.
- Failed payment: a returned transfer, a reviewer who does not come on payout day.
- Support: where reviewers and companies write, who answers.
- Content policy and the sensitive-category list.

## Hypotheses to confirm with data

| Number | Value | Confirmed by |
|---|---|---|
| Reward | 3 TL net per minute | Pilot: do reviewers return |
| Service fee | 35% | Pilot: unit cost including operator hours |
| Fee floor | 2,500 TL | First paying customer besides hubx |
| Subscription | About 100 USD in TL | Second company |
| USD list | Fee 60%, floor 50 USD, subscription 99 USD | First foreign customer |
| Seconds per task per preset | Defaults until measured | `P0-11`, then live medians |
| Study size | 2,500 responses assumed for hubx's 5 monthly studies | hubx's first real studies |
| Pilot targets | See `roadmap.md` | First paid study |

## Product questions for the user

- Is a typical hubx study close to the assumed 2,500 responses?
- Should hubx pay the subscription from the day the company exists, or only the panel fee?
- Which domain will the share origin use?
