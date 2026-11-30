# Glossary

One word per thing. Use the code name in code, schemas and docs; use the Turkish word in the Turkish UI. If you need a
new term, add it here first.

## Data

| Term | Turkish UI | Code | Meaning |
|---|---|---|---|
| Organization | Şirket | `organization`, `org_id` | A tenant. Every row of customer data belongs to one |
| Member | Üye | `org_member` | A user in an organization, with a role: owner, admin, editor, viewer. The role names are shown as they are (Owner, Admin, Editor, Viewer) |
| Invitation | Davet | `org_invite` | An address expected in an organization. It carries no link; the person joins by signing in with that address |
| Connection | Bağlantı | `connection` | A bucket the organization gave us read access to |
| Dataset | Veri seti | `dataset` | A named collection of items from one connection |
| Import | Yükleme | `import` | One load of items into a dataset. Not the same as a group |
| Item | Çıktı | `item` | One thing to judge: output parts, input parts and fields. The UI says Çıktı, as a person judges the output |
| Part | Parça | `item_part` | One piece of media or text inside an item |
| Output | Çıktı | `slot = 'output'` | The parts being judged |
| Input | Girdi | `slot = 'input'` | The parts that produced the output: prompt, reference image, ... |
| Role (of an input) | Rol | `role` | What an input is for: `prompt`, `first_frame`, `reference_audio`, ... |
| Modality | Tür | `modality` | `text`, `image`, `audio`, `video` |
| Field | Alan | `fields`, `dataset_field` | Free information about an item: family, style, duration, ... |
| Case | Girdi (aynı girdi) | `case_key` | Links outputs made from the same input by different variants |
| Variant | Sürüm | `variant` | Which model or setting made the output. Hidden in blind studies |
| Slice | Veri seçimi | `slice` | A frozen subset of a dataset |

## Studies

| Term | Turkish UI | Code | Meaning |
|---|---|---|---|
| Study | Çalışma | `study` | A slice, a form and an audience, published together |
| Study spec | Çalışma tanımı | `spec` | The whole study as one JSON or YAML document |
| Form | Form | `form` | What the reviewer does on each task; versioned and immutable |
| Preset | Hazır form | `preset` | A named form the company starts from |
| Layout | Yerleşim | `layout` | `single`, `pair`, `set`; optionally with a pinned reference |
| Answer type | Cevap tipi | `question.type` | `choice`, `multi`, `scale`, `text`, later `slider`, `rank`, `best_worst`, `mark` |
| Question | Soru | `question` | One thing asked in a form |
| Task | Görev | `task` | One screen of work: 1, 2 or N items shown with the form |
| Group | Paket | `group` | A fixed pack of tasks (usually 100) one reviewer takes. Not the same as an import |
| Assignment | Üstlenme | `assignment` | A task issued to a user |
| Response | Cevap | `response` | Everything one user submitted for one task. The UI says Cevap for both a response and an answer |
| Answer | Cevap | `answer` | One question's value inside a response; one row per question |
| Audience | Cevaplayanlar | `audience` | `internal`, `panel`, `link`, later `pool` |
| Response mode | Cevaplama şekli (Herkes ayrı, Ortak karar) | `response_mode` | `independent` (each reviewer answers alone) or `shared` (one live decision per task) |
| Blind | Kör | `blind` | The reviewer cannot learn the variant |
| Seed | Karıştırma anahtarı | `seed` | Fixes task order, groups and sampling |
| Gold task | Altın görev | `gold` | A task with a known right answer, mixed in to check attention |

## Surfaces

| Term | Turkish UI | Code | Meaning |
|---|---|---|---|
| Console | Console | `apps/web` under `/c` | Where a company works |
| Desk | Görev ekranı | `packages/forms`, `/d` | The task screen. One implementation for every audience |
| Reviewer home | Reviewer uygulaması | `/r` | Tasks and earnings of a panel reviewer |
| Share page | Paylaşım sayfası | `apps/share` | What a link opens |
| Ops | İç panel | `/ops` | Our own back office |
| Insights | Insights | `insight` | The results page of a study |
| Breakdown | Gruplama | `view.by` | Results split by a field, variant or band |
| Difference | Genele göre fark | `compare` | A group's value minus the overall result |
| Margin | Hata payı | `interval` | Half the 95% interval, shown as ±|
| Directional | az veri | `directional` | A figure from 5 to 29 answers |
| Report | Rapor | `report` | A frozen result or an uploaded HTML file, opened through a share link |
| Share link | Paylaşım linki | `share_link` | A secret, expiring, revocable link to one report |

## People and money

| Term | Turkish UI | Code | Meaning |
|---|---|---|---|
| Reviewer | Hakem | `reviewer` | A person who answers tasks |
| Panel | Panel | `panel` | A named set of invited reviewers |
| Reward | Ödül | `reward` | What a reviewer earns for a task, net |
| Service fee | Hizmet bedeli | `service_fee` | Our fee on top of the gross reward |
| Fee floor | Taban bedel | `fee_floor` | The minimum service fee per study for non-subscribers |
| Credit | Kredi | `credit` | Prepaid balance of a company; spendable only on Hakemli |
| Hold | Bloke | `hold` | Budget reserved when a study is published |
| Earnings | Kazanç | `earning` | A reviewer's money: pending, then payable, then paid |
| Payout batch | Ödeme partisi | `payout_batch` | The list paid on one payout day |
| Withholding | Stopaj | `withholding` | Tax withheld from a reviewer payment, if it applies |
